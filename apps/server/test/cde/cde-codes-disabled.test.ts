// Fork policy: ISO 19650 suitability/revision codes are disabled; states, transitions, reviews and
// stamps stay. This is the regression suite for the disabled code layer.
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { buildApp } from "../../src/app/build-app.js";
import { hashPassword } from "../../src/core/security/auth.js";
import { openDb, type DbHandle } from "../../src/db/index.js";
import { fileVersions, files, folders, projectCdeSettings, users } from "../../src/db/schema.js";
import { JobQueue } from "../../src/jobs/queue.js";
import { LocalStorage } from "../../src/core/platform/storage.js";
import { acceptedLegacyCodes } from "../../src/cde/codes.js";

let handle: DbHandle;
let app: FastifyInstance;
let dataDir: string;
const PW = "Sifre-1234567";

beforeAll(async () => {
  dataDir = mkdtempSync(path.join(os.tmpdir(), "7dcde-codes-off-"));
  handle = await openDb("memory://");
  const storage = new LocalStorage(path.join(dataDir, "storage"));
  const jobs = new JobQueue(handle.db, storage);
  app = await buildApp({ db: handle.db, storage, jobs });
  const passwordHash = await hashPassword(PW);
  await handle.db.insert(users).values([{ email: "admin@7d.test", name: "Admin", passwordHash, isAdmin: true }]);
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
    const res = await app.inject({ method: method as "GET", url: `/api/v1${url}`, headers: { cookie, "accept-language": "en" }, payload: payload as object });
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
    upload: async (url: string, name: string, fields: Record<string, string> = {}) => {
      const form = new FormData();
      for (const [k, v] of Object.entries(fields)) form.append(k, v);
      form.append("file", new Blob([`%PDF-1.4 ${name} ${Math.random()}`]), name);
      const req = new Request("http://x", { method: "POST", body: form });
      const res = await app.inject({
        method: "POST",
        url: `/api/v1${url}`,
        headers: { cookie, "accept-language": "en", "content-type": req.headers.get("content-type")! },
        payload: Buffer.from(await req.arrayBuffer()),
      });
      return { status: res.statusCode, body: res.json() };
    },
  };
}

type Api = ReturnType<typeof api>;

async function stateFolders(pid: string) {
  const fs = await handle.db.select().from(folders).where(sql`${folders.projectId} = ${pid}`);
  const of = (s: string) => fs.find((f) => f.state === s)!.id;
  return { wip: of("wip"), shared: of("shared"), published: of("published"), archived: of("archived") };
}

async function latest(fileId: string) {
  const [f] = await handle.db.select().from(files).where(sql`${files.id} = ${fileId}`);
  const [v] = await handle.db
    .select()
    .from(fileVersions)
    .where(sql`${fileVersions.fileId} = ${fileId} and ${fileVersions.version} = ${f!.currentVersion}`);
  return v!;
}

describe("CDE suitability/revision codes are disabled", () => {
  let admin: Api;
  let pid: string;
  let F: Awaited<ReturnType<typeof stateFolders>>;
  let uploadedVersion: string;

  it("accepts an upload with old code fields, but stores and warns nothing", async () => {
    admin = api(await login("admin@7d.test"));
    pid = (await admin.post("/projects", { code: "NCD", name: "No codes", template: "iso19650" })).body.id;
    F = await stateFolders(pid);
    const up = await admin.upload(`/projects/${pid}/folders/${F.wip}/files`, "NO-CODE.pdf", { suitabilityCode: "S2", revisionCode: "C01" });
    expect(up.status, JSON.stringify(up.body)).toBe(200);
    expect(up.body.results[0].warnings).toBeUndefined();
    const fileId = up.body.results[0].fileId as string;
    const v = await latest(fileId);
    uploadedVersion = v.id;
    expect(v).toMatchObject({ suitabilityCode: null, revisionCode: null, codesSetBy: null, codesSetAt: null });
    expect((await admin.get(`/projects/${pid}/files/${fileId}`)).body.latest).toMatchObject({ suitabilityCode: null, revisionCode: null });
  });

  it("does not block codes even with transition enforcement on, and keeps the state gate", async () => {
    const direct = (["wip", "shared", "published"] as const).map((toState) => ({ fromState: null, toState, mode: "direct" }));
    const saved = await admin.put(`/projects/${pid}/cde/settings`, { enforceTransitions: true, transitions: direct });
    expect(saved.status, JSON.stringify(saved.body)).toBe(200);
    expect(saved.body.enforceTransitions).toBe(true);
    const up = await admin.upload(`/projects/${pid}/folders/${F.shared}/files`, "NO-CODE-2.pdf", { suitabilityCode: "S7", revisionCode: "A" });
    expect(up.status, JSON.stringify(up.body)).toBe(200);
    const v = await latest(up.body.results[0].fileId);
    expect(v).toMatchObject({ suitabilityCode: null, revisionCode: null });
  });

  it("refuses code edits and code backfill, and reports no legacy code candidates", async () => {
    expect((await admin.patch(`/projects/${pid}/versions/${uploadedVersion}/codes`, { suitabilityCode: "S0" })).status).toBe(403);
    expect((await admin.post(`/projects/${pid}/cde/codes/apply`, {})).status).toBe(403);
    const unmapped = await admin.get(`/projects/${pid}/cde/codes/unmapped`);
    expect(unmapped.status).toBe(200);
    expect(unmapped.body).toEqual({ items: [], truncated: false });
  });

  it("no longer lifts legacy suitability/revision attributes into structured codes", async () => {
    const lifted = await acceptedLegacyCodes(
      handle.db,
      { projectId: pid, folderId: F.wip, tree: {} as never, state: "wip" },
      { "Uygunluk Kodu": "S2", Revizyon: "C01", STATUS: "Approved" },
    );
    expect(lifted).toEqual({});
  });

  it("the 0090 migration clears stored codes, code ownership and the custom profile", async () => {
    const [me] = await handle.db.select().from(users).where(sql`${users.email} = 'admin@7d.test'`);
    await handle.db.execute(
      sql`update ${fileVersions} set suitability_code = 'S1', revision_code = 'P01', codes_set_by = ${me!.id}, codes_set_at = now() where id = ${uploadedVersion}`,
    );
    await handle.db.execute(sql`update ${projectCdeSettings} set code_scheme = 'legacy_r', suitability_codes = '[{"code":"ZZ"}]'::jsonb where project_id = ${pid}`);
    const script = readFileSync(path.join(import.meta.dirname, "../../drizzle/0090_cde_codes_off.sql"), "utf8");
    for (const statement of script.split("--> statement-breakpoint")) if (statement.trim()) await handle.db.execute(sql.raw(statement));
    const [v] = await handle.db.select().from(fileVersions).where(sql`${fileVersions.id} = ${uploadedVersion}`);
    expect(v).toMatchObject({ suitabilityCode: null, revisionCode: null, codesSetBy: null, codesSetAt: null });
    const [settings] = await handle.db.select().from(projectCdeSettings).where(sql`${projectCdeSettings.projectId} = ${pid}`);
    expect(settings).toMatchObject({ codeScheme: "iso_uk_na", suitabilityCodes: null, revisionRules: null });
  });
});
