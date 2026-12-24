import type { Core } from '@strapi/strapi';

const config = ({ env }: Core.Config.Shared.ConfigParams): Core.Config.Plugin => ({
  'users-permissions': {
    config: {
      jwtManagement: 'refresh',
      sessions: {
        // Strapi's default is short. Two hours is easier when calling the API by hand.
        accessTokenLifespan: env.int('ACCESS_TOKEN_TTL_SECONDS', 2 * 60 * 60),
        // There is no browser client, so the refresh token is returned in the body and not in
        // a cookie. Secure cookies would also break sign-in over plain HTTP.
        httpOnly: false,
      },
    },
  },
  upload: {
    config: {
      // Only cover images and instructor photos are uploaded.
      sizeLimit: 5 * 1024 * 1024,
      security: {
        allowedTypes: ['image/*'],
        deniedTypes: ['image/svg+xml'],
      },
    },
  },
});

export default config;
