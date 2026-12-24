import type { Core } from '@strapi/strapi';
import type { Context } from 'koa';
import { serializeWorkshop } from '../../../utils/serializers';
import { workshopService } from '../../../utils/services';
import { paginationMeta, validate } from '../../../utils/validation';
import { createBody, listQuery, statsQuery, updateBody } from '../validation/workshop';

export default ({ strapi }: { strapi: Core.Strapi }) => ({
  async find(ctx: Context) {
    const query = validate(listQuery, ctx.query);
    const { results, total } = await workshopService(strapi).findUpcoming(query);

    ctx.body = {
      data: results.map(serializeWorkshop),
      meta: paginationMeta(query.pagination, total),
    };
  },

  async findOne(ctx: Context) {
    const workshop = await workshopService(strapi).findOne(ctx.params.id, ctx.state.user);

    ctx.body = { data: serializeWorkshop(workshop), meta: {} };
  },

  async create(ctx: Context) {
    const { data } = validate(createBody, ctx.request.body);
    const workshop = await workshopService(strapi).create(data, ctx.state.user);

    ctx.status = 201;
    ctx.body = { data: serializeWorkshop(workshop), meta: {} };
  },

  async update(ctx: Context) {
    const { data } = validate(updateBody, ctx.request.body);
    const workshop = await workshopService(strapi).update(ctx.params.id, data, ctx.state.user);

    ctx.body = { data: serializeWorkshop(workshop), meta: {} };
  },

  async cancel(ctx: Context) {
    const workshop = await workshopService(strapi).cancel(ctx.params.id, ctx.state.user);

    ctx.body = { data: serializeWorkshop(workshop), meta: {} };
  },

  async stats(ctx: Context) {
    const query = validate(statsQuery, ctx.query);
    const { results, total } = await workshopService(strapi).findStats(query);

    ctx.body = { data: results, meta: paginationMeta(query.pagination, total) };
  },
});
