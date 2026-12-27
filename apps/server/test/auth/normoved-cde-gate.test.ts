import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { eq } from "drizzle-orm";
import { buildApp } from "../../src/app/build-app.js";
import { hashPassword } from "../../src/core/security/auth.js";
import { openDb, type DbHandle } from "../../src/db/index.js";
import { users } from "../../src/db/schema.js";
import { JobQueue } from "../../src/jobs/queue.js";
import { LocalStorage } from "../../src/core/platform/storage.js";

const PW = "Sifre-1234567";
let handle: DbHandle;
let app: FastifyInstance;
let dataDir: string;

beforeAll(async () => {
  dataDir = mkdtempSync(path.join(os.tmpdir(), "7dcde-cde-gate-"));
  handle = await openDb("memory://");
  const storage = new LocalStorage(path.join(dataDir, "storage"));
  app = await buildApp({ db: handle.db, storage, jobs: new JobQueue(handle.db, storage) });
  await addUser("admin@cde.test", { isAdmin: true, normovedCde: true });
});

afterAll(async () => {
  await app.close();
  await handle.close();
  rmSync(dataDir, { recursive: true, force: true });
});

async function addUser(email: string, opts: { isAdmin?: boolean; normovedCde: boolean }) {
  const [u] = await handle.db
    .insert(users)
    .values({ email, name: email.split("@")[0]!, passwordHash: await hashPassword(PW), ...opts })
    .returning();
  return u!;
}

async function login(email: string): Promise<string> {
  const res = await app.inject({ method: "POST", url: "/api/v1/auth/login", payload: { email, password: PW } });
  expect(res.statusCode, res.body).toBe(200);
  return `cde_session=${res.cookies.find((c) => c.name === "cde_session")!.value}`;
}

function api(cookie: string) {
  const call = async (method: string, url: string, payload?: unknown) => {
    const res = await app.inject({ method: method as "GET", url: `/api/v1${url}`, headers: { cookie }, payload: payload as object });
    let body: any = null;
    try {
      body = res.body ? res.json() : null;
    } catch {
      body = res.body;
    }
    return { status: res.statusCode, body };
  };
  return {
    get: (u: string) => call("GET", u),
    post: (u: string, p?: unknown) => call("POST", u, p ?? {}),
    patch: (u: string, p: unknown) => call("PATCH", u, p),
    put: (u: string, p: unknown) => call("PUT", u, p),
    del: (u: string) => call("DELETE", u),
  };
}

describe("Normoved CDE entitlement gate", () => {
  const dummy = "00000000-0000-4000-8000-000000000001";
  let admin: ReturnType<typeof api>;
  let adminNoCde: ReturnType<typeof api>;
  let memberNoCde: ReturnType<typeof api>;
  let owner: ReturnType<typeof api>;
  let adminNoCdeId: string;
  let ownerId: string;
  let pid: string;
  let rootId: string;
  const inviteeEmail = "invitee@cde.test";
  const paid = (status: number, body: any) => {
    expect(status).toBe(403);
    expect(body).toMatchObject({ error: "normoved_cde_required" });
    expect(body.message).toBeTruthy();
  };

  it("sets up a paid project with a cde-less system admin as its project admin", async () => {
    const adminNoCdeUser = await addUser("admin-no-cde@cde.test", { isAdmin: true, normovedCde: false });
    adminNoCdeId = adminNoCdeUser.id;
    const ownerUser = await addUser("owner@cde.test", { normovedCde: true });
    ownerId = ownerUser.id;
    await addUser("member-no-cde@cde.test", { normovedCde: false });
    await addUser(inviteeEmail, { normovedCde: true });
    admin = api(await login("admin@cde.test"));
    expect((await admin.put("/admin/settings/mcp", { allowWriteTokens: true })).status).toBe(200);
    adminNoCde = api(await login("admin-no-cde@cde.test"));
    memberNoCde = api(await login("member-no-cde@cde.test"));
    owner = api(await login("owner@cde.test"));

    const created = await admin.post("/projects", { code: "CDE", name: "CDE gate", template: "empty" });
    expect(created.status, JSON.stringify(created.body)).toBe(200);
    pid = created.body.id;
    rootId = created.body.rootFolderId;
    const member = await admin.post(`/projects/${pid}/members`, { email: "admin-no-cde@cde.test", isProjectAdmin: true });
    expect(member.status, JSON.stringify(member.body)).toBe(200);
    expect((await admin.post(`/projects/${pid}/members`, { email: "member-no-cde@cde.test", isProjectAdmin: true })).status).toBe(200);
  });

  it("keeps system administration open for a cde-less system admin", async () => {
    expect((await adminNoCde.get("/users")).status).toBe(200);
    expect((await adminNoCde.get("/admin/sign-in-security")).status).toBe(200);
    const create = await adminNoCde.post("/projects", { code: "NO", name: "No", template: "empty" });
    paid(create.status, create.body);
  });

  it("refuses all paid project writes for a system admin with normoved_cde=false", async () => {
    const writes: [string, string, unknown?][] = [
      ["PATCH", `/projects/${pid}`, { name: "Changed" }],
      ["POST", `/projects/${pid}/folders`, { parentId: rootId, name: "Blocked" }],
      ["PATCH", `/projects/${pid}/folders/${rootId}`, { name: "Blocked" }],
      ["DELETE", `/projects/${pid}/folders/${rootId}`],
      ["PUT", `/projects/${pid}/folders/${rootId}/permissions`, { entries: [] }],
      ["POST", `/projects/${pid}/folders/${rootId}/files`, {}],
      ["PATCH", `/projects/${pid}/files/${dummy}`, { name: "Blocked" }],
      ["DELETE", `/projects/${pid}/files/${dummy}`],
      ["POST", `/projects/${pid}/trash/files/${dummy}/restore`],
      ["POST", `/projects/${pid}/members`, { email: "blocked@cde.test" }],
      ["POST", `/projects/${pid}/invitations`, { email: "blocked2@cde.test" }],
      ["POST", `/projects/${pid}/invitations/${dummy}/resend`, {}],
      ["POST", `/projects/${pid}/roles`, { name: "Blocked" }],
      ["PUT", `/projects/${pid}/members/${adminNoCdeId}/roles`, { roleIds: [] }],
      ["PUT", `/projects/${pid}/cde/settings`, {}],
      ["PUT", `/projects/${pid}/security-classes`, {}],
      ["PUT", `/projects/${pid}/modules`, {}],
      ["POST", `/projects/${pid}/issues`, { title: "Blocked" }],
      ["POST", `/projects/${pid}/versions/${dummy}/markups`, {}],
      ["POST", `/projects/${pid}/bcf/import`, {}],
      ["POST", `/projects/${pid}/work-types`, { name: "Blocked" }],
      ["POST", `/projects/${pid}/workflow-templates`, { name: "Blocked", steps: [] }],
      ["POST", `/projects/${pid}/auto-review-rules`, { name: "Blocked", folderIds: [rootId], events: ["upload"], templateId: dummy }],
      ["PUT", `/dav/CDE/blocked`, {}],
      ["POST", `/opencde/sessions/${dummy}/upload`, {}],
    ];
    for (const [method, url, body] of writes) {
      const r = method === "GET" ? await adminNoCde.get(url) : method === "POST" ? await adminNoCde.post(url, body) : method === "PATCH" ? await adminNoCde.patch(url, body) : method === "PUT" ? await adminNoCde.put(url, body) : await adminNoCde.del(url);
      paid(r.status, r.body);
    }
    const archive = await adminNoCde.post(`/admin/projects/${pid}/archive`);
    paid(archive.status, archive.body);
  });

  it("leaves reads and read-only POST previews open, including with a bearer token", async () => {
    expect((await adminNoCde.get(`/projects/${pid}`)).status).toBe(200);
    expect((await adminNoCde.get(`/projects/${pid}/folders/${rootId}/contents`)).status).toBe(200);
    const preview = await adminNoCde.post(`/projects/${pid}/auto-review-rules/test`, { folderIds: [rootId] });
    expect(preview.status, JSON.stringify(preview.body)).toBe(200);

    const token = await memberNoCde.post("/auth/tokens", { name: "cde-gate-test", scope: "write" });
    expect(token.status, JSON.stringify(token.body)).toBe(200);
    const bearer = { authorization: `Bearer ${token.body.token}` };
    const readViaToken = await app.inject({ method: "GET", url: `/api/v1/projects/${pid}`, headers: bearer });
    expect(readViaToken.statusCode).toBe(200);
    const writeViaToken = await app.inject({ method: "POST", url: `/api/v1/projects/${pid}/folders`, headers: bearer, payload: { parentId: rootId, name: "Blocked by token" } });
    expect(writeViaToken.statusCode, writeViaToken.body).toBe(403);
    expect(writeViaToken.json()).toMatchObject({ error: "normoved_cde_required" });
  });

  it("lets a cde=true non-admin create their own project, become its admin and invite a participant", async () => {
    expect((await owner.get(`/projects/${pid}`)).status).toBe(404);
    expect((await owner.get("/projects")).body.some((p: { id: string }) => p.id === pid)).toBe(false);

    const created = await owner.post("/projects", { code: "OWN", name: "Own project", template: "empty" });
    expect(created.status, JSON.stringify(created.body)).toBe(200);
    const ownId = created.body.id;
    expect((await owner.get(`/projects/${ownId}`)).body.isProjectAdmin).toBe(true);
    expect((await owner.get("/projects")).body.find((p: { id: string }) => p.id === ownId)?.isProjectAdmin).toBe(true);
    expect((await owner.get(`/projects/${pid}`)).status).toBe(404);

    const copy = await owner.post("/projects/from-project", { sourceProjectId: ownId, code: "OWN2", name: "Own copy" });
    expect(copy.status, JSON.stringify(copy.body)).toBe(200);
    expect(copy.body.isProjectAdmin).toBe(true);

    const invited = await owner.post(`/projects/${ownId}/members`, { email: inviteeEmail });
    expect(invited.status, JSON.stringify(invited.body)).toBe(200);

    // The gate reads the live users row: removing the entitlement closes writes, not reads.
    await handle.db.update(users).set({ normovedCde: false }).where(eq(users.id, ownerId));
    const blocked = await owner.patch(`/projects/${ownId}`, { name: "Changed after expiry" });
    paid(blocked.status, blocked.body);
    expect((await owner.get(`/projects/${ownId}`)).status).toBe(200);
  });
});
