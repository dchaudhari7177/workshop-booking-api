/**
 * The public shape of every response, listed field by field. Anything added to a content
 * type later stays private until it is added here too.
 *
 * `status` is stored as `state`: Strapi's admin panel takes any field called `status` for
 * its own draft/published flag, and then refuses to save the entry.
 */
type Row = Record<string, any>;

const media = (file: Row | null | undefined) =>
  file
    ? {
        url: file.url,
        alternative_text: file.alternativeText ?? null,
        width: file.width ?? null,
        height: file.height ?? null,
      }
    : null;

export const serializeInstructor = (instructor: Row) => ({
  documentId: instructor.documentId,
  name: instructor.name,
  bio: instructor.bio ?? null,
  photo: media(instructor.photo),
});

export const serializeWorkshop = (workshop: Row) => ({
  documentId: workshop.documentId,
  title: workshop.title,
  slug: workshop.slug,
  description: workshop.description ?? null,
  start_time: workshop.start_time,
  end_time: workshop.end_time,
  capacity: workshop.capacity,
  seats_left: workshop.seats_left,
  price: workshop.price,
  status: workshop.state,
  cover_image: media(workshop.cover_image),
  instructors: (workshop.instructors ?? []).map(serializeInstructor),
  createdAt: workshop.createdAt,
  updatedAt: workshop.updatedAt,
});

/** `user` is only included for staff: customers already know whose booking it is. */
export const serializeBooking = (booking: Row, { includeUser }: { includeUser: boolean }) => ({
  documentId: booking.documentId,
  reference: booking.reference,
  status: booking.state,
  confirmed_at: booking.confirmed_at ?? null,
  cancelled_at: booking.cancelled_at ?? null,
  createdAt: booking.createdAt,
  workshop: booking.workshop && {
    documentId: booking.workshop.documentId,
    title: booking.workshop.title,
    slug: booking.workshop.slug,
    start_time: booking.workshop.start_time,
    end_time: booking.workshop.end_time,
    price: booking.workshop.price,
    status: booking.workshop.state,
  },
  ...(includeUser && {
    user: booking.user && {
      id: booking.user.id,
      username: booking.user.username,
      email: booking.user.email,
    },
  }),
});
