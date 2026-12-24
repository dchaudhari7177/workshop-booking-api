import type { Core } from '@strapi/strapi';

const BOOKING = 'api::booking.booking';

export interface BookingCounts {
  confirmed: number;
  waitlisted: number;
}

const createBookingService = ({ strapi }: { strapi: Core.Strapi }) => {
  return {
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
        .whereIn(`${tableName}.status`, ['confirmed', 'waitlisted'])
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
