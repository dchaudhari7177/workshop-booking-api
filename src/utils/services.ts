import type { Core } from '@strapi/strapi';
import type { BookingService } from '../api/booking/services/booking';
import type { WorkshopService } from '../api/workshop/services/workshop';

/** Typed access to our own services: `strapi.service()` alone returns an untyped object. */
export const workshopService = (strapi: Core.Strapi) =>
  strapi.service('api::workshop.workshop') as unknown as WorkshopService;

export const bookingService = (strapi: Core.Strapi) =>
  strapi.service('api::booking.booking') as unknown as BookingService;
