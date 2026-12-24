const staffOnly = { policies: ['global::is-staff'] };

export default {
  type: 'content-api',
  routes: [
    { method: 'GET', path: '/workshops', handler: 'workshop.find' },
    // Before /workshops/:id, which would otherwise read "stats" as an id.
    { method: 'GET', path: '/workshops/stats', handler: 'workshop.stats', config: staffOnly },
    { method: 'GET', path: '/workshops/:id', handler: 'workshop.findOne' },
    { method: 'POST', path: '/workshops', handler: 'workshop.create', config: staffOnly },
  ],
};
