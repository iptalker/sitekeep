/**
 * Fork policy: naming standards are switched off. The API cannot create or list standards, a folder
 * always stays in "no naming standard" mode, and uploads of arbitrary names create no document code
 * or name fields.
 */
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { eq } from "drizzle-orm";
import { buildApp } from "../../src/app/build-app.js";
import { hashPassword } from "../../src/core/security/auth.js";
import { openDb, type DbHandle } from "../../src/db/index.js";
import { files, folders, namingStandards, users } from "../../src/db/schema.js";
import { JobQueue } from "../../src/jobs/queue.js";
import { LocalStorage } from "../../src/core/platform/storage.js";

let handle: DbHandle;
let app: FastifyInstance;
let dataDir: string;
const PW = "Sifre-1234567";

beforeAll(async () => {
  dataDir = mkdtempSync(path.join(os.tmpdir(), "7dcde-naming-off-"));
  handle = await openDb("memory://");
  const storage = new LocalStorage(path.join(dataDir, "storage"));
  const jobs = new JobQueue(handle.db, storage);
  app = await buildApp({ db: handle.db, storage, jobs });
  await handle.db.insert(users).values({ email: "admin@naming-off.test", name: "Admin", passwordHash: await hashPassword(PW), isAdmin: true });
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
    put: (u: string, p: unknown) => call("PUT", u, p),
    patch: (u: string, p: unknown) => call("PATCH", u, p),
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

const STANDARD = {
  name: "NTY",
  delimiter: "-",
  fields: [
    { name: "Proje", type: "list", values: [{ code: "NTY" }] },
    { name: "Disiplin", type: "list", values: [{ code: "ARC" }, { code: "STR" }] },
    { name: "Numara", type: "number", digits: 4 },
  ],
};

describe("naming standards are disabled", () => {
  it("refuses standards, accepts any name and keeps every folder in no-check mode", async () => {
    const admin = api(await login("admin@naming-off.test"));
    const p = await admin.post("/projects", { code: "NONAME", name: "Naming Off" });
    expect(p.status, JSON.stringify(p.body)).toBe(200);
    const pid: string = p.body.id;
    const root: string = p.body.rootFolderId;
    const P = `/projects/${pid}`;

    expect((await admin.get(`${P}/naming-standards`)).body).toEqual([]);
    expect((await admin.post(`${P}/naming-standards`, STANDARD)).status).toBe(403);
    expect((await admin.post(`${P}/naming/validate`, { folderId: root, names: ["free name.pdf", "anything at all.txt"] })).body).toMatchObject({
      standard: null,
      results: [
        { name: "free name.pdf", ok: true, errors: [], fields: [] },
        { name: "anything at all.txt", ok: true, errors: [], fields: [] },
      ],
    });

    const folder = await admin.post(`${P}/folders`, { parentId: root, name: "Documents" });
    expect(folder.status, JSON.stringify(folder.body)).toBe(200);
    expect(folder.body).toMatchObject({ namingMode: "none", namingStandardId: null });
    const set = await admin.patch(`${P}/folders/${folder.body.id}`, { namingMode: "standard", namingStandardId: randomUUID() });
    expect(set.status, JSON.stringify(set.body)).toBe(200);
    expect(set.body).toMatchObject({ namingMode: "none", namingStandardId: null });
    expect((await admin.patch(`${P}/folders/${folder.body.id}`, { namingMode: "inherit" })).body).toMatchObject({ namingMode: "none", namingStandardId: null });

    const upload = await admin.upload(`${P}/folders/${folder.body.id}/files`, "совершенно любое имя (1).pdf", "%PDF-1.4 x");
    expect(upload.status, JSON.stringify(upload.body)).toBe(200);
    expect(upload.body.results[0].ok).toBe(true);

    const [stored] = await handle.db.select().from(files).where(eq(files.name, "совершенно любое имя (1).pdf"));
    expect(stored?.documentCode).toBeNull();
    expect(stored?.nameFields).toEqual({});
    expect((await admin.get(`${P}/search/name-fields`)).body).toEqual({ fields: [], pending: 0 });

    expect(await handle.db.select().from(namingStandards)).toEqual([]);
    for (const row of await handle.db.select().from(folders).where(eq(folders.projectId, pid))) {
      expect(row.namingMode, row.name).toBe("none");
      expect(row.namingStandardId, row.name).toBeNull();
    }
  });
});
