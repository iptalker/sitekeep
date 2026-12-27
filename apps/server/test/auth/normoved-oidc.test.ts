/** Normoved OIDC block 1 (TZ v1.2): identity, claims, bootstrap, returnTo and invitations. */
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { randomBytes } from "node:crypto";
import { and, desc, eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FastifyInstance } from "fastify";
import { buildApp } from "../../src/app/build-app.js";
import { hashPassword } from "../../src/core/security/auth.js";
import { encryptSecret } from "../../src/core/platform/secrets.js";
import { openDb, type DbHandle } from "../../src/db/index.js";
import { auditLog, invitations, memberRoles, projectMembers, projectRoles, users, userTwoFactor } from "../../src/db/schema.js";
import { JobQueue } from "../../src/jobs/queue.js";
import { LocalStorage } from "../../src/core/platform/storage.js";
import { forgetOidcCache } from "../../src/auth/oidc.js";
import { newTotpSecret, totpCode, totpStep } from "../../src/auth/totp.js";
import { MockOidcProvider } from "../helpers/mock-oidc.js";

const PW = "Sifre-1234567";
const ISSUER = "https://app.normoved.ru/oauth/normoved";
const BASE = "http://localhost:5173";
const secretKey = randomBytes(32);
const oldSub = process.env.SITEKEEP_ADMIN_SUB;
const oldEmail = process.env.SITEKEEP_ADMIN_EMAIL;

let app: FastifyInstance;
let handle: DbHandle;
let dataDir: string;
let idp: MockOidcProvider;
let admin: string;

const cookieOf = (res: { cookies: { name: string; value: string }[] }, name: string) => res.cookies.find((c) => c.name === name)?.value;

async function call(method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE", url: string, opts: { cookie?: string; payload?: unknown } = {}) {
  const res = await app.inject({ method, url: `/api/v1${url}`, payload: opts.payload as never, headers: { ...(opts.cookie ? { cookie: opts.cookie } : {}), host: "localhost:5173" } });
  let body: any = null;
  try {
    body = res.json();
  } catch {
    body = null;
  }
  return { status: res.statusCode, body, raw: res.body, res };
}

function provider(over: Record<string, unknown> = {}) {
  return {
    id: "normoved",
    name: "Нормовед",
    issuer: ISSUER,
    clientId: idp.clientId,
    clientSecret: idp.clientSecret,
    buttonLabel: "Войти через Нормовед",
    buttonColor: "#123abd",
    createAccounts: true,
    ...over,
  };
}

async function addProvider(over: Record<string, unknown> = {}, id = "normoved") {
  const res = await call("POST", "/admin/oidc-providers", { cookie: admin, payload: provider({ id, ...over }) });
  expect(res.status, res.raw).toBe(200);
  return res.body;
}

async function startFlow(opts: { id?: string; returnTo?: string; notice?: number; cookie?: string } = {}) {
  const q = new URLSearchParams();
  if (opts.returnTo) q.set("returnTo", opts.returnTo);
  if (opts.notice) q.set("notice", String(opts.notice));
  const start = await app.inject({
    method: "GET",
    url: `/api/v1/auth/oidc/${opts.id ?? "normoved"}/start${q.toString() ? `?${q}` : ""}`,
    headers: { host: "localhost:5173", ...(opts.cookie ? { cookie: opts.cookie } : {}) },
  });
  expect(start.statusCode, start.body).toBe(302);
  const back = new URL(idp.authorize(start.headers.location!));
  const cookies = start.cookies.filter((c) => c.value).map((c) => `${c.name}=${c.value}`).join("; ");
  return { start, back, cookies, flow: cookieOf(start, "cde_oidc") };
}

async function finishFlow(flow: Awaited<ReturnType<typeof startFlow>>, cookie = flow.cookies) {
  return app.inject({
    method: "GET",
    url: `${flow.back.pathname}${flow.back.search}`,
    headers: { host: "localhost:5173", ...(cookie ? { cookie } : {}) },
  });
}

async function signIn(opts: { id?: string; returnTo?: string } = {}) {
  const flow = await startFlow(opts);
  const res = await finishFlow(flow);
  return {
    res,
    location: res.headers.location as string,
    session: cookieOf(res, "cde_session"),
    challenge: cookieOf(res, "cde_2fa"),
    flow,
    cookie: cookieOf(res, "cde_oidc_return"),
  };
}

const bySubject = async (sub: string) => {
  const [u] = await handle.db.select().from(users).where(and(eq(users.externalProvider, "normoved"), eq(users.externalSubject, sub)));
  return u;
};

const byEmail = async (email: string) => {
  const [u] = await handle.db.select().from(users).where(eq(users.email, email));
  return u;
};

async function lastAudit(action: string) {
  const [row] = await handle.db.select().from(auditLog).where(eq(auditLog.action, action)).orderBy(desc(auditLog.id)).limit(1);
  return row;
}

async function enableTwoFactor(email: string) {
  const [u] = await handle.db.select().from(users).where(eq(users.email, email));
  const secret = newTotpSecret();
  await handle.db.insert(userTwoFactor).values({ userId: u!.id, secret: encryptSecret(secretKey, secret), enabledAt: new Date(), recoveryCodes: [] });
  return { user: u!, secret };
}

beforeEach(async () => {
  dataDir = mkdtempSync(path.join(os.tmpdir(), "7dcde-normoved-"));
  handle = await openDb("memory://");
  const storage = new LocalStorage(path.join(dataDir, "storage"));
  app = await buildApp({ db: handle.db, storage, jobs: new JobQueue(handle.db, storage), secretKey });
  await handle.db.insert(users).values([{ email: "admin@7d.test", name: "Admin", passwordHash: await hashPassword(PW), isAdmin: true }]);
  const login = await app.inject({ method: "POST", url: "/api/v1/auth/login", payload: { email: "admin@7d.test", password: PW } });
  admin = `cde_session=${cookieOf(login, "cde_session")}`;
  idp = await MockOidcProvider.create({ issuer: ISSUER });
  idp.user = { sub: "nv-new", email: "new@normoved.test", email_verified: true, name: "New User", shelf: true, cde: true };
  forgetOidcCache();
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url.startsWith(ISSUER)) return idp.handle(input as string, init);
    throw new Error(`unexpected network call: ${url}`);
  });
});

afterEach(async () => {
  vi.restoreAllMocks();
  await app.close();
  await handle.close();
  rmSync(dataDir, { recursive: true, force: true });
  if (oldSub === undefined) delete process.env.SITEKEEP_ADMIN_SUB;
  else process.env.SITEKEEP_ADMIN_SUB = oldSub;
  if (oldEmail === undefined) delete process.env.SITEKEEP_ADMIN_EMAIL;
  else process.env.SITEKEEP_ADMIN_EMAIL = oldEmail;
});

describe("Normoved OIDC identity and claims", () => {
  it("JIT-creates a cde=true user once, stores both claims and keeps the same account on return", async () => {
    await addProvider();
    const first = await signIn();
    expect(first.location).toBe("/");
    expect(first.session).toBeTruthy();
    const user = await bySubject("nv-new");
    expect(user).toMatchObject({ email: "new@normoved.test", externalProvider: "normoved", externalSubject: "nv-new", normovedShelf: true, normovedCde: true, isAdmin: false });

    idp.user = { ...idp.user, name: "Изменённое имя" };
    const second = await signIn();
    expect(second.session).toBeTruthy();
    const all = await handle.db.select().from(users).where(eq(users.email, "new@normoved.test"));
    expect(all).toHaveLength(1);
    expect(all[0]!.id).toBe(user!.id);
  });

  it("normalises cde=true + shelf=false to shelf=true", async () => {
    await addProvider();
    idp.user = { sub: "nv-shelf", email: "shelf@normoved.test", email_verified: true, name: "Shelf", shelf: false, cde: true };
    expect((await signIn()).session).toBeTruthy();
    expect(await bySubject("nv-shelf")).toMatchObject({ normovedShelf: true, normovedCde: true });
  });

  it("refuses a new cde=false user without an invitation and creates no row", async () => {
    await addProvider();
    idp.user = { sub: "nv-free", email: "free@normoved.test", email_verified: true, name: "Free", shelf: true, cde: false };
    const r = await signIn();
    expect(r.location).toBe("/login?authError=normoved_no_access");
    expect(r.session).toBeUndefined();
    expect(await bySubject("nv-free")).toBeUndefined();
    expect(await byEmail("free@normoved.test")).toBeUndefined();
  });

  it("lets an already-bound active user in after cde=false and refuses disabled accounts", async () => {
    await addProvider();
    expect((await signIn()).session).toBeTruthy();
    idp.user = { ...idp.user, shelf: true, cde: false };
    const r = await signIn();
    expect(r.session).toBeTruthy();
    expect(await bySubject("nv-new")).toMatchObject({ normovedShelf: true, normovedCde: false });

    await handle.db.update(users).set({ disabled: true }).where(eq(users.email, "new@normoved.test"));
    const disabled = await signIn();
    expect(disabled.location).toBe("/login?authError=normoved_account_disabled");
    expect(disabled.session).toBeUndefined();
  });

  it("accepts an existing pending invitation without filtering by cde and links provider/sub", async () => {
    await addProvider();
    const [pending] = await handle.db
      .insert(users)
      .values({ email: "invited@normoved.test", name: "Invited", passwordHash: await hashPassword(PW), pending: true, disabled: false })
      .returning();
    const [adminRow] = await handle.db.select().from(users).where(eq(users.email, "admin@7d.test"));
    await handle.db.insert(invitations).values({
      userId: pending!.id,
      email: pending!.email,
      tokenHash: "x".repeat(64),
      invitedBy: adminRow!.id,
      language: "ru",
      expiresAt: new Date(Date.now() + 86400_000),
    } as never);
    idp.user = { sub: "nv-invited", email: "invited@normoved.test", email_verified: true, name: "Invited from Normoved", shelf: true, cde: false };
    const r = await signIn();
    expect(r.session).toBeTruthy();
    expect(await bySubject("nv-invited")).toMatchObject({ id: pending!.id, pending: false, externalProvider: "normoved", externalSubject: "nv-invited", normovedCde: false });
    const [inv] = await handle.db.select().from(invitations).where(eq(invitations.userId, pending!.id));
    expect(inv!.acceptedAt).toBeTruthy();
  });

  it("refuses an email owned by another account and does not link it", async () => {
    await addProvider();
    const conflict = await handle.db.insert(users).values({ email: "conflict@normoved.test", name: "Local", passwordHash: await hashPassword(PW) }).returning();
    idp.user = { sub: "nv-conflict", email: "conflict@normoved.test", email_verified: true, name: "Other", shelf: true, cde: true };
    const r = await signIn();
    expect(r.location).toBe("/login?authError=normoved_identity_conflict");
    expect(r.session).toBeUndefined();
    const [after] = await handle.db.select().from(users).where(eq(users.id, conflict[0]!.id));
    expect(after!.externalProvider).toBeNull();
    expect(after!.externalSubject).toBeNull();
  });

  it("updates the contact email for the same sub, but keeps it when the new address is occupied", async () => {
    await addProvider();
    expect((await signIn()).session).toBeTruthy();
    const original = await bySubject("nv-new");
    idp.user = { ...idp.user, email: "changed@normoved.test" };
    expect((await signIn()).session).toBeTruthy();
    const changed = await bySubject("nv-new");
    expect(changed).toMatchObject({ id: original!.id, email: "changed@normoved.test" });
    expect(await byEmail("new@normoved.test")).toBeUndefined();

    await handle.db.insert(users).values({ email: "occupied@normoved.test", name: "Occupied", passwordHash: await hashPassword(PW) });
    idp.user = { ...idp.user, email: "occupied@normoved.test" };
    expect((await signIn()).session).toBeTruthy();
    expect(await bySubject("nv-new")).toMatchObject({ id: original!.id, email: "changed@normoved.test" });
  });

  it("reads email and entitlements only from the raw ID token, not userinfo", async () => {
    await addProvider();
    expect((await signIn()).session).toBeTruthy();

    // Both claims are present in userinfo but absent from the signed ID token → stored as false.
    idp.tamper = { onlyInUserinfo: ["shelf", "cde"] };
    const r = await signIn();
    expect(r.session).toBeTruthy();
    expect(await bySubject("nv-new")).toMatchObject({ normovedShelf: false, normovedCde: false });

    // Email absent from the ID token is refused even though userinfo has it.
    idp.tamper = { emailOnlyInUserinfo: true };
    const missing = await signIn();
    expect(missing.location).toBe("/login?authError=normoved_no_email");
    expect(missing.session).toBeUndefined();
  });

  it("requires a verified email from the ID token for normoved", async () => {
    await addProvider();
    idp.user = { ...idp.user, email_verified: false };
    const r = await signIn();
    expect(r.location).toBe("/login?authError=normoved_email_not_verified");
    expect(r.session).toBeUndefined();
    expect(await bySubject("nv-new")).toBeUndefined();
  });
});

describe("Normoved bootstrap and returnTo", () => {
  it("links the existing local administrator only through SITEKEEP_ADMIN_SUB and audits it", async () => {
    await addProvider();
    process.env.SITEKEEP_ADMIN_SUB = "nv-owner";
    idp.user = { sub: "nv-owner", email: "admin@7d.test", email_verified: true, name: "Owner", shelf: true, cde: true };
    expect((await signIn()).session).toBeTruthy();
    const owner = await bySubject("nv-owner");
    expect(owner).toMatchObject({ email: "admin@7d.test", isAdmin: true, externalProvider: "normoved", normovedShelf: true, normovedCde: true });
    const linked = await handle.db.select().from(auditLog).where(and(eq(auditLog.action, "user.updated"), eq(auditLog.targetId, owner!.id)));
    expect(linked.some((row) => (row.details as { externalIdentityLinked?: boolean }).externalIdentityLinked)).toBe(true);
  });

  it("SITEKEEP_ADMIN_EMAIL works once and does not grant admin to a later new user", async () => {
    await addProvider();
    process.env.SITEKEEP_ADMIN_EMAIL = "owner@normoved.test";
    idp.user = { sub: "nv-owner-email", email: "owner@normoved.test", email_verified: true, name: "Owner", shelf: true, cde: true };
    expect((await signIn()).session).toBeTruthy();
    expect(await bySubject("nv-owner-email")).toMatchObject({ isAdmin: true });

    process.env.SITEKEEP_ADMIN_EMAIL = "second@normoved.test";
    idp.user = { sub: "nv-second", email: "second@normoved.test", email_verified: true, name: "Second", shelf: true, cde: true };
    expect((await signIn()).session).toBeTruthy();
    expect(await bySubject("nv-second")).toMatchObject({ isAdmin: false });
  });

  it("does not apply SITEKEEP_ADMIN_SUB to another OIDC provider", async () => {
    idp.user = { sub: "nv-other-provider", email: "other@normoved.test", email_verified: true, name: "Other provider", shelf: true, cde: true };
    await addProvider({ id: "keycloak", createAccounts: true });
    process.env.SITEKEEP_ADMIN_SUB = "nv-other-provider";
    const r = await signIn({ id: "keycloak" });
    expect(r.session).toBeTruthy();
    expect(await byEmail("other@normoved.test")).toMatchObject({ isAdmin: false, externalProvider: null });
  });

  it("returns to a safe relative returnTo and rejects external targets", async () => {
    await addProvider();
    const safe = await signIn({ returnTo: "/projects/p1/files?tab=x#head" });
    expect(safe.location).toBe("/projects/p1/files?tab=x#head");
    expect(safe.session).toBeTruthy();
    expect((await signIn({ returnTo: "https://evil.example/steal" })).location).toBe("/");
    expect((await signIn({ returnTo: "//evil.example/steal" })).location).toBe("/");
  });

  it("keeps returnTo through the 2FA challenge and returns it from verify", async () => {
    await addProvider();
    expect((await signIn()).session).toBeTruthy();
    const { secret } = await enableTwoFactor("new@normoved.test");
    const r = await signIn({ returnTo: "/projects/p2/settings" });
    expect(r.location).toBe("/login?twoFactor=1");
    expect(r.session).toBeUndefined();
    expect(r.challenge).toBeTruthy();
    const ok = await call("POST", "/auth/two-factor/challenge/verify", { cookie: `cde_2fa=${r.challenge}`, payload: { code: totpCode(secret, totpStep()) } });
    expect(ok.status, ok.raw).toBe(200);
    expect(ok.body.returnTo).toBe("/projects/p2/settings");
    expect(cookieOf(ok.res, "cde_session")).toBeTruthy();
  });

  it("keeps returnTo across privacy_notice_required and restarts OIDC after acceptance", async () => {
    await addProvider();
    expect((await call("PUT", "/admin/privacy/notice", { cookie: admin, payload: { enabled: true, requireAck: true, text: { en: "Notice", tr: "" } } })).status).toBe(200);
    const firstFlow = await startFlow({ returnTo: "/projects/p3/files" });
    const first = await finishFlow(firstFlow);
    expect(first.headers.location).toBe("/login?authError=privacy_notice_required");
    expect(cookieOf(first, "cde_session")).toBeUndefined();
    const returnCookie = cookieOf(first, "cde_oidc_return");
    expect(returnCookie).toBeTruthy();

    const secondFlow = await startFlow({ notice: 1, cookie: `cde_oidc_return=${returnCookie}` });
    const second = await finishFlow(secondFlow);
    expect(second.headers.location).toBe("/projects/p3/files");
    expect(cookieOf(second, "cde_session")).toBeTruthy();
    expect(await bySubject("nv-new")).toMatchObject({ normovedShelf: true, normovedCde: true });
  });
});

describe("Normoved Observer block 3", () => {
  it("starts an invited cde=false user as Observer only, gates promotion until cde=true and downgrades when it is false", async () => {
    await addProvider();
    const created = await call("POST", "/projects", { cookie: admin, payload: { code: "OBS3", name: "Observer project", template: "empty" } });
    expect(created.status, created.raw).toBe(200);
    const pid = created.body.id as string;
    const plain = (await call("GET", `/projects/${pid}/roles`, { cookie: admin })).body.filter((r: { kind?: string }) => r.kind !== "task_team");
    const observer = plain[0] as { id: string; name: string };
    const editor = plain[2] as { id: string; name: string };
    expect(["Gözlemci", "Observer", "Наблюдатель"]).toContain(observer.name);

    // The invitation asks for an editor + project admin, but both are ignored: it is always the
    // free Observer tier, and a new invitee is explicitly cde=false.
    const invited = await call("POST", `/projects/${pid}/invitations`, {
      cookie: admin,
      payload: { email: "observer@normoved.test", roleIds: [editor.id], isProjectAdmin: true },
    });
    expect(invited.status, invited.raw).toBe(200);
    expect(invited.body.status).toBe("invited");
    const pending = await byEmail("observer@normoved.test");
    expect(pending).toMatchObject({ pending: true, normovedCde: false });
    const heldBefore = async (userId: string) =>
      (await handle.db.select().from(memberRoles).where(and(eq(memberRoles.projectId, pid), eq(memberRoles.userId, userId)))).map((r) => r.roleId);
    expect(await heldBefore(pending!.id)).toEqual([observer.id]);
    expect((await handle.db.select().from(projectMembers).where(and(eq(projectMembers.projectId, pid), eq(projectMembers.userId, pending!.id))))[0]?.isProjectAdmin).toBe(false);

    idp.user = { sub: "nv-observer", email: "observer@normoved.test", email_verified: true, name: "Free Observer", shelf: false, cde: false };
    const first = await signIn();
    expect(first.session, first.location).toBeTruthy();
    const active = await bySubject("nv-observer");
    expect(active).toMatchObject({ id: pending!.id, pending: false, externalProvider: "normoved", externalSubject: "nv-observer", normovedCde: false });
    expect(await heldBefore(active!.id)).toEqual([observer.id]);
    const [invitation] = await handle.db.select().from(invitations).where(eq(invitations.userId, pending!.id));
    expect(invitation!.acceptedAt).toBeTruthy();

    const refused = await call("PUT", `/projects/${pid}/members/${active!.id}/roles`, { cookie: admin, payload: { roleIds: [editor.id] } });
    expect(refused.status, refused.raw).toBe(403);
    expect(refused.body.error).toBe("normoved_cde_required");
    expect((await call("POST", `/projects/${pid}/roles/${editor.id}/members/${active!.id}`, { cookie: admin })).status).toBe(403);
    expect((await call("POST", `/projects/${pid}/members`, { cookie: admin, payload: { email: "observer@normoved.test", roleId: editor.id } })).status).toBe(403);
    expect((await call("PATCH", `/projects/${pid}/members/${active!.id}`, { cookie: admin, payload: { isProjectAdmin: true } })).status).toBe(403);
    expect(await heldBefore(active!.id)).toEqual([observer.id]);

    // A paid sign-in enables the same account for promotion, but does not promote it by itself.
    idp.user = { ...idp.user, cde: true, shelf: true };
    expect((await signIn()).session).toBeTruthy();
    expect(await heldBefore(active!.id)).toEqual([observer.id]);
    const promoted = await call("PUT", `/projects/${pid}/members/${active!.id}/roles`, { cookie: admin, payload: { roleIds: [editor.id] } });
    expect(promoted.status, promoted.raw).toBe(200);
    expect(await heldBefore(active!.id)).toEqual([editor.id]);
    const same = await bySubject("nv-observer");
    expect(same).toMatchObject({ id: active!.id, normovedCde: true, normovedShelf: true });
    expect(await handle.db.select().from(users).where(eq(users.email, "observer@normoved.test"))).toHaveLength(1);

    // A later claim cde=false keeps the Shelf (independent flag) but removes the paid project role.
    idp.user = { ...idp.user, cde: false, shelf: true };
    expect((await signIn()).session).toBeTruthy();
    const lapsed = await bySubject("nv-observer");
    expect(lapsed).toMatchObject({ id: active!.id, normovedCde: false, normovedShelf: true });
    expect(await heldBefore(active!.id)).toEqual([observer.id]);
    expect((await handle.db.select().from(projectMembers).where(and(eq(projectMembers.projectId, pid), eq(projectMembers.userId, active!.id))))[0]?.isProjectAdmin).toBe(false);
  });

  it("refuses to activate a bound pending invitation when the verified email does not match", async () => {
    await addProvider();
    const [pending] = await handle.db
      .insert(users)
      .values({
        email: "invited@normoved.test",
        name: "Invited",
        passwordHash: await hashPassword(PW),
        pending: true,
        disabled: true,
        externalProvider: "normoved",
        externalSubject: "nv-bound-other-email",
      })
      .returning();
    idp.user = { sub: "nv-bound-other-email", email: "other@normoved.test", email_verified: true, name: "Other", shelf: false, cde: false };
    const r = await signIn();
    expect(r.location).toBe("/login?authError=invitation_email_mismatch");
    expect(r.session).toBeUndefined();
    const [after] = await handle.db.select().from(users).where(eq(users.id, pending!.id));
    expect(after).toMatchObject({ pending: true, email: "invited@normoved.test" });
  });
});
