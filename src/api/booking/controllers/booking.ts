import type { Core } from '@strapi/strapi';
import type { Context } from 'koa';
import { serializeBooking } from '../../../utils/serializers';
import { bookingService } from '../../../utils/services';
import { paginationMeta, validate } from '../../../utils/validation';
import { isStaff } from '../../../utils/viewer';
import { listQuery } from '../validation/booking';

/** Thin on purpose: read the request, call the service, shape the response. */
export default ({ strapi }: { strapi: Core.Strapi }) => ({
  /** POST /workshops/:id/book. The user comes from the token and never from the body. */
  async create(ctx: Context) {
    const { user } = ctx.state;
    const booking = await bookingService(strapi).book(ctx.params.id, user);

    ctx.status = 201;
    ctx.body = { data: serializeBooking(booking, { includeUser: isStaff(user) }), meta: {} };
  },

  async cancel(ctx: Context) {
    const { user } = ctx.state;
    const booking = await bookingService(strapi).cancel(ctx.params.id, user);

    ctx.body = { data: serializeBooking(booking, { includeUser: isStaff(user) }), meta: {} };
  },

  async find(ctx: Context) {
    const { user } = ctx.state;
    const query = validate(listQuery, ctx.query);
    const { results, total } = await bookingService(strapi).findMany(user, query);

    ctx.body = {
      data: results.map((booking) => serializeBooking(booking, { includeUser: isStaff(user) })),
      meta: paginationMeta(query.pagination, total),
    };
  },

  async findOne(ctx: Context) {
    const { user } = ctx.state;
    const booking = await bookingService(strapi).findOne(ctx.params.id, user);

    ctx.body = { data: serializeBooking(booking, { includeUser: isStaff(user) }), meta: {} };
  },
});
