import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startApp, type TestApp } from './support/app';
import { createInstructor, createUser, createWorkshop, inHours } from './support/factories';

/**
 * These send real HTTP requests in parallel. Run them on Postgres too
 * (`npm run test:postgres`): that is where transactions actually overlap.
 */
let app: TestApp;
type User = Awaited<ReturnType<typeof createUser>>;
let users: User[];
let staff: User;

beforeAll(async () => {
  app = await startApp();
  staff = await createUser(app.strapi, 'staff');
  users = [];
  for (let index = 0; index < 20; index += 1) {
    users.push(await createUser(app.strapi));
  }
});
afterAll(() => app?.stop());

const book = (user: User, workshop: { documentId: string }) =>
  app.api(user.token).post(`/api/workshops/${workshop.documentId}/book`);
const newWorkshop = async () => ({
  title: 'Contested',
  start_time: inHours(24),
  end_time: inHours(26),
  capacity: 5,
  price: 10,
  instructors: [(await createInstructor(app.strapi)).documentId],
});
const create = (data: object) => app.api(staff.token).post('/api/workshops').send({ data });
const count = (workshop: { id: number }, status: string) =>
  app.strapi.db.query('api::booking.booking').count({ where: { workshop: workshop.id, status } });
const statusesOf = (responses: Array<{ status: number }>) =>
  responses.map(({ status }) => status).sort();

describe('requests at the same moment', () => {
  it('gives the last seat to exactly one of two people', async () => {
    for (let round = 0; round < 10; round += 1) {
      const workshop = await createWorkshop(app.strapi, { capacity: 1 });

      const responses = await Promise.all([book(users[0], workshop), book(users[1], workshop)]);

      expect(responses.map(({ body }) => body.data.status).sort()).toEqual([
        'confirmed',
        'waitlisted',
      ]);
    }
  });

  it('never overbooks when 20 people want 5 seats', async () => {
    const workshop = await createWorkshop(app.strapi, { capacity: 5 });

    const responses = await Promise.all(users.map((user) => book(user, workshop)));

    expect(statusesOf(responses)).toEqual(Array(20).fill(201));
    expect(await count(workshop, 'confirmed')).toBe(5);
    expect(await count(workshop, 'waitlisted')).toBe(15);
  });

  it('creates one booking when the same user clicks ten times', async () => {
    const workshop = await createWorkshop(app.strapi, { capacity: 5 });

    const responses = await Promise.all(Array.from({ length: 10 }, () => book(users[0], workshop)));

    expect(statusesOf(responses)).toEqual([201, ...Array(9).fill(409)]);
    expect(await count(workshop, 'confirmed')).toBe(1);
  });

  it('refills every seat, in queue order, when five people cancel together', async () => {
    const workshop = await createWorkshop(app.strapi, { capacity: 5 });
    const bookings: string[] = [];
    for (const user of users.slice(0, 12)) {
      bookings.push((await book(user, workshop).expect(201)).body.data.documentId);
    }

    await Promise.all(
      users
        .slice(0, 5)
        .map((user, index) =>
          app.api(user.token).post(`/api/bookings/${bookings[index]}/cancel`).expect(200)
        )
    );

    const rows = await app.strapi.db
      .query('api::booking.booking')
      .findMany({ where: { workshop: workshop.id }, orderBy: { id: 'asc' } });
    expect(rows.map(({ status }) => status)).toEqual([
      ...Array(5).fill('cancelled'),
      ...Array(5).fill('confirmed'),
      ...Array(2).fill('waitlisted'),
    ]);
  });

  it('frees one seat when the same booking is cancelled five times at once', async () => {
    const workshop = await createWorkshop(app.strapi, { capacity: 1 });
    const seat = (await book(users[0], workshop).expect(201)).body.data.documentId;
    await book(users[1], workshop).expect(201);
    await book(users[2], workshop).expect(201);

    const responses = await Promise.all(
      Array.from({ length: 5 }, () => app.api(users[0].token).post(`/api/bookings/${seat}/cancel`))
    );

    expect(statusesOf(responses)).toEqual([200, 409, 409, 409, 409]);
    expect(await count(workshop, 'confirmed')).toBe(1);
    expect(await count(workshop, 'waitlisted')).toBe(1);
  });

  it('leaves no active booking behind when a workshop is cancelled during a rush', async () => {
    const workshop = await createWorkshop(app.strapi, { capacity: 5 });

    const [cancelled, ...booked] = await Promise.all([
      app.api(staff.token).post(`/api/workshops/${workshop.documentId}/cancel`),
      ...users.map((user) => book(user, workshop)),
    ]);

    expect(cancelled.status).toBe(200);
    expect(booked.every(({ status }) => status === 201 || status === 409)).toBe(true);
    expect(await count(workshop, 'confirmed')).toBe(0);
    expect(await count(workshop, 'waitlisted')).toBe(0);
  });

  it('gives a contested slug to one workshop', async () => {
    // Where the losers are caught depends on timing, so try it more than once.
    for (let round = 0; round < 10; round += 1) {
      const data = { ...(await newWorkshop()), slug: `contested-${round}` };

      const responses = await Promise.all(Array.from({ length: 5 }, () => create(data)));

      expect(statusesOf(responses)).toEqual([201, 409, 409, 409, 409]);
    }
  });

  it('finds a free slug for each of five workshops created with the same title', async () => {
    const data = { ...(await newWorkshop()), title: 'Same title' };

    const responses = await Promise.all(Array.from({ length: 5 }, () => create(data)));

    expect(statusesOf(responses)).toEqual(Array(5).fill(201));
    expect(responses.map(({ body }) => body.data.slug).sort()).toEqual([
      'same-title',
      'same-title-2',
      'same-title-3',
      'same-title-4',
      'same-title-5',
    ]);
  });
});

describe('the database as a second line of defence', () => {
  it('refuses two active bookings for one user and workshop, even without the lock', async () => {
    const row = (reference: string) => ({
      data: { reference, status: 'confirmed', active_key: 'same:key' },
    });
    await app.strapi.db.query('api::booking.booking').create(row('WB-FIRST'));

    await expect(
      app.strapi.db.query('api::booking.booking').create(row('WB-SECOND'))
    ).rejects.toThrow(/unique/i);
  });

  it('refuses to take the workshop lock outside a transaction', async () => {
    const workshop = await createWorkshop(app.strapi);

    await expect(
      app.strapi.service('api::workshop.workshop').lock(workshop.documentId)
    ).rejects.toThrow('inside a transaction');
  });
});
