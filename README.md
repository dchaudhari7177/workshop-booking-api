# Workshop Booking API

A backend for a small studio that runs paid workshops. People browse workshops, book a seat or join the waitlist, and cancel. Staff manage workshops and see all bookings and revenue.

Built with Strapi 5 and TypeScript. It runs on Postgres, or on SQLite with no setup.

- [Setup](#setup)
- [Tests](#tests)
- [API](#api)
- [How overbooking is prevented](#how-overbooking-is-prevented)
- [Design decisions](#design-decisions)
- [What I would do next](#what-i-would-do-next)

## Setup

You need Node.js 22 or newer (up to 26).

```bash
npm install
cp .env.example .env
npm run seed
npm run dev
```

The API is now at `http://localhost:1337/api`. The first start also builds the admin panel, which can take a minute.

`npm run seed` adds instructors, workshops in every state, and four accounts. It is safe to run again. The password for each account is `Password123!`.

| Account | Role |
| --- | --- |
| `staff@example.com` | staff |
| `alice@example.com`, `bob@example.com`, `carol@example.com` | customer |

The staff role and all API permissions are created when the app starts, so there is nothing to click in the admin panel. If you want to look at the data there, open `http://localhost:1337/admin` and create an admin account.

### Using Postgres

```bash
docker compose up -d --wait
```

In `.env`, set `DATABASE_CLIENT=postgres` and uncomment the `DATABASE_*` lines below it. Then run `npm run seed` and `npm run dev` as above.

## Tests

```bash
npm test
```

This needs no setup: every test file starts the real app on its own temporary SQLite database and calls it over HTTP. To run the same tests on Postgres, start the database as above and run:

```bash
npm run test:postgres
```

CI runs both on every push.

| File | Covers |
| --- | --- |
| `tests/booking.test.ts` | Full workshop to waitlist, double booking, promotion on cancel, privacy between users |
| `tests/concurrency.test.ts` | The last seat, 20 people for 5 seats, repeated clicks, simultaneous cancellations |
| `tests/staff.test.ts` | Staff-only access, creating and editing, cancelling a workshop, stats |
| `tests/browsing.test.ts` | Public list, filters, pagination, hidden workshops |

## API

| Method and path | Who | What it does |
| --- | --- | --- |
| `POST /api/auth/local` | anyone | Sign in |
| `POST /api/auth/local/register` | anyone | Sign up as a customer |
| `POST /api/auth/refresh` | anyone | Swap a refresh token for a new access token |
| `GET /api/workshops` | anyone | Open, future workshops, soonest first |
| `GET /api/workshops/:id` | anyone | One workshop, by `documentId` or slug |
| `GET /api/instructors`, `GET /api/instructors/:id` | anyone | Instructors |
| `POST /api/workshops/:id/book` | signed in | Book a seat or a waitlist place |
| `GET /api/bookings`, `GET /api/bookings/:id` | signed in | My bookings. Staff see everyone's |
| `POST /api/bookings/:id/cancel` | signed in | Cancel my booking. Staff can cancel any |
| `POST /api/workshops` | staff | Create a workshop |
| `PUT /api/workshops/:id` | staff | Change the fields you send |
| `POST /api/workshops/:id/cancel` | staff | Cancel a workshop and all its bookings |
| `GET /api/workshops/stats` | staff | Confirmed count, waitlist count and revenue for each workshop |
| `POST /api/upload` | staff | Upload a cover image |

`:id` is Strapi's `documentId`, which every response includes. Lists take `pagination[page]` and `pagination[pageSize]` (25 by default, 100 at most).

### Browse

```bash
curl "http://localhost:1337/api/workshops"
curl "http://localhost:1337/api/workshops?from=2027-01-01&to=2027-01-31"
curl "http://localhost:1337/api/workshops?instructor=<instructor documentId>"
curl -g "http://localhost:1337/api/workshops?pagination[page]=1&pagination[pageSize]=10"
```

`from` and `to` apply to the start time and are inclusive. They take a date, which covers the whole UTC day, or a date-time with a timezone such as `2027-01-31T18:00:00Z`.

```json
{
  "data": [
    {
      "documentId": "qwu9y0je5dpe8if210fbbgtm",
      "title": "Linocut Printing",
      "slug": "linocut-printing",
      "description": "Carve a block and print a small edition.",
      "start_time": "2027-01-03T10:00:00.000Z",
      "end_time": "2027-01-03T14:00:00.000Z",
      "capacity": 2,
      "seats_left": 0,
      "price": 49.5,
      "status": "open",
      "cover_image": { "url": "/uploads/cover_linocut_d5df1e145c.png", "alternative_text": null, "width": 800, "height": 450 },
      "instructors": [{ "documentId": "…", "name": "Tomas Novak", "bio": "…", "photo": { "…": "…" } }],
      "createdAt": "…",
      "updatedAt": "…"
    }
  ],
  "meta": { "pagination": { "page": 1, "pageSize": 25, "pageCount": 1, "total": 4 } }
}
```

### Sign in

```bash
curl -X POST http://localhost:1337/api/auth/local \
  -H "Content-Type: application/json" \
  -d '{"identifier":"alice@example.com","password":"Password123!"}'
```

Send the `jwt` from the response as `Authorization: Bearer <jwt>`. It lasts two hours. To get a new one, send the `refreshToken` as `{"refreshToken":"…"}` to `POST /api/auth/refresh`. Strapi allows about ten sign-in attempts a minute.

### Book and cancel

```bash
curl -X POST http://localhost:1337/api/workshops/<workshop documentId>/book \
  -H "Authorization: Bearer $TOKEN"
```

The answer is `201` with `status` set to `confirmed` or `waitlisted`:

```json
{
  "data": {
    "documentId": "x3trutl94lfg3xqoh5zk3jih",
    "reference": "WB-R84PERSP",
    "status": "confirmed",
    "confirmed_at": "2026-12-24T12:03:50.962Z",
    "cancelled_at": null,
    "createdAt": "2026-12-24T12:03:50.962Z",
    "workshop": { "documentId": "h13ogxftlxp8jmxhxt2tknss", "title": "Private Glazing Session", "…": "…" }
  },
  "meta": {}
}
```

```bash
curl -H "Authorization: Bearer $TOKEN" "http://localhost:1337/api/bookings?status=waitlisted"
curl -X POST http://localhost:1337/api/bookings/<booking documentId>/cancel \
  -H "Authorization: Bearer $TOKEN"
```

`GET /api/bookings` can be filtered with `status` and `workshop` (a workshop's `documentId`).

To watch a promotion, use the seeded "Linocut Printing" workshop. It has two seats, taken by alice and bob, and carol is waiting. Cancel alice's booking, then list carol's.

### Staff

```bash
curl -X POST http://localhost:1337/api/workshops \
  -H "Authorization: Bearer $STAFF_TOKEN" -H "Content-Type: application/json" \
  -d '{"data":{"title":"Slab Building","start_time":"2027-06-01T10:00:00Z","end_time":"2027-06-01T13:00:00Z","capacity":8,"price":55,"status":"open","instructors":["<instructor documentId>"]}}'

curl -X PUT http://localhost:1337/api/workshops/<workshop documentId> \
  -H "Authorization: Bearer $STAFF_TOKEN" -H "Content-Type: application/json" \
  -d '{"data":{"capacity":10}}'

curl -X POST http://localhost:1337/api/workshops/<workshop documentId>/cancel \
  -H "Authorization: Bearer $STAFF_TOKEN"

curl -H "Authorization: Bearer $STAFF_TOKEN" http://localhost:1337/api/workshops/stats
```

`slug`, `description` and `cover_image` are optional, and `status` is `draft` unless you say otherwise. For a cover image, send the file to `POST /api/upload` as `files`, then use the `id` it returns as `cover_image`.

Each row of the stats looks like this. `?status=open` narrows the list.

```json
{
  "documentId": "qwu9y0je5dpe8if210fbbgtm",
  "title": "Linocut Printing",
  "slug": "linocut-printing",
  "status": "open",
  "start_time": "2027-01-03T10:00:00.000Z",
  "capacity": 2,
  "price": 49.5,
  "confirmed_count": 2,
  "waitlist_count": 1,
  "revenue": 99
}
```

### Errors

Errors use Strapi's format. A `409` also has a stable `details.code`, so clients never need to read the message.

```json
{
  "data": null,
  "error": {
    "status": 409,
    "name": "ConflictError",
    "message": "You already have a booking for this workshop",
    "details": { "code": "ALREADY_BOOKED", "booking": "x3trutl94lfg3xqoh5zk3jih", "status": "confirmed" }
  }
}
```

| Status | When |
| --- | --- |
| `400` | Invalid input or an unknown parameter. `details.errors` lists each problem |
| `401` | The token is invalid or has expired |
| `403` | Not signed in, or not staff |
| `404` | It does not exist, or it is not yours to see |
| `409` | `ALREADY_BOOKED`, `WORKSHOP_CANCELLED`, `WORKSHOP_STARTED`, `BOOKING_ALREADY_CANCELLED`, `CAPACITY_BELOW_CONFIRMED`, `WORKSHOP_HAS_BOOKINGS`, `SLUG_TAKEN` |

## How overbooking is prevented

The risk is two requests that both count "one seat left" and both confirm.

Every booking runs in a database transaction whose first step locks the workshop's row (`SELECT … FOR UPDATE`). A second request for the same workshop waits there until the first one commits, and only then counts the seats, so it sees the seat is gone and joins the waitlist. Bookings for different workshops do not wait for each other.

Everything else that affects seats takes the same lock: cancelling a booking, changing the capacity and cancelling the workshop. So two cancellations cannot promote the same person, and nobody can book a workshop while it is being cancelled.

As a second line of defence, the database itself refuses a double booking. Each active booking has an `active_key` of `workshop:user` with a unique index. Cancelling clears it, so the user can book again later.

SQLite has no row locks. Strapi gives it a single connection, so whole transactions already run one after another.

I checked that the tests really detect this. With the `FOR UPDATE` line removed, on Postgres, "20 people want 5 seats" confirmed 12 people, and five of the concurrency tests failed.

**Other options I considered:**

- **A `seats_left` counter with an atomic `UPDATE`** is faster under heavy load, but the brief asks for a computed value, and a stored counter can drift from the bookings.
- **Serializable transactions** also work, but they need retry logic for conflicts that a short wait avoids.

The code is in [`booking.ts`](src/api/booking/services/booking.ts) (`book`, `cancel`, `fillFreeSeats`) and [`workshop.ts`](src/api/workshop/services/workshop.ts) (`lock`, `guardUpdate`).

## Design decisions

**Where things live.** Controllers read the request and shape the response. Services hold the rules. Input is validated with Zod in each API's `validation` folder. Responses are built field by field in [`serializers.ts`](src/utils/serializers.ts), so a new private field cannot leak by accident.

**Strapi's draft and publish is off.** It stores two rows for each document, a draft and a published one. A booking would then have to choose which row to point at, and there would be two rows to lock. The brief's own `status` field does the job with one row.

**`status` is stored as `state`.** The API says `status`, as the brief does. In the database it is `state`, because Strapi's admin panel takes any field called `status` for its own draft/published flag and then refuses to save the entry.

**Staff only, twice.** Role permissions decide who can call an endpoint. The [`is-staff` policy](src/policies/is-staff.ts) checks again in code, so ticking the wrong box in the admin panel does not open the staff endpoints to customers.

**The admin panel follows the same rules.** Workshop edits made there go through the same checks as the API, so cancelling a workshop in the panel also cancels its bookings. Bookings are read-only there.

**Someone else's booking is a `404`.** A `403` would confirm that it exists.

Where the brief left room, I chose:

| Situation | Behaviour |
| --- | --- |
| Booking again after cancelling | Allowed, as a new booking at the back of the queue. The old one stays as history |
| Cancelling after the workshop has started | `409`. The seat can no longer be used by anyone else |
| Raising the capacity | Promotes from the waitlist, oldest first |
| Lowering the capacity below the confirmed bookings | `409`, so staff decide who loses a seat |
| Booked workshop back to draft, or reopening a cancelled one | `409` |
| Drafts, cancelled and past workshops | `404` for the public, visible to staff |
| Revenue | Confirmed bookings × the current price. `0` for a cancelled workshop |
| Filters | A small, fixed set. Anything else is a `400`, so a typo never returns unfiltered results |

Emails are log lines (`[email stub] …`), written only after the transaction has committed. See [`notification.ts`](src/api/booking/services/notification.ts).

## What I would do next

- **Save the price on each booking.** Revenue uses the current price, as the brief defines it, so changing a price also changes past revenue. With real payments I would store what each person agreed to pay.
- **Send emails from an outbox table**, written in the same transaction as the booking and retried by a worker, so a crash cannot lose a message.
- **Give promoted people a deadline to accept**, instead of confirming them automatically.
- **Show the waitlist position** in the booking response.
- **Accept an idempotency key** on booking, so a retry after a lost response returns the original booking instead of a `409`.
- **Limit booking requests per user**, and add monitoring for time spent waiting on locks.
