import { errors } from '@strapi/utils';
import { isStaff, type Viewer } from '../utils/viewer';

/**
 * Staff-only gate for routes.
 *
 * Role permissions already keep other users out, but those are checkboxes that anyone
 * with admin panel access can tick. This policy keeps the rule true in code.
 */
export default (policyContext: { state: { user?: Viewer } }) => {
  if (!isStaff(policyContext.state.user)) {
    throw new errors.PolicyError('Only staff can do this', { policy: 'is-staff' });
  }

  return true;
};
