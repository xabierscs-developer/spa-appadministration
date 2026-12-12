import type { Environment, Role, User } from "../generated/app-hub";

const rank: Record<Role, number> = { viewer: 0, operator: 1, deployer: 2, admin: 3 };

export const roleAtLeast = (role: Role | undefined, required: Role) => role != null && rank[role] >= rank[required];

export const effectiveRole = (user: User | undefined, environment?: Environment): Role | undefined => {
  if (!user) return undefined;
  if (!environment) return user.role;
  const scoped = user.permissions?.[environment];
  return scoped && rank[scoped] < rank[user.role] ? scoped : user.role;
};

export type Gate = { allowed: boolean; required: Role; actual?: Role };

export function gate(user: User | undefined, required: Role, environment?: Environment): Gate {
  const actual = effectiveRole(user, environment);
  return { allowed: roleAtLeast(actual, required), required, actual };
}

export type DeploymentAction = "start" | "stop" | "restart" | "shutdown" | "pause" | "unpause";

export const requiredRoleForAction = (action: DeploymentAction, environment: Environment): Role =>
  (action === "pause" || action === "unpause") && environment === "pro" ? "admin" : "operator";
