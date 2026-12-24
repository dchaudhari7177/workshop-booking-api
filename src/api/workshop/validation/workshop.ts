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
