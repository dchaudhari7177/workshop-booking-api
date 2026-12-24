import { defineApp } from '@strapi/strapi';
import { ensureRolesAndPermissions } from './bootstrap/roles';
import { protectBookings } from './document-middlewares/protect-bookings';

export default defineApp({
  register({ strapi }) {
    protectBookings(strapi);
  },

  async bootstrap({ strapi }) {
    await ensureRolesAndPermissions(strapi);
  },
});
