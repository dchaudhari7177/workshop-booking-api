/**
 * Fills the database with demo data: `npm run seed`.
 * Safe to run again. Anything that already exists is left as it is.
 */
import { stat } from 'node:fs/promises';
import path from 'node:path';
import { compileStrapi, createStrapi, type Core } from '@strapi/strapi';
import { STAFF_ROLE } from '../src/utils/viewer';

const DEMO_PASSWORD = 'Password123!';
const DAY = 24 * 60 * 60 * 1000;

/** 10:00 UTC, this many days from today. */
const morning = (days: number) => {
  const date = new Date(Date.now() + days * DAY);
  date.setUTCHours(10, 0, 0, 0);
  return date;
};

const INSTRUCTORS = [
  { name: 'Asha Rao', bio: 'Potter for 15 years. Runs the studio kiln.', image: 'photo-asha.png' },
  { name: 'Tomas Novak', bio: 'Printmaker and illustrator.', image: 'photo-tomas.png' },
  { name: 'Noor Haddad', bio: 'Works with natural dyes and textiles.', image: 'photo-noor.png' },
];

const USERS = [
  { username: 'staff', role: STAFF_ROLE },
  { username: 'alice', role: 'authenticated' },
  { username: 'bob', role: 'authenticated' },
  { username: 'carol', role: 'authenticated' },
];

interface SeedWorkshop {
  slug: string;
  title: string;
  description: string;
  startsInDays: number;
  hours: number;
  capacity: number;
  price: number;
  instructors: string[];
  image?: string;
  /** Usernames, in the order they book. */
  bookedBy?: string[];
  /** Applied after the bookings are made. */
  finalStatus?: 'draft' | 'cancelled';
}

const WORKSHOPS: SeedWorkshop[] = [
  {
    slug: 'wheel-throwing-for-beginners',
    title: 'Wheel Throwing for Beginners',
    description: 'Centre, open and pull your first two bowls.',
    startsInDays: 7,
    hours: 3,
    capacity: 8,
    price: 65,
    instructors: ['Asha Rao'],
    image: 'cover-pottery.png',
    bookedBy: ['alice'],
  },
  {
    // Full, with a waitlist: cancel alice's or bob's booking to see carol promoted.
    slug: 'linocut-printing',
    title: 'Linocut Printing',
    description: 'Carve a block and print a small edition.',
    startsInDays: 10,
    hours: 4,
    capacity: 2,
    price: 49.5,
    instructors: ['Tomas Novak'],
    image: 'cover-linocut.png',
    bookedBy: ['alice', 'bob', 'carol'],
  },
  {
    // One seat and no bookings: let two users race for it.
    slug: 'private-glazing-session',
    title: 'Private Glazing Session',
    description: 'One seat at the glazing bench.',
    startsInDays: 14,
    hours: 2,
    capacity: 1,
    price: 120,
    instructors: ['Asha Rao'],
  },
  {
    slug: 'natural-dyes-and-block-printing',
    title: 'Natural Dyes and Block Printing',
    description: 'Dye a length of cotton with indigo and madder, then print it.',
    startsInDays: 30,
    hours: 6,
    capacity: 12,
    price: 90,
    instructors: ['Noor Haddad', 'Tomas Novak'],
    image: 'cover-dyeing.png',
  },
  {
    slug: 'bookbinding-weekend',
    title: 'Bookbinding Weekend',
    description: 'Still being planned.',
    startsInDays: 45,
    hours: 7,
    capacity: 10,
    price: 150,
    instructors: ['Tomas Novak'],
    finalStatus: 'draft',
  },
  {
    slug: 'raku-firing-day',
    title: 'Raku Firing Day',
    description: 'Cancelled: the kiln is being repaired.',
    startsInDays: 20,
    hours: 6,
    capacity: 6,
    price: 110,
    instructors: ['Asha Rao'],
    bookedBy: ['bob', 'carol'],
    finalStatus: 'cancelled',
  },
  {
    slug: 'indigo-taster',
    title: 'Indigo Taster',
    description: 'Took place last week.',
    startsInDays: -7,
    hours: 2,
    capacity: 5,
    price: 30,
    instructors: ['Noor Haddad'],
    bookedBy: ['alice', 'bob'],
  },
];

const seed = async (strapi: Core.Strapi) => {
  const instructors = strapi.db.query('api::instructor.instructor');
  const workshops = strapi.db.query('api::workshop.workshop');
  const users = strapi.db.query('plugin::users-permissions.user');
  const roles = strapi.db.query('plugin::users-permissions.role');
  const created = { instructors: 0, users: 0, workshops: 0 };

  const uploadImage = async (name: string): Promise<number> => {
    const filepath = path.resolve(__dirname, 'seed-assets', name);
    const { size } = await stat(filepath);
    const [file] = await strapi
      .plugin('upload')
      .service('upload')
      .upload({
        data: {},
        files: { filepath, originalFilename: name, mimetype: 'image/png', size },
      });
    return file.id;
  };

  for (const { name, bio, image } of INSTRUCTORS) {
    if (!(await instructors.findOne({ where: { name } }))) {
      await instructors.create({ data: { name, bio, photo: await uploadImage(image) } });
      created.instructors += 1;
    }
  }

  for (const { username, role: type } of USERS) {
    const email = `${username}@example.com`;

    if (!(await users.findOne({ where: { email } }))) {
      const role = await roles.findOne({ where: { type } });
      await strapi.plugin('users-permissions').service('user').add({
        username,
        email,
        password: DEMO_PASSWORD,
        provider: 'local',
        confirmed: true,
        role: role.id,
      });
      created.users += 1;
    }
  }

  for (const workshop of WORKSHOPS) {
    if (await workshops.findOne({ where: { slug: workshop.slug } })) {
      continue;
    }

    const { startsInDays, hours, image, bookedBy = [], finalStatus, ...fields } = workshop;
    const start = morning(startsInDays);
    // Past workshops start out in the future, so they can be booked by the normal rules.
    const bookableStart = startsInDays > 0 ? start : morning(1);
    const teachers = await instructors.findMany({ where: { name: { $in: fields.instructors } } });

    const { id, documentId } = await workshops.create({
      data: {
        ...fields,
        status: 'open',
        start_time: bookableStart,
        end_time: new Date(bookableStart.getTime() + hours * 60 * 60 * 1000),
        instructors: teachers.map((teacher) => teacher.id),
        cover_image: image ? await uploadImage(image) : null,
      },
    });

    for (const username of bookedBy) {
      const user = await users.findOne({ where: { username }, populate: ['role'] });
      await strapi.service('api::booking.booking').book(documentId, user);
    }

    if (finalStatus) {
      await strapi
        .documents('api::workshop.workshop')
        .update({ documentId, data: { status: finalStatus } });
    }
    if (startsInDays <= 0) {
      await workshops.update({
        where: { id },
        data: {
          start_time: start,
          end_time: new Date(start.getTime() + hours * 60 * 60 * 1000),
        },
      });
    }

    created.workshops += 1;
  }

  return created;
};

const main = async () => {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('The seed creates accounts with a known password. Refusing in production.');
  }

  process.env.LOG_LEVEL = 'warn';
  const strapi = await createStrapi(await compileStrapi()).load();

  try {
    const created = await seed(strapi);

    console.log(
      `\nSeed done. Created ${created.instructors} instructors, ${created.users} users and ` +
        `${created.workshops} workshops.\n\nSign in with (password ${DEMO_PASSWORD}):`
    );
    USERS.forEach(({ username, role }) =>
      console.log(`  ${username}@example.com  ${role === STAFF_ROLE ? 'staff' : 'customer'}`)
    );
  } finally {
    await strapi.destroy();
  }
};

main().then(
  () => process.exit(0),
  (error) => {
    console.error(error);
    process.exit(1);
  }
);
