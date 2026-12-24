import type { Core } from '@strapi/strapi';
import { errors } from '@strapi/utils';
import { bookingService } from '../../../utils/services';
import { toOffset, type Pagination } from '../../../utils/validation';
import { isStaff, type Viewer } from '../../../utils/viewer';

const WORKSHOP = 'api::workshop.workshop';
const POPULATE = { cover_image: true, instructors: { populate: { photo: true } } };
const SOONEST_FIRST = [{ start_time: 'asc' }, { id: 'asc' }];

interface StatsFilters {
  status?: LockedWorkshop['status'];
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
  status: 'draft' | 'open' | 'cancelled';
  capacity: number;
  start_time: string | Date;
  end_time: string | Date;
}

export const hasStarted = ({ start_time }: Pick<LockedWorkshop, 'start_time'>) =>
  new Date(start_time).getTime() <= Date.now();

/** What the public may see: open workshops that have not started yet. */
const visibleToPublic = (now: Date) => ({ status: 'open', start_time: { $gt: now } });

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

    /** Bookings and revenue for each workshop, whatever its status. */
    async findStats({ status, pagination }: StatsFilters) {
      const where = status ? { status } : {};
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
          status: workshop.status,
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
