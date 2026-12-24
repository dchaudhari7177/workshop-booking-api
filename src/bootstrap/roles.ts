import type { Core } from '@strapi/strapi';
import { STAFF_ROLE } from '../utils/viewer';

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

const MANAGE = [
  'api::workshop.workshop.create',
  'api::workshop.workshop.update',
  'api::workshop.workshop.cancel',
  'api::workshop.workshop.stats',
  // For cover images: upload a file first, then send its id with the workshop.
  'plugin::upload.content-api.upload',
];

/** Which endpoints each role may call, keyed by role type. */
const ACCESS: Record<string, string[]> = {
  public: BROWSE,
  authenticated: [...BROWSE, ...BOOK],
  [STAFF_ROLE]: [...BROWSE, ...BOOK, ...MANAGE, 'plugin::users-permissions.user.me'],
};

const ensureStaffRole = async (strapi: Core.Strapi) => {
  const existing = await strapi.db.query(ROLE).findOne({ where: { type: STAFF_ROLE } });

  if (!existing) {
    await strapi.db.query(ROLE).create({
      data: {
        name: 'Staff',
        type: STAFF_ROLE,
        description: 'Manages workshops and sees all bookings.',
      },
    });
  }
};

/**
 * Creates the staff role and grants the API's permissions on every start, so a fresh
 * database works without any clicking in the admin panel. It only adds what is missing and
 * never removes anything.
 */
export const ensureRolesAndPermissions = async (strapi: Core.Strapi) => {
  await ensureStaffRole(strapi);

  for (const [type, actions] of Object.entries(ACCESS)) {
    const role = await strapi.db.query(ROLE).findOne({ where: { type } });
    const granted = await strapi.db.query(PERMISSION).findMany({ where: { role: role.id } });
    const missing = actions.filter((action) => !granted.some((entry) => entry.action === action));

    for (const action of missing) {
      await strapi.db.query(PERMISSION).create({ data: { action, role: role.id } });
    }
  }
};
