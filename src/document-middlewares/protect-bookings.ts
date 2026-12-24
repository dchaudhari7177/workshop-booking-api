import type { Core } from '@strapi/strapi';
import { errors } from '@strapi/utils';
import { workshopService } from '../utils/services';

const READS = new Set(['findOne', 'findFirst', 'findMany', 'count']);

/**
 * Applies the booking rules to every write that goes through the Document Service. The
 * admin panel writes that way too, so cancelling a workshop there cancels its bookings,
 * just like the API does.
 */
export const protectBookings = (strapi: Core.Strapi) => {
  strapi.documents.use(async (context, next) => {
    if (context.uid === 'api::booking.booking' && !READS.has(context.action)) {
      // The booking service writes below this layer. Anything arriving here would skip the
      // seat count and the waitlist.
      throw new errors.ForbiddenError('Bookings can only be changed through the booking API');
    }

    if (context.uid !== 'api::workshop.workshop') {
      return next();
    }

    const params = context.params as { documentId: string; data: Record<string, any> };
    const write = next as () => Promise<any>;

    switch (context.action) {
      case 'create':
        workshopService(strapi).guardCreate(params.data);
        return next();
      case 'update':
        return workshopService(strapi).guardUpdate(params.documentId, params.data, write);
      case 'delete':
        return workshopService(strapi).guardDelete(params.documentId, write);
      default:
        return next();
    }
  });
};
