import type { FastifyRequest } from "fastify";
import type { AuthUser } from "./access.js";
import { READ_ONLY_POSTS } from "./token-scope.js";
import { HttpError } from "../platform/http.js";
import { msg } from "../../i18n/index.js";

/**
 * POST endpoints that only read/preview/download project data. They stay available without the
 * Normoved CDE entitlement; a read-only API token may not necessarily call all of them, so this
 * list is separate from READ_ONLY_POSTS.
 */
export const CDE_READ_ONLY_POSTS: ReadonlySet<string> = new Set([
  "/api/v1/projects/setup/people-file",
  "/api/v1/projects/:pid/auto-review-rules/test",
  "/api/v1/projects/:pid/auto-review-rules/folders-by-path",
  "/api/v1/projects/:pid/documents/export",
  "/api/v1/projects/:pid/download-zip",
  "/api/v1/projects/:pid/exports",
  "/api/v1/projects/:pid/today/summary",
  "/api/v1/projects/:pid/sheets/:sid/template-preview",
  "/api/v1/projects/:pid/doc-compare/:cid/summary",
  "/api/v1/projects/:pid/versions/:vid/preview/:kind",
  "/api/v1/projects/:pid/versions/:vid/docintel/extract",
  "/api/v1/projects/:pid/versions/:vid/sheets/extract",
  "/api/v1/projects/:pid/versions/:vid/measures",
  "/api/v1/projects/:pid/folders/:fid/upload-preview",
  "/api/v1/projects/:pid/works/:wid/letter/translate",
  "/api/v1/opencde/sessions/:key/select",
  "/api/v1/opencde/sessions/:key/cancel",
]);

/**
 * Non-project areas that do not need a Normoved CDE subscription: sign-in/account security,
 * personal settings and data exports, notifications, invitation acceptance, OAuth consent,
 * feedback/usage, and system administration. Project creation is gated separately in the route
 * handlers (POST /projects and the project wizard), while the two project lifecycle actions in
 * Administration remain paid project actions.
 */
const CDE_EXEMPT_PREFIXES = [
  "/api/v1/auth/",
  "/api/v1/me/",
  "/api/v1/notifications/",
  "/api/v1/invitations/",
  "/api/v1/oauth/",
  "/api/v1/feedback",
  "/api/v1/usage",
  "/api/v1/dev/",
  "/api/v1/companies",
  "/api/v1/users",
];

const PAID_ADMIN_PROJECT_ACTIONS = /^\/api\/v1\/admin\/projects\/:id\/(?:archive|unarchive)$/;

/** True when the user has an active Normoved CDE entitlement in the server's own user row. */
export function hasCde(user: Pick<AuthUser, "normovedCde"> | null | undefined): boolean {
  return user?.normovedCde === true;
}

/** The one server-side gate for paid project actions. Never derive this from request input. */
export function assertCde(user: Pick<AuthUser, "normovedCde"> | null | undefined): void {
  if (!hasCde(user)) {
    throw new HttpError(403, "normoved_cde_required", msg("errors:normovedCdeRequired"));
  }
}

function isExemptRoute(route: string): boolean {
  if (CDE_EXEMPT_PREFIXES.some((prefix) => route.startsWith(prefix))) return true;
  if (route.startsWith("/api/v1/admin/")) return !PAID_ADMIN_PROJECT_ACTIONS.test(route);
  return false;
}

/**
 * Central pre-handler gate for project writes. Reads (including the read-only POST allowlist),
 * public routes, own-account/system-admin areas and DAV read methods are allowed; every other
 * non-public API write needs normoved_cde=true from the users row, including system admins and
 * break-glass accounts. Path/method checks make direct API calls follow the same rule as the UI.
 */
export async function enforceCde(req: FastifyRequest): Promise<void> {
  const user = req.user;
  if (!user) return;
  const config = req.routeOptions.config as { public?: boolean } | undefined;
  if (config?.public) return;

  const method = req.method.toUpperCase();
  if (method === "GET" || method === "HEAD" || method === "OPTIONS" || method === "PROPFIND") return;

  const route = req.routeOptions.url ?? req.url.split("?")[0]!;
  if (method === "POST" && (READ_ONLY_POSTS.has(route) || CDE_READ_ONLY_POSTS.has(route))) return;
  if (isExemptRoute(route)) return;
  assertCde(user);
}
