import createHttpError from 'http-errors';

/**
 * Stable, machine-readable reasons for a 409. Clients should branch on
 * `error.details.code`; the message is written for people and may change.
 */
export type ConflictCode =
  | 'ALREADY_BOOKED'
  | 'BOOKING_ALREADY_CANCELLED'
  | 'CAPACITY_BELOW_CONFIRMED'
  | 'SLUG_TAKEN'
  | 'WORKSHOP_CANCELLED'
  | 'WORKSHOP_HAS_BOOKINGS'
  | 'WORKSHOP_STARTED';

/** Strapi ships error classes for 400, 403 and 404, but not for 409. */
export const conflict = (
  code: ConflictCode,
  message: string,
  details: Record<string, unknown> = {}
) => createHttpError(409, message, { name: 'ConflictError', details: { code, ...details } });

/** Postgres reports 23505 and SQLite SQLITE_CONSTRAINT_UNIQUE. */
export const isUniqueViolation = (error: unknown): boolean => {
  const code = (error as { code?: unknown } | null)?.code;
  return code === '23505' || code === 'SQLITE_CONSTRAINT_UNIQUE';
};
