import { errors, z } from '@strapi/utils';

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

/** Parses `input`, or throws a 400 that lists every problem in Strapi's own error format. */
export const validate = <Schema extends z.ZodType>(
  schema: Schema,
  input: unknown
): z.output<Schema> => {
  const result = schema.safeParse(input);

  if (!result.success) {
    const problems = result.error.issues.map((issue) => ({
      path: issue.path.map(String),
      message: issue.message,
      name: 'ValidationError',
    }));
    const [first] = problems;
    const prefix = first.path.length > 0 ? `${first.path.join('.')}: ` : '';

    throw new errors.ValidationError(`${prefix}${first.message}`, { errors: problems });
  }

  return result.data;
};

/** An instant with an explicit offset, so "10:00" can never mean two different things. */
export const isoDateTime = z.iso
  .datetime({
    offset: true,
    error: 'must be an ISO 8601 date-time with a timezone, e.g. 2027-01-31T10:00:00Z',
  })
  .transform((value) => new Date(value));

/**
 * A date (`2027-01-31`) or a date-time. A bare date covers the whole UTC day, so
 * `to=2027-01-31` still includes a workshop that starts that evening.
 */
export const rangeBoundary = (edge: 'start' | 'end') =>
  z
    .union([z.iso.date(), z.iso.datetime({ offset: true })], {
      error: 'must be a date (2027-01-31) or a date-time with a timezone (2027-01-31T10:00:00Z)',
    })
    .transform((value) => {
      if (!DATE_ONLY.test(value)) {
        return new Date(value);
      }
      return new Date(`${value}T${edge === 'start' ? '00:00:00.000' : '23:59:59.999'}Z`);
    });

const wholeNumber = (message: string) =>
  z
    .string({ error: message })
    .regex(/^\d{1,9}$/, message)
    .transform(Number);

/** Strapi's own page-based pagination: `pagination[page]` and `pagination[pageSize]`. */
export const pagination = z
  .strictObject({
    page: wholeNumber('must be a whole number, 1 or more')
      .refine((page) => page >= 1, 'must be a whole number, 1 or more')
      .default(1),
    pageSize: wholeNumber('must be a whole number from 1 to 100')
      .refine((size) => size >= 1 && size <= 100, 'must be a whole number from 1 to 100')
      .default(25),
  })
  .default({ page: 1, pageSize: 25 });

export type Pagination = z.output<typeof pagination>;

export const paginationMeta = ({ page, pageSize }: Pagination, total: number) => ({
  pagination: { page, pageSize, pageCount: Math.ceil(total / pageSize), total },
});

/** Turns a page into the offset/limit pair Strapi's query layer expects. */
export const toOffset = ({ page, pageSize }: Pagination) => ({
  offset: (page - 1) * pageSize,
  limit: pageSize,
});
