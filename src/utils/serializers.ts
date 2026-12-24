/**
 * The public shape of every response, listed field by field. Anything added to a content
 * type later stays private until it is added here too.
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
  status: workshop.status,
  cover_image: media(workshop.cover_image),
  instructors: (workshop.instructors ?? []).map(serializeInstructor),
  createdAt: workshop.createdAt,
  updatedAt: workshop.updatedAt,
});
