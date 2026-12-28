import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { buildApp } from "../../src/app/build-app.js";
import { hashPassword } from "../../src/core/security/auth.js";
import { openDb, type DbHandle } from "../../src/db/index.js";
import { users } from "../../src/db/schema.js";
import { JobQueue } from "../../src/jobs/queue.js";
import { LocalStorage } from "../../src/core/platform/storage.js";

let handle: DbHandle;
let app: FastifyInstance;
let dataDir: string;
let cookie: string;
const PW = "Sifre-1234567";

beforeAll(async () => {
  dataDir = mkdtempSync(path.join(os.tmpdir(), "7dcde-default-workflows-"));
  handle = await openDb("memory://");
  const storage = new LocalStorage(path.join(dataDir, "storage"));
  const jobs = new JobQueue(handle.db, storage);
  app = await buildApp({ db: handle.db, storage, jobs });
  await handle.db
    .insert(users)
    .values({ email: "admin@7d.test", name: "Admin", passwordHash: await hashPassword(PW), isAdmin: true });
  const res = await app.inject({ method: "POST", url: "/api/v1/auth/login", payload: { email: "admin@7d.test", password: PW } });
  expect(res.statusCode, res.body).toBe(200);
  cookie = `cde_session=${res.cookies.find((c) => c.name === "cde_session")!.value}`;
});

afterAll(async () => {
  await app.close();
  await handle.close();
  rmSync(dataDir, { recursive: true, force: true });
});

async function call(method: string, url: string, payload?: unknown) {
  const res = await app.inject({ method: method as "GET", url: `/api/v1${url}`, headers: { cookie }, payload: payload as object });
  return { status: res.statusCode, body: res.json() };
}

describe("default workflow routes for new projects", () => {
  it("seeds all 8 routes into a new project and links RFI / submittal defaults", async () => {
    const created = await call("POST", "/projects", { code: "DEF", name: "Defaults", template: "empty" });
    expect(created.status, JSON.stringify(created.body)).toBe(200);
    const pid = created.body.id as string;

    const templates = await call("GET", `/projects/${pid}/workflow-templates`);
    expect(templates.status).toBe(200);
    expect(templates.body).toHaveLength(8);
    expect(templates.body.map((t: { kind: string }) => t.kind).sort()).toEqual(
      ["form", "form", "review", "review", "review", "review", "rfi", "submittal"].sort(),
    );
    const rfi = templates.body.find((t: { kind: string }) => t.kind === "rfi");
    const submittal = templates.body.find((t: { kind: string }) => t.kind === "submittal");
    expect(rfi.name).toContain("RFI");
    expect(rfi.steps).toHaveLength(4);
    expect(submittal.name).toContain("Согласование материалов");
    expect(submittal.steps).toHaveLength(3);
    for (const t of templates.body) {
      expect(t.steps.length).toBeGreaterThan(0);
      for (const s of t.steps) expect(s.assignees).toContainEqual({ type: "role", id: "project_admin" });
    }

    const types = await call("GET", `/projects/${pid}/work-types`);
    expect(types.status).toBe(200);
    const rfiType = types.body.find((t: { key: string }) => t.key === "rfi");
    const submittalType = types.body.find((t: { key: string }) => t.key === "submittal-kalemi");
    expect(rfiType?.defaultWorkflowTemplateId).toBe(rfi.id);
    expect(submittalType?.defaultWorkflowTemplateId).toBe(submittal.id);
  });

  it("does not backfill an existing project", async () => {
    const created = await call("POST", "/projects", { code: "OLD", name: "Old", template: "empty" });
    const pid = created.body.id as string;
    for (const t of (await call("GET", `/projects/${pid}/workflow-templates`)).body) {
      expect((await call("DELETE", `/projects/${pid}/workflow-templates/${t.id}`)).status).toBe(200);
    }
    expect((await call("GET", `/projects/${pid}/workflow-templates`)).body).toHaveLength(0);
    expect((await call("GET", `/projects/${pid}/workflow-templates`)).body).toHaveLength(0);
  });
});
