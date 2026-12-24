import { compileStrapi } from './strapi';

/** Compiles the project to dist/ once, before any test file starts. */
export default async () => {
  await compileStrapi();
};
