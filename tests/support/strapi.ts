import { createRequire } from 'node:module';

// Strapi's ESM build cannot be imported by Node directly, so load its CommonJS build.
const strapi = createRequire(import.meta.url)('@strapi/strapi') as typeof import('@strapi/strapi');

export const { compileStrapi, createStrapi } = strapi;
