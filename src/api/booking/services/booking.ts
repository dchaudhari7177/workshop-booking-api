import type { Core } from '@strapi/strapi';
import { errors } from '@strapi/utils';
import { newBookingReference } from '../../../utils/booking-reference';
import { conflict } from '../../../utils/errors';
import { workshopService } from '../../../utils/services';
import { toOffset, type Pagination } from '../../../utils/validation';
import { isStaff, type Viewer } from '../../../utils/viewer';
import { hasStarted, type LockedWorkshop } from '../../workshop/services/workshop';
import type { NotificationService } from './notification';

const BOOKING = 'api::booking.booking';
const ACTIVE: BookingStatus[] = ['confirmed', 'waitlisted'];

export type BookingStatus = 'confirmed' | 'waitlisted' | 'cancelled';

export interface BookingCounts {
  confirmed: number;
  waitlisted: number;
}

interface BookingFilters {
  status?: BookingStatus;
  workshop?: string;
  pagination: Pagination;
}

/** One value per user and workshop. Unique in the database while the booking is active. */
const activeKey = (workshopId: number, userId: number) => `${workshopId}:${userId}`;

/**
 * Every change to a booking happens inside a transaction that first locks the workshop
 * row. Bookings, cancellations and capacity changes for one workshop therefore run one
 * after another, and a seat count read under the lock cannot go stale before it is used.
 * Different workshops do not block each other.
 */
const createBookingService = ({ strapi }: { strapi: Core.Strapi }) => {
  const bookings = () => strapi.db.query(BOOKING);
  const notifications = () =>
    strapi.service('api::booking.notification') as unknown as NotificationService;

  const countConfirmed = (workshopId: number): Promise<number> =>
    bookings().count({ where: { workshop: workshopId, status: 'confirmed' } });

  return {
    /** Books a seat, or a waitlist place when the workshop is full. */
    async book(workshopDocumentId: string, viewer: Viewer) {
      const created = await strapi.db.transaction(async ({ onCommit }) => {
        const workshop = await workshopService(strapi).lock(workshopDocumentId);

        if (!workshop || workshop.status === 'draft') {
          throw new errors.NotFoundError('Workshop not found');
        }
        if (workshop.status === 'cancelled') {
          throw conflict('WORKSHOP_CANCELLED', 'This workshop has been cancelled');
        }
        if (hasStarted(workshop)) {
          throw conflict('WORKSHOP_STARTED', 'This workshop has already started');
        }

        const key = activeKey(workshop.id, viewer.id);
        const existing = await bookings().findOne({ where: { active_key: key } });

        if (existing) {
          throw conflict('ALREADY_BOOKED', 'You already have a booking for this workshop', {
            booking: existing.documentId,
            status: existing.status,
          });
        }

        const hasSeat = (await countConfirmed(workshop.id)) < workshop.capacity;
        const booking = await bookings().create({
          data: {
            reference: newBookingReference(),
            status: hasSeat ? 'confirmed' : 'waitlisted',
            confirmed_at: hasSeat ? new Date() : null,
            active_key: key,
            user: viewer.id,
            workshop: workshop.id,
          },
        });

        onCommit(() => notifications().booked(booking));

        return booking;
      });

      return this.findOne(created.documentId, viewer);
    },

    /** Cancels a booking. If that frees a seat, the oldest waitlisted booking takes it. */
    async cancel(bookingDocumentId: string, viewer: Viewer) {
      const { workshop: target } = await this.findOne(bookingDocumentId, viewer);

      await strapi.db.transaction(async ({ onCommit }) => {
        const workshop = await workshopService(strapi).lock(target.documentId);
        // Read again under the lock: the booking may have been promoted or cancelled meanwhile.
        const booking = await bookings().findOne({ where: { documentId: bookingDocumentId } });

        if (!workshop || !booking) {
          throw new errors.NotFoundError('Booking not found');
        }
        if (booking.status === 'cancelled') {
          throw conflict('BOOKING_ALREADY_CANCELLED', 'This booking is already cancelled');
        }
        if (hasStarted(workshop)) {
          throw conflict('WORKSHOP_STARTED', 'This workshop has already started');
        }

        await bookings().update({
          where: { id: booking.id },
          data: { status: 'cancelled', cancelled_at: new Date(), active_key: null },
        });
        onCommit(() => notifications().cancelled(booking));

        await this.fillFreeSeats(workshop);
      });

      return this.findOne(bookingDocumentId, viewer);
    },

    /**
     * Moves waitlisted bookings into free seats, oldest first.
     * The caller must hold the workshop lock.
     */
    async fillFreeSeats(workshop: LockedWorkshop) {
      if (workshop.status !== 'open' || hasStarted(workshop)) {
        return;
      }

      const freeSeats = workshop.capacity - (await countConfirmed(workshop.id));

      if (freeSeats <= 0) {
        return;
      }

      await strapi.db.transaction(async ({ onCommit }) => {
        const next = await bookings().findMany({
          where: { workshop: workshop.id, status: 'waitlisted' },
          // Ids are handed out under the workshop lock, so they follow the queue exactly.
          // createdAt can tie within a millisecond, or drift between servers.
          orderBy: { id: 'asc' },
          limit: freeSeats,
        });

        if (next.length === 0) {
          return;
        }

        await bookings().updateMany({
          where: { id: { $in: next.map(({ id }) => id) } },
          data: { status: 'confirmed', confirmed_at: new Date() },
        });
        onCommit(() => next.forEach((booking) => notifications().promoted(booking)));
      });
    },

    /** Cancels every active booking of a workshop. The caller must hold the workshop lock. */
    async cancelAllForWorkshop(workshop: LockedWorkshop) {
      await strapi.db.transaction(async ({ onCommit }) => {
        const active = await bookings().findMany({
          where: { workshop: workshop.id, status: { $in: ACTIVE } },
        });

        if (active.length === 0) {
          return;
        }

        await bookings().updateMany({
          where: { id: { $in: active.map(({ id }) => id) } },
          data: { status: 'cancelled', cancelled_at: new Date(), active_key: null },
        });
        onCommit(() => active.forEach((booking) => notifications().workshopCancelled(booking)));
      });
    },

    /** Staff see every booking. Everyone else sees only their own. */
    async findMany(viewer: Viewer, { status, workshop, pagination }: BookingFilters) {
      const where = {
        ...(status && { status }),
        ...(workshop && { workshop: { documentId: workshop } }),
        ...(!isStaff(viewer) && { user: viewer.id }),
      };
      const [results, total] = await Promise.all([
        bookings().findMany({
          where,
          orderBy: { id: 'desc' },
          populate: { workshop: true, user: true },
          ...toOffset(pagination),
        }),
        bookings().count({ where }),
      ]);

      return { results, total };
    },

    /** Someone else's booking is a 404, not a 403, so the API never confirms that it exists. */
    async findOne(bookingDocumentId: string, viewer: Viewer) {
      const booking = await bookings().findOne({
        where: { documentId: bookingDocumentId },
        populate: { workshop: true, user: true },
      });

      if (!booking || (!isStaff(viewer) && booking.user?.id !== viewer.id)) {
        throw new errors.NotFoundError('Booking not found');
      }

      return booking;
    },

    /** Confirmed bookings for one workshop. Runs in the current transaction, if any. */
    countConfirmed,

    async hasActiveBookings(workshopId: number): Promise<boolean> {
      const active = await bookings().count({
        where: { workshop: workshopId, status: { $in: ACTIVE } },
      });
      return active > 0;
    },

    /** Whether anyone ever booked this workshop, cancelled bookings included. */
    async hasBookings(workshopId: number): Promise<boolean> {
      return (await bookings().count({ where: { workshop: workshopId } })) > 0;
    },

    /** Counts for a page of workshops in a single grouped query, instead of one query each. */
    async countByWorkshop(workshopIds: number[]): Promise<Map<number, BookingCounts>> {
      const counts = new Map<number, BookingCounts>(
        workshopIds.map((id) => [id, { confirmed: 0, waitlisted: 0 }])
      );

      if (workshopIds.length === 0) {
        return counts;
      }

      // Strapi keeps relations in a link table. Its name comes from the schema metadata.
      const { tableName, attributes } = strapi.db.metadata.get(BOOKING);
      const { name, joinColumn, inverseJoinColumn } = (attributes.workshop as any).joinTable;
      const workshopId = `${name}.${inverseJoinColumn.name}`;

      const rows = await strapi.db
        .getConnection(tableName)
        .join(name, `${name}.${joinColumn.name}`, `${tableName}.id`)
        .whereIn(workshopId, workshopIds)
        .whereIn(`${tableName}.status`, ACTIVE)
        .groupBy(workshopId, `${tableName}.status`)
        .select({ workshopId, status: `${tableName}.status` })
        .count({ total: '*' });

      for (const row of rows as unknown as Array<Record<string, unknown>>) {
        const entry = counts.get(Number(row.workshopId));
        if (entry) {
          entry[row.status as keyof BookingCounts] = Number(row.total);
        }
      }

      return counts;
    },
  };
};

export type BookingService = ReturnType<typeof createBookingService>;

export default createBookingService;
