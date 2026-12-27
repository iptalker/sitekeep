import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { and, eq } from "drizzle-orm";
import { buildApp } from "../../src/app/build-app.js";
import { hashPassword } from "../../src/core/security/auth.js";
import { openDb, type DbHandle } from "../../src/db/index.js";
import { projectRoles, users } from "../../src/db/schema.js";
import { JobQueue } from "../../src/jobs/queue.js";
import { LocalStorage } from "../../src/core/platform/storage.js";

const PW = "Sifre-1234567";
let handle: DbHandle;
let app: FastifyInstance;
let dataDir: string;
let admin: ReturnType<typeof client>;
let pid: string;
let rootId: string;

function client(cookie: string) {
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
  const upload = async (url: string, name: string, data = "x") => {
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
  };
  return {
    get: (u: string) => call("GET", u),
    post: (u: string, p?: unknown) => call("POST", u, p ?? {}),
    patch: (u: string, p: unknown) => call("PATCH", u, p),
    put: (u: string, p: unknown) => call("PUT", u, p),
    del: (u: string) => call("DELETE", u),
    upload,
  };
}

async function login(email: string, password = PW): Promise<string> {
  const res = await app.inject({ method: "POST", url: "/api/v1/auth/login", payload: { email, password } });
  expect(res.statusCode, res.body).toBe(200);
  return `cde_session=${res.cookies.find((c) => c.name === "cde_session")!.value}`;
}

beforeAll(async () => {
  dataDir = mkdtempSync(path.join(os.tmpdir(), "7dcde-observer-"));
  handle = await openDb("memory://");
  const storage = new LocalStorage(path.join(dataDir, "storage"));
  app = await buildApp({ db: handle.db, storage, jobs: new JobQueue(handle.db, storage) });
  await handle.db.insert(users).values({ email: "admin@observer.test", name: "Admin", passwordHash: await hashPassword(PW), isAdmin: true });
  admin = client(await login("admin@observer.test"));
  const project = await admin.post("/projects", { code: "OBS", name: "Observer access", template: "empty" });
  expect(project.status, JSON.stringify(project.body)).toBe(200);
  pid = project.body.id;
  rootId = project.body.rootFolderId;
});

afterAll(async () => {
  await app.close();
  await handle.close();
  rmSync(dataDir, { recursive: true, force: true });
});

describe("Observer role", () => {
  it("is view-only on selected folders, cannot download or promote without cde, and loses access immediately on removal", async () => {
    const observerRole = (await handle.db.select().from(projectRoles).where(and(eq(projectRoles.projectId, pid), eq(projectRoles.name, "Gözlemci"))))[0]!;
    const [observerUser] = await handle.db
      .insert(users)
      .values({ email: "observer@local.test", name: "Observer", passwordHash: await hashPassword(PW), normovedCde: false })
      .returning();
    const observer = client(await login("observer@local.test"));

    expect((await admin.post(`/projects/${pid}/members`, { email: "observer@local.test", roleId: observerRole.id })).status).toBe(200);
    const visible = await admin.post(`/projects/${pid}/folders`, { parentId: rootId, name: "Visible" });
    const hidden = await admin.post(`/projects/${pid}/folders`, { parentId: rootId, name: "Hidden" });
    expect(visible.status, JSON.stringify(visible.body)).toBe(200);
    expect(hidden.status, JSON.stringify(hidden.body)).toBe(200);
    expect(
      (
        await admin.put(`/projects/${pid}/folders/${visible.body.id}/permissions`, {
          entries: [{ subjectType: "user", subjectId: observerUser!.id, level: "view" }],
        })
      ).status,
    ).toBe(200);

    const visibleUpload = await admin.upload(`/projects/${pid}/folders/${visible.body.id}/files`, "visible.txt", "visible");
    const hiddenUpload = await admin.upload(`/projects/${pid}/folders/${hidden.body.id}/files`, "hidden.txt", "hidden");
    expect(visibleUpload.status, JSON.stringify(visibleUpload.body)).toBe(200);
    expect(hiddenUpload.status, JSON.stringify(hiddenUpload.body)).toBe(200);
    const visibleContents = await observer.get(`/projects/${pid}/folders/${visible.body.id}/contents`);
    expect(visibleContents.status).toBe(200);
    const visibleFile = visibleContents.body.files.find((f: { name: string }) => f.name === "visible.txt");
    expect(visibleFile).toBeTruthy();
    const hiddenId = hiddenUpload.body.results?.[0]?.fileId ?? (await admin.get(`/projects/${pid}/folders/${hidden.body.id}/contents`)).body.files[0].id;
    expect([403, 404]).toContain((await observer.get(`/projects/${pid}/folders/${hidden.body.id}/contents`)).status);
    expect([403, 404]).toContain((await observer.get(`/projects/${pid}/files/${hiddenId}`)).status);

    const detail = await observer.get(`/projects/${pid}/files/${visibleFile.id}`);
    expect(detail.status).toBe(200);
    expect(detail.body.canDownload).toBe(false);
    const download = await observer.get(`/projects/${pid}/versions/${visibleFile.latest.id}/download`);
    expect(download.status).toBe(403);

    // Even after the person pays (cde=true), the role stays Observer until an administrator promotes it.
    await handle.db.update(users).set({ normovedCde: true }).where(eq(users.id, observerUser!.id));
    expect((await observer.get(`/projects/${pid}/files/${visibleFile.id}`)).body.canDownload).toBe(false);
    expect((await observer.upload(`/projects/${pid}/folders/${visible.body.id}/files`, "blocked.txt")).status).toBe(403);
    expect((await observer.patch(`/projects/${pid}/files/${visibleFile.id}`, { name: "renamed.txt" })).status).toBe(403);
    expect((await observer.post(`/projects/${pid}/folders`, { parentId: rootId, name: "Blocked" })).status).toBe(403);

    // Removing the member ends access on the very next request, with the same session cookie.
    expect((await admin.del(`/projects/${pid}/members/${observerUser!.id}`)).status).toBe(200);
    expect([403, 404]).toContain((await observer.get(`/projects/${pid}/folders/${visible.body.id}/contents`)).status);
    expect([403, 404]).toContain((await observer.get(`/projects/${pid}`)).status);
  });
});
