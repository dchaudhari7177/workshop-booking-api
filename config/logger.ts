import type { Core } from '@strapi/strapi';

/** `http` logs every request. Tests raise this to `error`. */
export default ({ env }: Core.Config.Shared.ConfigParams) => ({
  level: env('LOG_LEVEL', 'http'),
});
