import type { Core } from '@strapi/strapi';
import { errors, strings } from '@strapi/utils';
import { conflict, isUniqueViolation } from '../../../utils/errors';
import { bookingService } from '../../../utils/services';
import { toOffset, type Pagination } from '../../../utils/validation';
import { isStaff, type Viewer } from '../../../utils/viewer';
import type { WorkshopInput } from '../validation/workshop';

const WORKSHOP = 'api::workshop.workshop';
const POPULATE = { cover_image: true, instructors: { populate: { photo: true } } };
const SOONEST_FIRST = [{ start_time: 'asc' }, { id: 'asc' }];

interface StatsFilters {
  status?: LockedWorkshop['state'];
  pagination: Pagination;
}

interface UpcomingFilters {
  instructor?: string;
  from?: Date;
  to?: Date;
  pagination: Pagination;
}

/** The columns of a workshop that booking rules depend on, read under the row lock. */
export interface LockedWorkshop {
  id: number;
  documentId: string;
  state: 'draft' | 'open' | 'cancelled';
  capacity: number;
  start_time: string | Date;
  end_time: string | Date;
}

export const hasStarted = ({ start_time }: Pick<LockedWorkshop, 'start_time'>) =>
  new Date(start_time).getTime() <= Date.now();

const isAfter = (a: string | Date, b: string | Date) =>
  new Date(a).getTime() > new Date(b).getTime();

const invalid = (field: string, message: string) =>
  new errors.ValidationError(`${field}: ${message}`, {
    errors: [{ path: [field], message, name: 'ValidationError' }],
  });

/** What the public may see: open workshops that have not started yet. */
const visibleToPublic = (now: Date) => ({ state: 'open', start_time: { $gt: now } });

const createWorkshopService = ({ strapi }: { strapi: Core.Strapi }) => {
  const workshops = () => strapi.db.query(WORKSHOP);

  /** Adds `seats_left`, counted from the bookings on every read and never stored. */
  const withSeatsLeft = async <T extends { id: number; capacity: number }>(rows: T[]) => {
    const counts = await bookingService(strapi).countByWorkshop(rows.map(({ id }) => id));

    return rows.map((row) => ({
      ...row,
      seats_left: Math.max(0, row.capacity - (counts.get(row.id)?.confirmed ?? 0)),
    }));
  };

  const slugExists = async (slug: string) => (await workshops().count({ where: { slug } })) > 0;

  /** "Raku Firing" -> raku-firing, then raku-firing-2 if that is taken. */
  const slugFor = async (title: string) => {
    const base = strings.nameToSlug(title) || 'workshop';
    let slug = base;

    for (let suffix = 2; await slugExists(slug); suffix += 1) {
      slug = `${base}-${suffix}`;
    }

    return slug;
  };

  const slugTaken = () => conflict('SLUG_TAKEN', 'Another workshop already uses this slug');

  /** Checks the parts of the input that need the database, and maps them to Strapi's format. */
  const toDocument = async (input: Partial<WorkshopInput>, current?: { id: number }) => {
    const { instructors, cover_image, status, ...fields } = input;

    if (fields.slug) {
      const owner = await workshops().findOne({ where: { slug: fields.slug } });

      if (owner && owner.id !== current?.id) {
        throw slugTaken();
      }
    }

    if (instructors) {
      const found = await strapi.db
        .query('api::instructor.instructor')
        .count({ where: { documentId: { $in: instructors } } });

      if (found !== instructors.length) {
        throw invalid('instructors', 'must all be ids of existing instructors');
      }
    }

    if (cover_image) {
      const file = await strapi.db
        .query('plugin::upload.file')
        .findOne({ where: { id: cover_image } });

      if (!file?.mime?.startsWith('image/')) {
        throw invalid('cover_image', 'must be the id of an uploaded image');
      }
    }

    return {
      ...fields,
      ...(status && { state: status }),
      ...(instructors && { instructors: { set: instructors } }),
      ...(cover_image !== undefined && { cover_image }),
    };
  };

  /**
   * Two requests can both see a slug as free. The loser is then stopped by Strapi's own
   * uniqueness check or, if that is too early as well, by the unique index. The slug's format
   * was validated before, so a complaint about it here can only mean that it is taken.
   */
  const isSlugTaken = (error: unknown): boolean => {
    if (error instanceof errors.ValidationError) {
      const { errors: problems = [] } = error.details as { errors?: Array<{ path: string[] }> };
      return problems.some(({ path }) => path.join('.') === 'slug');
    }
    return isUniqueViolation(error);
  };

  return {
    /**
     * Reads a workshop and locks its row until the current transaction ends.
     *
     * This lock is what prevents overbooking. Whoever wants to change a workshop's seats or
     * bookings takes it first, so on Postgres they queue here (`SELECT ... FOR UPDATE`).
     * SQLite has no row locks and needs none: Strapi gives it a single connection, so whole
     * transactions already run one at a time.
     */
    async lock(documentId: string): Promise<LockedWorkshop | null> {
      if (!strapi.db.inTransaction()) {
        throw new Error('A workshop can only be locked inside a transaction');
      }

      return strapi.db
        .queryBuilder(WORKSHOP)
        .select('*')
        .where({ documentId })
        .first()
        .forUpdate()
        .execute();
    },

    /** Open workshops that start in the future, soonest first. */
    async findUpcoming({ instructor, from, to, pagination }: UpcomingFilters) {
      const base = visibleToPublic(new Date());
      const where = {
        ...base,
        // A range that begins in the past must not bring past workshops back.
        start_time: { ...base.start_time, ...(from && { $gte: from }), ...(to && { $lte: to }) },
        ...(instructor && { instructors: { documentId: instructor } }),
      };
      const [rows, total] = await Promise.all([
        workshops().findMany({
          where,
          orderBy: SOONEST_FIRST,
          populate: POPULATE,
          ...toOffset(pagination),
        }),
        workshops().count({ where }),
      ]);

      return { results: await withSeatsLeft(rows), total };
    },

    /** One workshop by documentId or slug. Staff can also open drafts, cancelled and past ones. */
    async findOne(idOrSlug: string, viewer?: Viewer) {
      const workshop = await workshops().findOne({
        where: {
          $and: [
            { $or: [{ documentId: idOrSlug }, { slug: idOrSlug }] },
            isStaff(viewer) ? {} : visibleToPublic(new Date()),
          ],
        },
        populate: POPULATE,
      });

      if (!workshop) {
        throw new errors.NotFoundError('Workshop not found');
      }

      const [result] = await withSeatsLeft([workshop]);
      return result;
    },

    async create(input: WorkshopInput, viewer: Viewer) {
      if (hasStarted(input)) {
        throw invalid('start_time', 'must be in the future');
      }

      const data = await toDocument(input);

      for (;;) {
        const slug = input.slug ?? (await slugFor(input.title));

        try {
          const created = await strapi
            .documents(WORKSHOP)
            .create({ data: { ...data, slug } as any });

          return await this.findOne(created.documentId, viewer);
        } catch (error) {
          if (!isSlugTaken(error)) {
            throw error;
          }
          if (input.slug) {
            throw slugTaken();
          }
          // Someone else just took the slug made from the title. Make the next one.
        }
      }
    },

    /** Changes only the given fields. The booking rules are applied in `guardUpdate`. */
    async update(documentId: string, input: Partial<WorkshopInput>, viewer: Viewer) {
      const current = await workshops().findOne({ where: { documentId } });

      if (!current) {
        throw new errors.NotFoundError('Workshop not found');
      }

      const { start_time } = input;
      const moved = start_time && start_time.getTime() !== new Date(current.start_time).getTime();

      if (moved && hasStarted({ start_time })) {
        throw invalid('start_time', 'must be in the future');
      }

      const data = await toDocument(input, current);
      await strapi
        .documents(WORKSHOP)
        .update({ documentId, data: data as any })
        .catch((error) => {
          throw isSlugTaken(error) ? slugTaken() : error;
        });

      return this.findOne(documentId, viewer);
    },

    /** Cancels a workshop. Its bookings are cancelled in the same transaction. */
    async cancel(documentId: string, viewer: Viewer) {
      const current = await workshops().findOne({ where: { documentId } });

      if (current?.state === 'cancelled') {
        throw conflict('WORKSHOP_CANCELLED', 'This workshop is already cancelled');
      }

      return this.update(documentId, { status: 'cancelled' }, viewer);
    },

    /** Rules every new workshop has to meet, whether it comes from the API or the admin panel. */
    guardCreate({ start_time, end_time }: Partial<LockedWorkshop>) {
      if (start_time && end_time && !isAfter(end_time, start_time)) {
        throw invalid('end_time', 'must be later than start_time');
      }
    },

    /**
     * Wraps every write to an existing workshop, from the API or the admin panel. Under the
     * workshop lock it refuses changes that would break bookings, runs the write, and then
     * brings the bookings in line: all cancelled with the workshop, or promoted into new seats.
     */
    async guardUpdate<T>(
      documentId: string,
      changes: Partial<LockedWorkshop>,
      write: () => Promise<T>
    ): Promise<T> {
      return strapi.db.transaction(async () => {
        const before = await this.lock(documentId);

        if (!before) {
          return write();
        }

        const after: LockedWorkshop = {
          ...before,
          state: changes.state ?? before.state,
          capacity: changes.capacity ?? before.capacity,
          start_time: changes.start_time ?? before.start_time,
          end_time: changes.end_time ?? before.end_time,
        };

        this.guardCreate(after);

        if (before.state === 'cancelled' && after.state !== 'cancelled') {
          throw conflict('WORKSHOP_CANCELLED', 'A cancelled workshop cannot be reopened');
        }
        if (
          after.state === 'draft' &&
          (await bookingService(strapi).hasActiveBookings(before.id))
        ) {
          throw conflict(
            'WORKSHOP_HAS_BOOKINGS',
            'This workshop has bookings, so it cannot go back to draft. Cancel it instead'
          );
        }
        if (after.capacity < before.capacity) {
          const confirmed = await bookingService(strapi).countConfirmed(before.id);

          if (after.capacity < confirmed) {
            throw conflict(
              'CAPACITY_BELOW_CONFIRMED',
              `Capacity cannot go below the ${confirmed} confirmed bookings`,
              { confirmed }
            );
          }
        }

        const result = await write();

        if (after.state === 'cancelled') {
          await bookingService(strapi).cancelAllForWorkshop(after);
        } else {
          await bookingService(strapi).fillFreeSeats(after);
        }

        return result;
      });
    },

    /** Deleting a workshop would strand its bookings, cancelled ones included. */
    async guardDelete<T>(documentId: string, remove: () => Promise<T>): Promise<T> {
      return strapi.db.transaction(async () => {
        const workshop = await this.lock(documentId);

        if (workshop && (await bookingService(strapi).hasBookings(workshop.id))) {
          throw conflict(
            'WORKSHOP_HAS_BOOKINGS',
            'This workshop has bookings, so it cannot be deleted. Cancel it instead'
          );
        }

        return remove();
      });
    },

    /** Bookings and revenue for each workshop, whatever its status. */
    async findStats({ status, pagination }: StatsFilters) {
      const where = status ? { state: status } : {};
      const [rows, total] = await Promise.all([
        workshops().findMany({ where, orderBy: SOONEST_FIRST, ...toOffset(pagination) }),
        workshops().count({ where }),
      ]);
      const counts = await bookingService(strapi).countByWorkshop(rows.map(({ id }) => id));

      const results = rows.map((workshop) => {
        const { confirmed, waitlisted } = counts.get(workshop.id)!;

        return {
          documentId: workshop.documentId,
          title: workshop.title,
          slug: workshop.slug,
          status: workshop.state,
          start_time: workshop.start_time,
          capacity: workshop.capacity,
          price: workshop.price,
          confirmed_count: confirmed,
          waitlist_count: waitlisted,
          // Multiply in cents: 3 x 0.10 is 0.30, not 0.30000000000000004.
          revenue: (confirmed * Math.round(workshop.price * 100)) / 100,
        };
      });

      return { results, total };
    },
  };
};

export type WorkshopService = ReturnType<typeof createWorkshopService>;

export default createWorkshopService;
