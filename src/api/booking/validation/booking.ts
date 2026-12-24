import { z } from '@strapi/utils';
import { pagination } from '../../../utils/validation';

export const listQuery = z.strictObject({
  status: z
    .enum(['confirmed', 'waitlisted', 'cancelled'], {
      error: 'must be "confirmed", "waitlisted" or "cancelled"',
    })
    .optional(),
  workshop: z.string().min(1).optional(),
  pagination,
});
