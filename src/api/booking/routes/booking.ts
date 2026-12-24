export default {
  type: 'content-api',
  routes: [
    { method: 'POST', path: '/workshops/:id/book', handler: 'booking.create' },
    { method: 'GET', path: '/bookings', handler: 'booking.find' },
    { method: 'GET', path: '/bookings/:id', handler: 'booking.findOne' },
    { method: 'POST', path: '/bookings/:id/cancel', handler: 'booking.cancel' },
  ],
};
