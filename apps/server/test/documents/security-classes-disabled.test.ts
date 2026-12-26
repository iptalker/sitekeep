/**
 * Fork policy: ISO 19650-5 security classes are switched off. Their API is closed, class inputs are
 * ignored, and even legacy "sensitive" values in the database no longer hide or restrict files.
 */
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { eq } from "drizzle-orm";
import { DEFAULT_SECURITY_CLASSES } from "@sitekeep/shared";
import { buildApp } from "../../src/app/build-app.js";
import { FolderTree } from "../../src/core/security/access.js";
import { hashPassword } from "../../src/core/security/auth.js";
import { openDb, type DbHandle } from "../../src/db/index.js";
import { files, folders, projectMembers, projectSecurityClasses, users } from "../../src/db/schema.js";
import { JobQueue } from "../../src/jobs/queue.js";
import { LocalStorage } from "../../src/core/platform/storage.js";

let handle: DbHandle;
let app: FastifyInstance;
let dataDir: string;
const PW = "Sifre-1234567";

beforeAll(async () => {
  dataDir = mkdtempSync(path.join(os.tmpdir(), "7dcde-security-off-"));
  handle = await openDb("memory://");
  const storage = new LocalStorage(path.join(dataDir, "storage"));
  const jobs = new JobQueue(handle.db, storage);
  app = await buildApp({ db: handle.db, storage, jobs });
  await handle.db.insert(users).values([
    { email: "admin@security-off.test", name: "Admin", passwordHash: await hashPassword(PW), isAdmin: true },
    { email: "viewer@security-off.test", name: "Viewer", passwordHash: await hashPassword(PW) },
  ]);
});

afterAll(async () => {
  await app.close();
  await handle.close();
  rmSync(dataDir, { recursive: true, force: true });
});

async function login(email: string): Promise<string> {
  const res = await app.inject({ method: "POST", url: "/api/v1/auth/login", payload: { email, password: PW } });
  expect(res.statusCode, res.body).toBe(200);
  return `cde_session=${res.cookies.find((c) => c.name === "cde_session")!.value}`;
}

function api(cookie: string) {
  const call = async (method: string, url: string, payload?: unknown) => {
    const res = await app.inject({ method: method as "GET", url: `/api/v1${url}`, headers: { cookie }, payload: payload as object });
    let body: unknown = null;
    try {
      body = res.body ? res.json() : null;
    } catch {
      body = res.body;
    }
    return { status: res.statusCode, body: body as any };
  };
  return {
    get: (url: string) => call("GET", url),
    post: (url: string, payload?: unknown) => call("POST", url, payload ?? {}),
    put: (url: string, payload: unknown) => call("PUT", url, payload),
    patch: (url: string, payload: unknown) => call("PATCH", url, payload),
    upload: async (url: string, name: string, data = "%PDF-1.4 x") => {
      const form = new FormData();
      form.append("file", new Blob([data]), name);
      const req = new Request("http://x", { method: "POST", body: form });
      const res = await app.inject({
        method: "POST",
        url: `/api/v1${url}`,
        headers: { cookie, "content-type": req.headers.get("content-type")! },
        payload: Buffer.from(await req.arrayBuffer()),
      });
      return { status: res.statusCode, body: res.json() };
    },
  };
}

describe("security classes are disabled", () => {
  it("closes the class API, ignores class inputs and keeps legacy restricted values ineffective", async () => {
    const admin = api(await login("admin@security-off.test"));
    const viewer = api(await login("viewer@security-off.test"));
    const p = await admin.post("/projects", { code: "SCOFF", name: "Security classes off" });
    expect(p.status, JSON.stringify(p.body)).toBe(200);
    const pid: string = p.body.id;
    const P = `/projects/${pid}`;
    const viewerId = (await handle.db.select({ id: users.id }).from(users).where(eq(users.email, "viewer@security-off.test")))[0]!.id;

    expect((await admin.get(`${P}/security-classes`)).body).toEqual([]);
    expect((await admin.put(`${P}/security-classes`, { classes: DEFAULT_SECURITY_CLASSES })).status).toBe(403);
    expect((await admin.post(`${P}/members`, { email: "viewer@security-off.test" })).status).toBe(200);

    const folder = await admin.post(`${P}/folders`, { parentId: p.body.rootFolderId, name: "Classified", securityClass: "sensitive" });
    expect(folder.status, JSON.stringify(folder.body)).toBe(200);
    expect(folder.body.securityClass).toBeUndefined();
    expect(folder.body.securityClassOwn).toBeUndefined();
    expect((await admin.patch(`${P}/folders/${folder.body.id}`, { securityClass: "sensitive" })).status).toBe(200);
    expect((await admin.put(`${P}/folders/${folder.body.id}/permissions`, {
      entries: [{ subjectType: "user", subjectId: viewerId, level: "view_download" }],
    })).status).toBe(200);

    const up = await admin.upload(`${P}/folders/${folder.body.id}/files`, "classified.txt", "classified content");
    expect(up.status, JSON.stringify(up.body)).toBe(200);
    const fileId: string = up.body.results[0].fileId;
    expect((await admin.patch(`${P}/files/${fileId}`, { securityClass: "sensitive" })).status).toBe(200);
    const [storedFolder] = await handle.db.select().from(folders).where(eq(folders.id, folder.body.id));
    const [storedFile] = await handle.db.select().from(files).where(eq(files.id, fileId));
    expect(storedFolder!.securityClass).toBeNull();
    expect(storedFile!.securityClass).toBeNull();

    // Simulate a database that still has disabled class data, e.g. before the cleanup migration.
    const legacy = DEFAULT_SECURITY_CLASSES.find((c) => c.code === "sensitive")!;
    await handle.db.insert(projectSecurityClasses).values({
      projectId: pid,
      code: legacy.code,
      name: legacy.name,
      rank: legacy.rank,
      hideFromOthers: legacy.hideFromOthers,
      restrictDownload: legacy.restrictDownload,
      restrictShare: legacy.restrictShare,
      restrictOutbound: legacy.restrictOutbound,
      watermark: legacy.watermark,
      logAccess: legacy.logAccess,
      allowedRoleIds: [],
    });
    await handle.db.update(folders).set({ securityClass: "sensitive" }).where(eq(folders.id, folder.body.id));
    await handle.db.update(files).set({ securityClass: "sensitive" }).where(eq(files.id, fileId));

    const tree = await FolderTree.load(handle.db, pid);
    expect(tree.fileClassCode({ folderId: folder.body.id, securityClass: "sensitive" })).toBe("open");
    expect(tree.fileRestricted({ userId: viewerId }, { folderId: folder.body.id, securityClass: "sensitive" }, "restrictDownload")).toBe(false);
    expect(tree.copyClass({ folderId: folder.body.id, securityClass: "sensitive" }, p.body.rootFolderId)).toBeNull();
    const neutral = new FolderTree([{ ...storedFolder!, securityClass: "sensitive" }], [], { policy: "grants", adminSeesWip: true }, DEFAULT_SECURITY_CLASSES);
    expect(neutral.fileRestricted({ userId: viewerId }, { folderId: storedFolder!.id, securityClass: "sensitive" }, "hideFromOthers")).toBe(false);

    const contents = await viewer.get(`${P}/folders/${folder.body.id}/contents`);
    expect(contents.status).toBe(200);
    expect(contents.body.files.map((f: { name: string }) => f.name)).toContain("classified.txt");
    const detail = await viewer.get(`${P}/files/${fileId}`);
    expect(detail.status).toBe(200);
    expect(detail.body.securityClass).toBeUndefined();
    expect(detail.body.securityClassName).toBeUndefined();
    expect(detail.body.securityClassOwn).toBeUndefined();
    expect(detail.body.watermark).toBeNull();
    expect(detail.body.canDownload).toBe(true);
    expect((await viewer.get(`${P}/versions/${detail.body.latest.id}/download`)).status).toBe(200);
    const found = await viewer.get(`${P}/search?securityClass=sensitive`);
    expect(found.status).toBe(200);
    expect(found.body.results.map((r: { name: string }) => r.name)).toContain("classified.txt");

    const member = await handle.db.select().from(projectMembers).where(eq(projectMembers.userId, viewerId));
    expect(member).toHaveLength(1);
  });
});
