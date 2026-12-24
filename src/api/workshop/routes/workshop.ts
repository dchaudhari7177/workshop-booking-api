export default {
  type: 'content-api',
  routes: [
    { method: 'GET', path: '/workshops', handler: 'workshop.find' },
    { method: 'GET', path: '/workshops/:id', handler: 'workshop.findOne' },
  ],
};
