import { defineApp } from '@strapi/strapi';
import { ensureRolesAndPermissions } from './bootstrap/roles';

export default defineApp({
  async bootstrap({ strapi }) {
    await ensureRolesAndPermissions(strapi);
  },
});
