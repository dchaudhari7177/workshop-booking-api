import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { startApp, type TestApp } from './support/app';
import { createInstructor, createWorkshop, inHours } from './support/factories';

let app: TestApp;

beforeAll(async () => {
  app = await startApp();
});
afterAll(() => app?.stop());
beforeEach(async () => {
  await app.strapi.db.query('api::workshop.workshop').deleteMany();
});

const titles = (response: { body: any }) => response.body.data.map(({ title }: any) => title);

describe('GET /api/workshops', () => {
  it('returns only open workshops that start in the future, soonest first', async () => {
    await createWorkshop(app.strapi, { title: 'Later', start_time: inHours(72) });
    await createWorkshop(app.strapi, { title: 'Sooner', start_time: inHours(24) });
    await createWorkshop(app.strapi, { title: 'Draft', status: 'draft' });
    await createWorkshop(app.strapi, { title: 'Cancelled', status: 'cancelled' });
    await createWorkshop(app.strapi, { title: 'Started', start_time: inHours(-1) });

    const response = await app.api().get('/api/workshops').expect(200);

    expect(titles(response)).toEqual(['Sooner', 'Later']);
  });

  it('includes seats_left, the price as a number and the instructors', async () => {
    const instructor = await createInstructor(app.strapi, 'Mira Sen');
    await createWorkshop(app.strapi, {
      capacity: 7,
      price: 49.5,
      instructors: [instructor.id],
    });

    const { body } = await app.api().get('/api/workshops').expect(200);

    expect(body.data[0]).toMatchObject({ capacity: 7, seats_left: 7, price: 49.5 });
    expect(body.data[0].instructors).toEqual([
      {
        documentId: instructor.documentId,
        name: 'Mira Sen',
        bio: 'Mira Sen teaches.',
        photo: null,
      },
    ]);
  });

  it('filters by instructor', async () => {
    const asha = await createInstructor(app.strapi, 'Asha');
    const ben = await createInstructor(app.strapi, 'Ben');
    await createWorkshop(app.strapi, { title: 'Both', instructors: [asha.id, ben.id] });
    await createWorkshop(app.strapi, { title: 'Ben only', instructors: [ben.id] });

    const byAsha = await app.api().get(`/api/workshops?instructor=${asha.documentId}`).expect(200);
    const byNobody = await app.api().get('/api/workshops?instructor=unknown').expect(200);

    expect(titles(byAsha)).toEqual(['Both']);
    // The filter must not trim the instructor list of the workshops it returns.
    expect(byAsha.body.data[0].instructors).toHaveLength(2);
    expect(byNobody.body.data).toEqual([]);
  });

  it('filters by date range and treats a bare date as the whole UTC day', async () => {
    const year = new Date().getUTCFullYear() + 1;
    await createWorkshop(app.strapi, {
      title: 'Before',
      start_time: `${year}-03-09T23:59:00.000Z`,
    });
    await createWorkshop(app.strapi, {
      title: 'Morning',
      start_time: `${year}-03-10T00:00:00.000Z`,
    });
    await createWorkshop(app.strapi, {
      title: 'Evening',
      start_time: `${year}-03-12T21:30:00.000Z`,
    });
    await createWorkshop(app.strapi, { title: 'After', start_time: `${year}-03-13T00:00:00.000Z` });

    const range = await app.api().get(`/api/workshops?from=${year}-03-10&to=${year}-03-12`);
    const exact = await app
      .api()
      .get('/api/workshops')
      .query({ from: `${year}-03-12T21:30:00Z`, to: `${year}-03-13T05:30:00+05:30` });

    expect(titles(range)).toEqual(['Morning', 'Evening']);
    expect(titles(exact)).toEqual(['Evening', 'After']);
  });

  it('does not bring past workshops back when the range starts in the past', async () => {
    await createWorkshop(app.strapi, { title: 'Past', start_time: inHours(-24) });
    await createWorkshop(app.strapi, { title: 'Next', start_time: inHours(24) });

    const response = await app.api().get('/api/workshops?from=2020-01-01').expect(200);

    expect(titles(response)).toEqual(['Next']);
  });

  it('paginates', async () => {
    for (const day of [1, 2, 3]) {
      await createWorkshop(app.strapi, { title: `Day ${day}`, start_time: inHours(day * 24) });
    }

    const response = await app
      .api()
      .get('/api/workshops?pagination[page]=2&pagination[pageSize]=2')
      .expect(200);

    expect(titles(response)).toEqual(['Day 3']);
    expect(response.body.meta.pagination).toEqual({
      page: 2,
      pageSize: 2,
      pageCount: 2,
      total: 3,
    });
  });

  it.each([
    ['an invalid date', 'from=soon'],
    ['a date that does not exist', 'from=2027-02-30'],
    ['a range that ends before it starts', 'from=2027-05-02&to=2027-05-01'],
    ['page 0', 'pagination[page]=0'],
    ['an oversized page', 'pagination[pageSize]=101'],
    ['a repeated parameter', 'instructor=a&instructor=b'],
    ['an unknown parameter', 'filters[status]=draft'],
  ])('answers 400 for %s', async (_case, query) => {
    const { body } = await app.api().get(`/api/workshops?${query}`).expect(400);

    expect(body.error).toMatchObject({ status: 400, name: 'ValidationError' });
  });
});

describe('GET /api/workshops/:id', () => {
  it('finds an open workshop by documentId or slug', async () => {
    const workshop = await createWorkshop(app.strapi, { slug: 'raku-firing' });

    const byId = await app.api().get(`/api/workshops/${workshop.documentId}`).expect(200);
    const bySlug = await app.api().get('/api/workshops/raku-firing').expect(200);

    expect(byId.body.data.slug).toBe('raku-firing');
    expect(bySlug.body.data.documentId).toBe(workshop.documentId);
  });

  it.each([
    ['draft', { status: 'draft' }],
    ['cancelled', { status: 'cancelled' }],
    ['started', { start_time: inHours(-1) }],
  ])('hides a %s workshop from the public', async (_case, overrides) => {
    const workshop = await createWorkshop(app.strapi, overrides);

    await app.api().get(`/api/workshops/${workshop.documentId}`).expect(404);
  });
});

describe('GET /api/instructors', () => {
  it('lists instructors without exposing their draft workshops', async () => {
    const instructor = await createInstructor(app.strapi, 'Zoe');
    await createWorkshop(app.strapi, { status: 'draft', instructors: [instructor.id] });

    const { body } = await app.api().get(`/api/instructors/${instructor.documentId}`).expect(200);

    expect(body.data).toEqual({
      documentId: instructor.documentId,
      name: 'Zoe',
      bio: 'Zoe teaches.',
      photo: null,
    });
    await app.api().get('/api/instructors?populate=workshops').expect(400);
    await app.api().get('/api/instructors/unknown').expect(404);
  });
});
