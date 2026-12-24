import { z } from '@strapi/utils';
import { isoDateTime, pagination, rangeBoundary } from '../../../utils/validation';

const STATUS_MESSAGE = 'must be "draft", "open" or "cancelled"';

/** Unknown parameters are refused, so a typo cannot silently return unfiltered results. */
export const listQuery = z
  .strictObject({
    instructor: z.string().min(1).optional(),
    from: rangeBoundary('start').optional(),
    to: rangeBoundary('end').optional(),
    pagination,
  })
  .refine(({ from, to }) => !from || !to || from <= to, {
    path: ['from'],
    error: 'must not be later than "to"',
  });

export const statsQuery = z.strictObject({
  status: z.enum(['draft', 'open', 'cancelled'], { error: STATUS_MESSAGE }).optional(),
  pagination,
});

const fields = {
  title: z.string().trim().min(3).max(200),
  slug: z
    .string()
    .max(200)
    .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, 'must be lowercase words separated by hyphens')
    .optional(),
  description: z.string().max(10_000).nullable().optional(),
  start_time: isoDateTime,
  end_time: isoDateTime,
  capacity: z.int().min(1).max(10_000),
  price: z
    .number()
    .min(0)
    .max(99_999_999.99)
    .refine((price) => Number(price.toFixed(2)) === price, 'must have at most 2 decimal places'),
  instructors: z
    .array(z.string().min(1))
    .min(1, 'must name at least one instructor')
    .max(20)
    .transform((ids) => [...new Set(ids)]),
  cover_image: z.int().positive().nullable().optional(),
};

// Creating a workshop as "cancelled" makes no sense, so only an update accepts that.
const newWorkshop = z.strictObject({
  ...fields,
  status: z.enum(['draft', 'open'], { error: 'must be "draft" or "open"' }).default('draft'),
});

const workshopChanges = z
  .strictObject({
    ...fields,
    status: z.enum(['draft', 'open', 'cancelled'], { error: STATUS_MESSAGE }),
  })
  .partial()
  .refine((changes) => Object.keys(changes).length > 0, 'must change at least one field');

/** Strapi's convention: the attributes go inside `data`. */
export const createBody = z.strictObject({ data: newWorkshop });
export const updateBody = z.strictObject({ data: workshopChanges });

export type WorkshopInput = Omit<z.output<typeof newWorkshop>, 'status'> & {
  status: 'draft' | 'open' | 'cancelled';
};
