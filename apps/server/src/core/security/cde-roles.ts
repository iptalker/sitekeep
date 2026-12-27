import { and, eq, inArray } from "drizzle-orm";
import { OBSERVER_ROLE_NAME } from "@sitekeep/shared";
import type { Db } from "../../db/index.js";
import { memberRoles, projectMembers, projectRoles, projects, users } from "../../db/schema.js";
import { HttpError } from "../platform/http.js";
import { msg } from "../../i18n/index.js";
import { ensureDefaultProjectRoles } from "./default-roles.js";

/**
 * Without Normoved CDE a member may only hold the built-in Observer role and may not be a
 * project administrator. The rule is enforced at every role/member assignment, while the OIDC
 * sign-in normalizes memberships of a user whose `cde` claim became false.
 */
function cdeRoleRequired(): HttpError {
  return new HttpError(403, "normoved_cde_required", msg("errors:normovedCdeRequired"), { reason: "role" });
}

/** The project's built-in Observer role; creates the missing default roles (Observer has no root grant). */
export async function ensureObserverRoleId(db: Db, projectId: string): Promise<string> {
  const [p] = await db.select({ rootFolderId: projects.rootFolderId }).from(projects).where(eq(projects.id, projectId));
  const ids = await ensureDefaultProjectRoles(db, projectId, p?.rootFolderId ?? null);
  return ids[OBSERVER_ROLE_NAME]!;
}

/** Makes the member an Observer in the project: drops all other roles and the project-admin flag. */
export async function setObserverMembership(db: Db, projectId: string, userId: string): Promise<void> {
  const [member] = await db
    .select({ userId: projectMembers.userId })
    .from(projectMembers)
    .where(and(eq(projectMembers.projectId, projectId), eq(projectMembers.userId, userId)));
  if (!member) return;
  const observerId = await ensureObserverRoleId(db, projectId);
  await db.delete(memberRoles).where(and(eq(memberRoles.projectId, projectId), eq(memberRoles.userId, userId)));
  await db.insert(memberRoles).values({ projectId, userId, roleId: observerId }).onConflictDoNothing();
  await db.update(projectMembers).set({ isProjectAdmin: false }).where(and(eq(projectMembers.projectId, projectId), eq(projectMembers.userId, userId)));
}

/** Called after a Normoved sign-in with cde=false: every project membership becomes Observer only. */
export async function normalizeCdeFalseRoles(db: Db, userId: string): Promise<void> {
  const memberships = await db
    .select({ projectId: projectMembers.projectId })
    .from(projectMembers)
    .where(eq(projectMembers.userId, userId));
  for (const m of memberships) await setObserverMembership(db, m.projectId, userId);
}

/**
 * Rejects any paid role or project-admin assignment for a user whose server-side `cde` is false.
 * Observer-only assignments remain allowed (the free tier).
 */
export async function assertRoleAssignmentAllowed(
  db: Db,
  projectId: string,
  userId: string,
  input: { roleIds?: readonly string[]; isProjectAdmin?: boolean },
): Promise<void> {
  const roleIds = [...new Set(input.roleIds ?? [])];
  if (!roleIds.length && !input.isProjectAdmin) return;
  const [target] = await db.select({ normovedCde: users.normovedCde }).from(users).where(eq(users.id, userId));
  if (!target || target.normovedCde) return;
  if (input.isProjectAdmin) throw cdeRoleRequired();
  if (roleIds.length) {
    const found = await db
      .select({ name: projectRoles.name })
      .from(projectRoles)
      .where(and(eq(projectRoles.projectId, projectId), inArray(projectRoles.id, roleIds)));
    if (found.some((r) => r.name !== OBSERVER_ROLE_NAME)) throw cdeRoleRequired();
  }
}
