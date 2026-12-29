import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { eq } from "drizzle-orm";
import { buildApp } from "../../src/app/build-app.js";
import { hashPassword } from "../../src/core/security/auth.js";
import { openDb, type DbHandle } from "../../src/db/index.js";
import { folders, users } from "../../src/db/schema.js";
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
      ["review", "review", "review", "review", "review", "review", "rfi", "submittal"].sort(),
    );
    const rfi = templates.body.find((t: { kind: string }) => t.kind === "rfi");
    const submittal = templates.body.find((t: { kind: string }) => t.kind === "submittal");
    expect(rfi.name).toContain("RFI");
    expect(rfi.steps).toHaveLength(2);
    expect(submittal.name).toContain("Техническое согласование");
    expect(submittal.steps).toHaveLength(1);
    for (const t of templates.body) {
      expect(t.steps.length).toBeGreaterThan(0);
      for (const s of t.steps) expect(s.assignees).toEqual([]);
    }

    const types = await call("GET", `/projects/${pid}/work-types`);
    expect(types.status).toBe(200);
    const rfiType = types.body.find((t: { key: string }) => t.key === "rfi");
    const submittalType = types.body.find((t: { key: string }) => t.key === "submittal-kalemi");
    expect(rfiType?.defaultWorkflowTemplateId).toBe(rfi.id);
    expect(submittalType?.defaultWorkflowTemplateId).toBe(submittal.id);

    const dict = (await call("GET", `/projects/${pid}/document-dictionaries`)).body;
    const defaultRoute = templates.body.find((t: { name: string }) => t.name === "Проверка техзаказчиком");
    for (const type of dict.types.filter((t: { category: string }) => t.category === "project")) {
      expect(type.defaultWorkflowTemplateId).toBe(defaultRoute.id);
    }
  });

  it("creates pipeline folders, route targets and the default document route when requested", async () => {
    const created = await call("POST", "/projects", { code: "PIPE", name: "Pipeline", template: "empty", pipeline: true });
    expect(created.status, JSON.stringify(created.body)).toBe(200);
    const pid = created.body.id as string;

    const rows = await handle.db.select().from(folders).where(eq(folders.projectId, pid));
    const byState = (state: string) => rows.find((f) => f.state === state)?.id;
    expect(["wip", "shared", "published", "archived"].every((s) => !!byState(s))).toBe(true);

    const templates = (await call("GET", `/projects/${pid}/workflow-templates`)).body as {
      id: string;
      name: string;
      kind: string;
      chain: { originParty?: string | null; copyTarget?: { folderId?: string | null } | null };
    }[];
    const defaultRoute = templates.find((t) => t.name === "Проверка техзаказчиком")!;
    expect(defaultRoute.kind).toBe("review");
    expect(defaultRoute.chain.originParty).toBe("designer");
    expect(defaultRoute.chain.copyTarget?.folderId).toBe(byState("published"));
    expect(templates.find((t) => t.name === "Проверка генпроектировщиком")!.chain.copyTarget?.folderId).toBe(byState("shared"));
    expect(templates.find((t) => t.name === "RFI: Заказчик → Проектировщик → Заказчик")!.chain.copyTarget).toBeUndefined();

    const dict = (await call("GET", `/projects/${pid}/document-dictionaries`)).body;
    const projectTypes = dict.types.filter((t: { category: string }) => t.category === "project");
    expect(projectTypes.length).toBeGreaterThan(0);
    for (const type of projectTypes) expect(type.defaultWorkflowTemplateId).toBe(defaultRoute.id);
    expect(dict.types.find((t: { category: string }) => t.category === "executive").defaultWorkflowTemplateId).toBeNull();
  });

  it("creates a project from the Russian pipeline template with empty standard routes and defaults", async () => {
    const created = await call("POST", "/projects/from-template", {
      code: "TMPL",
      name: "Pipeline template",
      templateId: "pipeline-ru",
      language: "ru",
    });
    expect(created.status, JSON.stringify(created.body)).toBe(200);
    const pid = created.body.id as string;

    const rows = await handle.db.select().from(folders).where(eq(folders.projectId, pid));
    const top = rows.filter((f) => f.parentId === created.body.rootFolderId);
    expect(top.map((f) => f.name).sort()).toEqual(["01-Разработка", "02-Согласование", "03-Опубликовано", "04-Архив"].sort());
    expect(Object.fromEntries(top.map((f) => [f.name, f.state]))).toEqual({
      "01-Разработка": "wip",
      "02-Согласование": "shared",
      "03-Опубликовано": "published",
      "04-Архив": "archived",
    });

    const templates = (await call("GET", `/projects/${pid}/workflow-templates`)).body as {
      id: string;
      name: string;
      kind: string;
      steps: { assignees: unknown[] }[];
      chain: { copyTarget?: { folderId?: string | null } | null };
    }[];
    expect(templates).toHaveLength(8);
    expect(templates.map((t) => t.kind).sort()).toEqual(["review", "review", "review", "review", "review", "review", "rfi", "submittal"].sort());
    for (const t of templates) for (const s of t.steps) expect(s.assignees).toEqual([]);
    const byName = (name: string) => templates.find((t) => t.name === name)!;
    const byState = (state: string) => top.find((f) => f.state === state)!.id;
    expect(byName("Проверка техзаказчиком").chain.copyTarget?.folderId).toBe(byState("published"));
    expect(byName("Проверка генпроектировщиком").chain.copyTarget?.folderId).toBe(byState("shared"));
    const exported = (await call("GET", `/projects/${pid}/export-template`)).body;
    expect(exported.workflows.find((w: { name: string }) => w.name === "Проверка техзаказчиком").steps[0].assignees).toEqual([]);

    const defaultRoute = byName("Проверка техзаказчиком");
    const dict = (await call("GET", `/projects/${pid}/document-dictionaries`)).body;
    for (const type of dict.types.filter((t: { category: string }) => t.category === "project")) {
      expect(type.defaultWorkflowTemplateId).toBe(defaultRoute.id);
    }
    const types = (await call("GET", `/projects/${pid}/work-types`)).body as { key: string; defaultWorkflowTemplateId: string | null }[];
    expect(types.find((t) => t.key === "rfi")?.defaultWorkflowTemplateId).toBe(byName("RFI: Заказчик → Проектировщик → Заказчик").id);
    expect(types.find((t) => t.key === "submittal-kalemi")?.defaultWorkflowTemplateId).toBe(
      byName("Техническое согласование: Заказчик → Проектировщик").id,
    );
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
