import type { Core } from '@strapi/strapi';

const HOUR = 60 * 60 * 1000;
let sequence = 0;

/** An ISO timestamp this many hours from now. Negative values are in the past. */
export const inHours = (hours: number) => new Date(Date.now() + hours * HOUR).toISOString();

export const createUser = async (strapi: Core.Strapi, roleType = 'authenticated') => {
  sequence += 1;
  const role = await strapi.db
    .query('plugin::users-permissions.role')
    .findOne({ where: { type: roleType } });
  const user = await strapi
    .plugin('users-permissions')
    .service('user')
    .add({
      username: `${roleType}-${sequence}`,
      email: `${roleType}-${sequence}@example.com`,
      password: 'Password123!',
      provider: 'local',
      confirmed: true,
      role: role.id,
    });
  const token: string = await strapi
    .plugin('users-permissions')
    .service('jwt')
    .issue({ id: user.id });

  return { id: user.id as number, username: user.username as string, token };
};

export const createInstructor = (strapi: Core.Strapi, name = 'Asha Rao') =>
  strapi.db.query('api::instructor.instructor').create({ data: { name, bio: `${name} teaches.` } });

/** Writes straight to the database, so tests can also set up past or cancelled workshops. */
export const createWorkshop = (strapi: Core.Strapi, overrides: Record<string, unknown> = {}) => {
  sequence += 1;

  return strapi.db.query('api::workshop.workshop').create({
    data: {
      title: `Workshop ${sequence}`,
      slug: `workshop-${sequence}`,
      start_time: inHours(48),
      end_time: inHours(50),
      capacity: 5,
      price: 100,
      status: 'open',
      ...overrides,
    },
  });
};
