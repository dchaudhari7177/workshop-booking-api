import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startApp, type TestApp } from './support/app';
import { createInstructor, createUser, createWorkshop, inHours } from './support/factories';

let app: TestApp;
type User = Awaited<ReturnType<typeof createUser>>;
let staff: User;
let asha: User;
let ben: User;
let chen: User;
let instructor: { id: number; documentId: string };

beforeAll(async () => {
  app = await startApp();
  staff = await createUser(app.strapi, 'staff');
  [asha, ben, chen] = [
    await createUser(app.strapi),
    await createUser(app.strapi),
    await createUser(app.strapi),
  ];
  instructor = await createInstructor(app.strapi);
});
afterAll(() => app?.stop());

const input = (overrides: Record<string, unknown> = {}) => ({
  data: {
    title: 'Linocut Basics',
    description: 'Carve, ink and print.',
    start_time: inHours(24),
    end_time: inHours(27),
    capacity: 3,
    price: 45.5,
    status: 'open',
    instructors: [instructor.documentId],
    ...overrides,
  },
});
const book = async (user: User, workshop: { documentId: string }) => {
  const { body } = await app
    .api(user.token)
    .post(`/api/workshops/${workshop.documentId}/book`)
    .expect(201);
  return body.data as { documentId: string; status: string };
};
const update = (workshop: { documentId: string }, data: Record<string, unknown>) =>
  app.api(staff.token).put(`/api/workshops/${workshop.documentId}`).send({ data });
const statuses = async (workshop: { documentId: string }) => {
  const { body } = await app
    .api(staff.token)
    .get(`/api/bookings?workshop=${workshop.documentId}`)
    .expect(200);
  return body.data.map(({ status }: any) => status).reverse();
};

describe('staff-only access', () => {
  const calls: Array<[string, 'get' | 'post' | 'put', string]> = [
    ['create a workshop', 'post', '/api/workshops'],
    ['edit a workshop', 'put', '/api/workshops/any'],
    ['cancel a workshop', 'post', '/api/workshops/any/cancel'],
    ['read the stats', 'get', '/api/workshops/stats'],
  ];

  it.each(calls)('only staff can %s', async (_case, method, path) => {
    await app.api()[method](path).expect(403);
    await app.api(asha.token)[method](path).expect(403);

    const asStaff = await app.api(staff.token)[method](path);
    expect(asStaff.status).not.toBe(403);
  });

  it('holds even if the permission is ticked for customers by mistake', async () => {
    const role = await app.strapi.db
      .query('plugin::users-permissions.role')
      .findOne({ where: { type: 'authenticated' } });
    const permissions = app.strapi.db.query('plugin::users-permissions.permission');
    const mistake = await permissions.create({
      data: { action: 'api::workshop.workshop.stats', role: role.id },
    });

    const { body } = await app.api(asha.token).get('/api/workshops/stats').expect(403);

    expect(body.error).toMatchObject({ name: 'PolicyError', message: 'Only staff can do this' });
    await permissions.delete({ where: { id: mistake.id } });
  });

  it('does not let anyone sign up as staff', async () => {
    const role = await app.strapi.db
      .query('plugin::users-permissions.role')
      .findOne({ where: { type: 'staff' } });
    const signUp = (extra: object) =>
      app
        .api()
        .post('/api/auth/local/register')
        .send({
          username: 'mallory',
          email: 'mallory@example.com',
          password: 'Password123!',
          ...extra,
        });

    await signUp({ role: role.id }).expect(400);
    const { body } = await signUp({}).expect(200);

    await app.api(body.jwt).get('/api/workshops/stats').expect(403);
    await app.api(body.jwt).get('/api/bookings').expect(200);
  });
});

describe('signing in', () => {
  it('returns tokens in the body, also in production over plain HTTP', async () => {
    const signIn = () =>
      app
        .api()
        .post('/api/auth/local')
        .send({ identifier: `${asha.username}@example.com`, password: 'Password123!' });
    const { NODE_ENV } = process.env;
    process.env.NODE_ENV = 'production';
    const { status, body } = await signIn();
    process.env.NODE_ENV = NODE_ENV;

    expect(status).toBe(200);
    await app.api(body.jwt).get('/api/bookings').expect(200);
    const renewed = await app
      .api()
      .post('/api/auth/refresh')
      .send({ refreshToken: body.refreshToken })
      .expect(200);
    await app.api(renewed.body.jwt).get('/api/bookings').expect(200);
  });
});

describe('creating a workshop', () => {
  it('creates a draft by default and builds a unique slug from the title', async () => {
    const first = await app
      .api(staff.token)
      .post('/api/workshops')
      .send(input({ status: undefined }))
      .expect(201);
    const second = await app.api(staff.token).post('/api/workshops').send(input()).expect(201);

    expect(first.body.data).toMatchObject({
      slug: 'linocut-basics',
      status: 'draft',
      price: 45.5,
      seats_left: 3,
      instructors: [{ documentId: instructor.documentId }],
    });
    expect(second.body.data.slug).toBe('linocut-basics-2');
    await app.api().get('/api/workshops/linocut-basics').expect(404);
    await app.api(staff.token).get('/api/workshops/linocut-basics').expect(200);
  });

  it.each([
    ['a missing title', { title: undefined }, 'title'],
    ['a blank title', { title: '     ' }, 'title'],
    ['no seats', { capacity: 0 }, 'capacity'],
    ['a fractional capacity', { capacity: 2.5 }, 'capacity'],
    ['a capacity sent as text', { capacity: '10' }, 'capacity'],
    ['a negative price', { price: -1 }, 'price'],
    ['a price with three decimals', { price: 9.999 }, 'price'],
    ['a start without a timezone', { start_time: '2030-01-01T10:00:00' }, 'start_time'],
    ['a start in the past', { start_time: inHours(-1) }, 'start_time'],
    ['an end before the start', { end_time: inHours(1) }, 'end_time'],
    ['an unknown status', { status: 'published' }, 'status'],
    ['a workshop that starts out cancelled', { status: 'cancelled' }, 'status'],
    ['no instructors', { instructors: [] }, 'instructors'],
    ['an unknown instructor', { instructors: ['nobody'] }, 'instructors'],
    ['an unknown cover image', { cover_image: 999 }, 'cover_image'],
    ['a badly formed slug', { slug: 'Not A Slug' }, 'slug'],
    ['a computed field', { seats_left: 99 }, 'seats_left'],
  ])('answers 400 for %s', async (_case, overrides, field) => {
    const { body } = await app
      .api(staff.token)
      .post('/api/workshops')
      .send(input(overrides))
      .expect(400);

    expect(body.error.name).toBe('ValidationError');
    expect(JSON.stringify(body.error)).toContain(field);
  });

  it('answers 400 when the body is empty, not wrapped in data, or broken JSON', async () => {
    await app.api(staff.token).post('/api/workshops').expect(400);
    await app.api(staff.token).post('/api/workshops').send(input().data).expect(400);
    await app
      .api(staff.token)
      .post('/api/workshops')
      .set('Content-Type', 'application/json')
      .send('{"data": ')
      .expect(400);
  });

  it('accepts an uploaded image as the cover', async () => {
    const png = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
      'base64'
    );
    const upload = await app
      .api(staff.token)
      .post('/api/upload')
      .attach('files', png, { filename: 'cover.png', contentType: 'image/png' })
      .expect(201);
    await app
      .api(asha.token)
      .post('/api/upload')
      .attach('files', png, { filename: 'cover.png', contentType: 'image/png' })
      .expect(403);

    const { body } = await app
      .api(staff.token)
      .post('/api/workshops')
      .send(input({ cover_image: upload.body[0].id }))
      .expect(201);

    expect(body.data.cover_image).toMatchObject({ url: upload.body[0].url, width: 1, height: 1 });
    await app.strapi
      .plugin('upload')
      .service('upload')
      .remove(
        await app.strapi.db
          .query('plugin::upload.file')
          .findOne({ where: { id: upload.body[0].id } })
      );
  });
});

describe('editing a workshop', () => {
  it('changes only the fields that were sent', async () => {
    const workshop = await createWorkshop(app.strapi, { instructors: [instructor.id] });

    const { body } = await update(workshop, { price: 80 }).expect(200);

    expect(body.data).toMatchObject({ price: 80, title: workshop.title, capacity: 5 });
    expect(body.data.instructors).toHaveLength(1);
  });

  it('promotes from the waitlist, oldest first, when capacity goes up', async () => {
    const workshop = await createWorkshop(app.strapi, { capacity: 1 });
    await book(asha, workshop);
    await book(ben, workshop);
    await book(chen, workshop);

    await update(workshop, { capacity: 2 }).expect(200);

    expect(await statuses(workshop)).toEqual(['confirmed', 'confirmed', 'waitlisted']);
  });

  it('refuses a capacity below the confirmed bookings', async () => {
    const workshop = await createWorkshop(app.strapi, { capacity: 3 });
    await book(asha, workshop);
    await book(ben, workshop);

    const { body } = await update(workshop, { capacity: 1 }).expect(409);

    expect(body.error.details).toEqual({ code: 'CAPACITY_BELOW_CONFIRMED', confirmed: 2 });
    await update(workshop, { capacity: 2 }).expect(200);
  });

  it('refuses to turn a booked workshop back into a draft', async () => {
    const workshop = await createWorkshop(app.strapi);
    await book(asha, workshop);

    const { body } = await update(workshop, { status: 'draft' }).expect(409);

    expect(body.error.details.code).toBe('WORKSHOP_HAS_BOOKINGS');
  });

  it('checks a new time against the stored one', async () => {
    const workshop = await createWorkshop(app.strapi);

    await update(workshop, { end_time: inHours(1) }).expect(400);
    await update(workshop, { start_time: inHours(-5) }).expect(400);
  });

  it('can still correct a workshop that already started', async () => {
    const start = inHours(-1);
    const workshop = await createWorkshop(app.strapi, { start_time: start, end_time: inHours(1) });

    await update(workshop, { title: 'Corrected title', start_time: start }).expect(200);
  });

  it('keeps its own slug but cannot take another one', async () => {
    const workshop = await createWorkshop(app.strapi);
    const other = await createWorkshop(app.strapi);

    await update(workshop, { slug: workshop.slug }).expect(200);
    const { body } = await update(workshop, { slug: other.slug }).expect(409);

    expect(body.error.details.code).toBe('SLUG_TAKEN');
  });

  it('answers 400 for an empty change and 404 for an unknown workshop', async () => {
    const workshop = await createWorkshop(app.strapi);

    await update(workshop, {}).expect(400);
    await update({ documentId: 'missing' }, { price: 1 }).expect(404);
  });
});

describe('cancelling a workshop', () => {
  it('cancels every booking and frees nobody from the waitlist', async () => {
    const workshop = await createWorkshop(app.strapi, { capacity: 1 });
    const other = await createWorkshop(app.strapi);
    await book(asha, workshop);
    await book(ben, workshop);
    await book(asha, other);

    const { body } = await app
      .api(staff.token)
      .post(`/api/workshops/${workshop.documentId}/cancel`)
      .expect(200);

    expect(body.data.status).toBe('cancelled');
    expect(await statuses(workshop)).toEqual(['cancelled', 'cancelled']);
    expect(await statuses(other)).toEqual(['confirmed']);
  });

  it('does the same when the status is edited to cancelled', async () => {
    const workshop = await createWorkshop(app.strapi, { capacity: 1 });
    await book(asha, workshop);
    await book(ben, workshop);

    await update(workshop, { status: 'cancelled' }).expect(200);

    expect(await statuses(workshop)).toEqual(['cancelled', 'cancelled']);
  });

  it('is final', async () => {
    const workshop = await createWorkshop(app.strapi, { state: 'cancelled' });

    await update(workshop, { status: 'open' }).expect(409);
    await app.api(staff.token).post(`/api/workshops/${workshop.documentId}/cancel`).expect(409);
    await app.api(staff.token).post('/api/workshops/missing/cancel').expect(404);
  });
});

describe('changes made in the admin panel', () => {
  const entry = (uid: string, documentId: string) =>
    `/content-manager/collection-types/${uid}/${documentId}`;
  const workshopEntry = ({ documentId }: { documentId: string }) =>
    entry('api::workshop.workshop', documentId);
  let adminToken: string;

  beforeAll(async () => {
    const { body } = await app
      .api()
      .post('/admin/register-admin')
      .send({
        firstname: 'Ada',
        lastname: 'Admin',
        email: 'admin@example.com',
        password: 'Password123!',
      })
      .expect(200);
    adminToken = body.data.token;
  });

  it('can save a workshop, and follows the booking rules', async () => {
    const workshop = await createWorkshop(app.strapi, { capacity: 1 });
    await book(asha, workshop);
    await book(ben, workshop);
    const save = (changes: object) =>
      app.api(adminToken).put(workshopEntry(workshop)).send(changes);
    // The panel sends the whole form, not only what changed.
    const { title, slug, start_time, end_time, price, state } = workshop;
    const form = { title, slug, start_time, end_time, price, state };

    await save({ ...form, capacity: 2 }).expect(200);
    expect(await statuses(workshop)).toEqual(['confirmed', 'confirmed']);
    await save({ ...form, capacity: 1 }).expect(409);
    await save({ ...form, capacity: 2, state: 'cancelled' }).expect(200);
    expect(await statuses(workshop)).toEqual(['cancelled', 'cancelled']);
  });

  it('cannot delete a booked workshop or edit a booking', async () => {
    const booked = await createWorkshop(app.strapi);
    const empty = await createWorkshop(app.strapi);
    const booking = await book(asha, booked);

    await app.api(adminToken).delete(workshopEntry(booked)).expect(409);
    await app.api(adminToken).delete(workshopEntry(empty)).expect(200);
    await app
      .api(adminToken)
      .put(entry('api::booking.booking', booking.documentId))
      .send({ state: 'cancelled' })
      .expect(403);
    expect(await statuses(booked)).toEqual(['confirmed']);
  });
});

describe('bookings as seen by staff', () => {
  it('lists every booking with its user, and can open and cancel any of them', async () => {
    const workshop = await createWorkshop(app.strapi, { capacity: 1 });
    const first = await book(asha, workshop);
    await book(ben, workshop);

    const { body } = await app
      .api(staff.token)
      .get(`/api/bookings?workshop=${workshop.documentId}`)
      .expect(200);
    expect(body.data.map(({ user }: any) => user.username)).toEqual([ben.username, asha.username]);
    expect(Object.keys(body.data[0].user).sort()).toEqual(['email', 'id', 'username']);

    await app.api(staff.token).get(`/api/bookings/${first.documentId}`).expect(200);
    await app.api(staff.token).post(`/api/bookings/${first.documentId}/cancel`).expect(200);
    expect(await statuses(workshop)).toEqual(['cancelled', 'confirmed']);
  });
});

describe('GET /api/workshops/stats', () => {
  it('returns confirmed count, waitlist count and revenue for each workshop', async () => {
    await app.strapi.db.query('api::booking.booking').deleteMany();
    await app.strapi.db.query('api::workshop.workshop').deleteMany();
    const busy = await createWorkshop(app.strapi, {
      title: 'Busy',
      capacity: 2,
      price: 0.1,
      start_time: inHours(10),
    });
    await createWorkshop(app.strapi, { title: 'Draft', state: 'draft', start_time: inHours(20) });
    const cancelled = await createWorkshop(app.strapi, {
      title: 'Cancelled',
      start_time: inHours(30),
    });
    const seat = await book(asha, busy);
    await book(ben, busy);
    await book(chen, busy);
    await book(asha, cancelled);
    await app.api(staff.token).post(`/api/workshops/${cancelled.documentId}/cancel`).expect(200);

    const rows = async (query = '') =>
      (await app.api(staff.token).get(`/api/workshops/stats${query}`).expect(200)).body.data.map(
        ({ title, confirmed_count, waitlist_count, revenue }: any) => [
          title,
          confirmed_count,
          waitlist_count,
          revenue,
        ]
      );

    expect(await rows()).toEqual([
      ['Busy', 2, 1, 0.2],
      ['Draft', 0, 0, 0],
      ['Cancelled', 0, 0, 0],
    ]);
    expect(await rows('?status=draft')).toEqual([['Draft', 0, 0, 0]]);

    await update(busy, { capacity: 3 }).expect(200);
    // 3 x 0.10 in floating point would be 0.30000000000000004.
    expect(await rows('?pagination[pageSize]=1')).toEqual([['Busy', 3, 0, 0.3]]);

    await app.api(asha.token).post(`/api/bookings/${seat.documentId}/cancel`).expect(200);
    expect(await rows('?pagination[pageSize]=1')).toEqual([['Busy', 2, 0, 0.2]]);
    await app.api(staff.token).get('/api/workshops/stats?status=nope').expect(400);
  });
});
