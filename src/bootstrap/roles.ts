import type { Core } from '@strapi/strapi';

const ROLE = 'plugin::users-permissions.role';
const PERMISSION = 'plugin::users-permissions.permission';

const BROWSE = [
  'api::workshop.workshop.find',
  'api::workshop.workshop.findOne',
  'api::instructor.instructor.find',
  'api::instructor.instructor.findOne',
];

const BOOK = [
  'api::booking.booking.create',
  'api::booking.booking.find',
  'api::booking.booking.findOne',
  'api::booking.booking.cancel',
];

/** Which endpoints each role may call, keyed by role type. */
const ACCESS: Record<string, string[]> = {
  public: BROWSE,
  authenticated: [...BROWSE, ...BOOK],
};

/**
 * Grants the API's permissions on every start, so a fresh database works without any
 * clicking in the admin panel. It only adds what is missing and never removes anything.
 */
export const ensureRolesAndPermissions = async (strapi: Core.Strapi) => {
  for (const [type, actions] of Object.entries(ACCESS)) {
    const role = await strapi.db.query(ROLE).findOne({ where: { type } });
    const granted = await strapi.db.query(PERMISSION).findMany({ where: { role: role.id } });
    const missing = actions.filter((action) => !granted.some((entry) => entry.action === action));

    for (const action of missing) {
      await strapi.db.query(PERMISSION).create({ data: { action, role: role.id } });
    }
  }
};
