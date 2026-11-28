export const gymRoles = ["gym_admin", "trainer", "member"] as const;
export type GymRole = (typeof gymRoles)[number];

export const gymPortals = {
  gym_admin: {
    segment: "admin",
    title: "Gym Admin",
    emptyTitle: "Gym management",
    description: "Member management, attendance, and studio operations will appear here when available.",
  },
  trainer: {
    segment: "trainer",
    title: "Trainer",
    emptyTitle: "Training workspace",
    description: "Your assigned members, workouts, and schedule will appear here when available.",
  },
  member: {
    segment: "member",
    title: "Member",
    emptyTitle: "Member workspace",
    description: "Your membership, workouts, and progress will appear here when available.",
  },
} as const satisfies Record<GymRole, { segment: string; title: string; emptyTitle: string; description: string }>;

export function isGymRole(role: unknown): role is GymRole {
  return gymRoles.some((candidate) => candidate === role);
}

export function roleForPortal(segment: string) {
  return gymRoles.find((role) => gymPortals[role].segment === segment);
}

export function gymPortalHref(gymId: string, role: GymRole) {
  return "/gyms/" + gymId + "/" + gymPortals[role].segment;
}
