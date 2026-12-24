export const STAFF_ROLE = 'staff';

/** The signed-in user as the Users & Permissions plugin puts it on `ctx.state.user`. */
export interface Viewer {
  id: number;
  role?: { type?: string } | null;
}

export const isStaff = (viewer: Viewer | null | undefined): boolean =>
  viewer?.role?.type === STAFF_ROLE;
