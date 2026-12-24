import type { Core } from '@strapi/strapi';
import { errors, z } from '@strapi/utils';
import type { Context } from 'koa';
import { serializeInstructor } from '../../../utils/serializers';
import { pagination, paginationMeta, toOffset, validate } from '../../../utils/validation';

const INSTRUCTOR = 'api::instructor.instructor';
const listQuery = z.strictObject({ pagination });

/** Read-only. It exists so clients can discover the ids used by `?instructor=`. */
export default ({ strapi }: { strapi: Core.Strapi }) => ({
  async find(ctx: Context) {
    const query = validate(listQuery, ctx.query);
    const [rows, total] = await Promise.all([
      strapi.db.query(INSTRUCTOR).findMany({
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
        populate: { photo: true },
        ...toOffset(query.pagination),
      }),
      strapi.db.query(INSTRUCTOR).count(),
    ]);

    ctx.body = {
      data: rows.map(serializeInstructor),
      meta: paginationMeta(query.pagination, total),
    };
  },

  async findOne(ctx: Context) {
    const instructor = await strapi.db.query(INSTRUCTOR).findOne({
      where: { documentId: ctx.params.id },
      populate: { photo: true },
    });

    if (!instructor) {
      throw new errors.NotFoundError('Instructor not found');
    }

    ctx.body = { data: serializeInstructor(instructor), meta: {} };
  },
});
