export default {
  type: 'content-api',
  routes: [
    { method: 'GET', path: '/instructors', handler: 'instructor.find' },
    { method: 'GET', path: '/instructors/:id', handler: 'instructor.findOne' },
  ],
};
