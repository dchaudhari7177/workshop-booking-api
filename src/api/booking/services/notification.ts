import type { Core } from '@strapi/strapi';

interface NotifiableBooking {
  reference: string;
  status: string;
}

/**
 * Where emails would go. These run after the transaction commits, so nobody is told about
 * a booking that was rolled back, and a slow mail server never holds the workshop lock.
 */
const createNotificationService = ({ strapi }: { strapi: Core.Strapi }) => {
  const send = (template: string, { reference }: NotifiableBooking) =>
    strapi.log.info(`[email stub] ${template} -> booking ${reference}`);

  return {
    booked: (booking: NotifiableBooking) => send(`booking-${booking.status}`, booking),
    cancelled: (booking: NotifiableBooking) => send('booking-cancelled', booking),
    promoted: (booking: NotifiableBooking) => send('promoted-from-waitlist', booking),
    workshopCancelled: (booking: NotifiableBooking) => send('workshop-cancelled', booking),
  };
};

export type NotificationService = ReturnType<typeof createNotificationService>;

export default createNotificationService;
