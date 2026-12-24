import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startApp, type TestApp } from './support/app';
import { createUser, createWorkshop, inHours } from './support/factories';

let app: TestApp;
type User = Awaited<ReturnType<typeof createUser>>;
let asha: User;
let ben: User;
let chen: User;
let dia: User;

beforeAll(async () => {
  app = await startApp();
  [asha, ben, chen, dia] = [
    await createUser(app.strapi),
    await createUser(app.strapi),
    await createUser(app.strapi),
    await createUser(app.strapi),
  ];
});
afterAll(() => app?.stop());

const book = (user: User, workshop: { documentId: string }) =>
  app.api(user.token).post(`/api/workshops/${workshop.documentId}/book`);
const cancel = (user: User, documentId: string) =>
  app.api(user.token).post(`/api/bookings/${documentId}/cancel`);
const statusOf = async (user: User, documentId: string) =>
  (await app.api(user.token).get(`/api/bookings/${documentId}`).expect(200)).body.data.status;
const seatsLeft = async (workshop: { documentId: string }) =>
  (await app.api().get(`/api/workshops/${workshop.documentId}`).expect(200)).body.data.seats_left;

describe('booking a workshop', () => {
  it('confirms the booking while seats are left, and seats_left goes down', async () => {
    const workshop = await createWorkshop(app.strapi, { capacity: 2 });

    const { body } = await book(asha, workshop).expect(201);

    expect(body.data).toMatchObject({
      status: 'confirmed',
      cancelled_at: null,
      workshop: { documentId: workshop.documentId },
    });
    expect(body.data.reference).toMatch(/^WB-[2-9A-HJKMNP-TV-Z]{8}$/);
    expect(body.data.confirmed_at).toEqual(expect.any(String));
    expect(await seatsLeft(workshop)).toBe(1);
  });

  it('waitlists the booking when the workshop is full, and seats_left stays at 0', async () => {
    const workshop = await createWorkshop(app.strapi, { capacity: 1 });
    await book(asha, workshop).expect(201);

    const { body } = await book(ben, workshop).expect(201);

    expect(body.data).toMatchObject({ status: 'waitlisted', confirmed_at: null });
    expect(await seatsLeft(workshop)).toBe(0);
  });

  it('refuses a second booking by the same user, confirmed or waitlisted', async () => {
    const workshop = await createWorkshop(app.strapi, { capacity: 1 });
    const first = await book(asha, workshop).expect(201);
    await book(ben, workshop).expect(201);

    const confirmedAgain = await book(asha, workshop).expect(409);
    const waitlistedAgain = await book(ben, workshop).expect(409);

    expect(confirmedAgain.body.error).toMatchObject({
      status: 409,
      name: 'ConflictError',
      message: 'You already have a booking for this workshop',
      details: {
        code: 'ALREADY_BOOKED',
        booking: first.body.data.documentId,
        status: 'confirmed',
      },
    });
    expect(waitlistedAgain.body.error.details.status).toBe('waitlisted');
  });

  it('lets a user book again after cancelling, at the back of the queue', async () => {
    const workshop = await createWorkshop(app.strapi, { capacity: 1 });
    const first = await book(asha, workshop).expect(201);
    await book(ben, workshop).expect(201);
    await cancel(asha, first.body.data.documentId).expect(200);

    const second = await book(asha, workshop).expect(201);

    expect(second.body.data.status).toBe('waitlisted');
    expect(second.body.data.reference).not.toBe(first.body.data.reference);
  });

  it.each([
    ['cancelled', { status: 'cancelled' }, 409, 'WORKSHOP_CANCELLED'],
    ['already started', { start_time: inHours(-1) }, 409, 'WORKSHOP_STARTED'],
    ['draft', { status: 'draft' }, 404, undefined],
  ])('refuses to book a workshop that is %s', async (_case, overrides, status, code) => {
    const workshop = await createWorkshop(app.strapi, overrides);

    const { body } = await book(asha, workshop).expect(status);

    expect(body.error.details.code).toBe(code);
  });

  it('answers 404 for a workshop that does not exist', async () => {
    await book(asha, { documentId: 'missing' }).expect(404);
  });

  it('refuses anonymous visitors and invalid tokens', async () => {
    const workshop = await createWorkshop(app.strapi);
    const path = `/api/workshops/${workshop.documentId}/book`;

    await app.api().post(path).expect(403);
    await app.api('not-a-token').post(path).expect(401);
  });

  it('takes the user from the token and ignores the request body', async () => {
    const workshop = await createWorkshop(app.strapi, { capacity: 1 });

    const { body } = await book(asha, workshop)
      .send({ data: { user: ben.id, status: 'cancelled' } })
      .expect(201);

    expect(body.data.status).toBe('confirmed');
    await app.api(asha.token).get(`/api/bookings/${body.data.documentId}`).expect(200);
    await app.api(ben.token).get(`/api/bookings/${body.data.documentId}`).expect(404);
  });
});

describe('cancelling a booking', () => {
  it('promotes the oldest waitlisted booking, and only that one', async () => {
    const workshop = await createWorkshop(app.strapi, { capacity: 1 });
    const seat = (await book(asha, workshop).expect(201)).body.data.documentId;
    const oldest = (await book(ben, workshop).expect(201)).body.data.documentId;
    const newest = (await book(chen, workshop).expect(201)).body.data.documentId;

    const { body } = await cancel(asha, seat).expect(200);

    expect(body.data).toMatchObject({
      status: 'cancelled',
      cancelled_at: expect.any(String),
    });
    expect(await statusOf(ben, oldest)).toBe('confirmed');
    expect(await statusOf(chen, newest)).toBe('waitlisted');
    expect(await seatsLeft(workshop)).toBe(0);
  });

  it('promotes nobody when a waitlisted booking is cancelled', async () => {
    const workshop = await createWorkshop(app.strapi, { capacity: 1 });
    await book(asha, workshop).expect(201);
    const second = (await book(ben, workshop).expect(201)).body.data.documentId;
    const third = (await book(chen, workshop).expect(201)).body.data.documentId;

    await cancel(ben, second).expect(200);

    expect(await statusOf(chen, third)).toBe('waitlisted');
  });

  it('skips waitlisted bookings that were cancelled in the meantime', async () => {
    const workshop = await createWorkshop(app.strapi, { capacity: 1 });
    const seat = (await book(asha, workshop).expect(201)).body.data.documentId;
    const left = (await book(ben, workshop).expect(201)).body.data.documentId;
    const next = (await book(chen, workshop).expect(201)).body.data.documentId;
    await cancel(ben, left).expect(200);

    await cancel(asha, seat).expect(200);

    expect(await statusOf(ben, left)).toBe('cancelled');
    expect(await statusOf(chen, next)).toBe('confirmed');
  });

  it('gives the seat back when nobody is waiting', async () => {
    const workshop = await createWorkshop(app.strapi, { capacity: 1 });
    const seat = (await book(asha, workshop).expect(201)).body.data.documentId;

    await cancel(asha, seat).expect(200);

    expect(await seatsLeft(workshop)).toBe(1);
  });

  it('refuses to cancel twice, so one seat cannot promote two people', async () => {
    const workshop = await createWorkshop(app.strapi, { capacity: 1 });
    const seat = (await book(asha, workshop).expect(201)).body.data.documentId;
    await book(ben, workshop).expect(201);
    const third = (await book(chen, workshop).expect(201)).body.data.documentId;
    await cancel(asha, seat).expect(200);

    const { body } = await cancel(asha, seat).expect(409);

    expect(body.error.details.code).toBe('BOOKING_ALREADY_CANCELLED');
    expect(await statusOf(chen, third)).toBe('waitlisted');
  });

  it('refuses to cancel once the workshop has started', async () => {
    const workshop = await createWorkshop(app.strapi);
    const seat = (await book(asha, workshop).expect(201)).body.data.documentId;
    await app.strapi.db
      .query('api::workshop.workshop')
      .update({ where: { id: workshop.id }, data: { start_time: inHours(-1) } });

    const { body } = await cancel(asha, seat).expect(409);

    expect(body.error.details.code).toBe('WORKSHOP_STARTED');
  });
});

describe('privacy between users', () => {
  it("does not let a user see or cancel someone else's booking", async () => {
    const workshop = await createWorkshop(app.strapi);
    const seat = (await book(asha, workshop).expect(201)).body.data.documentId;

    await app.api(ben.token).get(`/api/bookings/${seat}`).expect(404);
    await cancel(ben, seat).expect(404);
    await app.api().get(`/api/bookings/${seat}`).expect(403);
    await app.api().post(`/api/bookings/${seat}/cancel`).expect(403);

    expect(await statusOf(asha, seat)).toBe('confirmed');
  });

  it('lists only my own bookings, newest first, without user details', async () => {
    const first = await createWorkshop(app.strapi);
    const second = await createWorkshop(app.strapi);
    await book(ben, first).expect(201);
    await book(dia, first).expect(201);
    await book(dia, second).expect(201);

    const { body } = await app.api(dia.token).get('/api/bookings').expect(200);

    expect(body.data.map((booking: any) => booking.workshop.documentId)).toEqual([
      second.documentId,
      first.documentId,
    ]);
    expect(body.meta.pagination.total).toBe(2);
    expect(body.data[0]).not.toHaveProperty('user');
    expect(body.data[0]).not.toHaveProperty('active_key');
  });

  it('filters my bookings and rejects filters it does not know', async () => {
    const workshop = await createWorkshop(app.strapi, { capacity: 1 });
    await book(ben, workshop).expect(201);
    await book(dia, workshop).expect(201);

    const { body } = await app
      .api(dia.token)
      .get(`/api/bookings?status=waitlisted&workshop=${workshop.documentId}`)
      .expect(200);

    expect(body.data).toHaveLength(1);
    await app.api(dia.token).get('/api/bookings?status=lost').expect(400);
    await app.api(dia.token).get(`/api/bookings?user=${ben.id}`).expect(400);
  });
});
