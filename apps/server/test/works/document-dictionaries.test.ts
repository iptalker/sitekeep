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
let pid: string;
const PW = "Sifre-1234567";

beforeAll(async () => {
  dataDir = mkdtempSync(path.join(os.tmpdir(), "7dcde-dictionaries-"));
  handle = await openDb("memory://");
  const storage = new LocalStorage(path.join(dataDir, "storage"));
  app = await buildApp({ db: handle.db, storage, jobs: new JobQueue(handle.db, storage) });
  await handle.db.insert(users).values({ email: "admin@7d.test", name: "Admin", passwordHash: await hashPassword(PW), isAdmin: true });
  const login = await app.inject({ method: "POST", url: "/api/v1/auth/login", payload: { email: "admin@7d.test", password: PW } });
  cookie = `cde_session=${login.cookies.find((c) => c.name === "cde_session")!.value}`;
  const project = await call("POST", "/projects", { code: "DICT", name: "Dictionaries", template: "empty" });
  pid = project.body.id;
});

afterAll(async () => {
  await app.close();
  await handle.close();
  rmSync(dataDir, { recursive: true, force: true });
});

async function call(method: string, url: string, payload?: unknown) {
  const res = await app.inject({ method: method as "GET", url: `/api/v1${url}`, headers: { cookie }, payload: payload as object });
  let body: any = null;
  try {
    body = res.body ? res.json() : null;
  } catch {
    body = res.body;
  }
  return { status: res.statusCode, body };
}

describe("project document dictionaries", () => {
  it("seeds the base Russian dictionaries once and exposes them", async () => {
    const d = await call("GET", `/projects/${pid}/document-dictionaries`);
    expect(d.status, JSON.stringify(d.body)).toBe(200);
    expect(d.body.stages.map((x: { code: string }) => x.code)).toEqual(expect.arrayContaining(["ПП", "ЭП", "П", "Р", "РД", "ИИ", "ИРД", "ИД"]));
    expect(d.body.disciplines.map((x: { code: string }) => x.code)).toEqual(expect.arrayContaining(["АР", "КР", "ОВ1", "ЭОМ", "ХС"]));
    expect(d.body.types.map((x: { name: string }) => x.name)).toEqual(expect.arrayContaining(["Том", "Лист", "Акт", "Паспорт", "Исполнительная схема"]));
    expect(d.body.shifrs).toEqual([]);
  });

  it("lets a project admin add and remove a value, refusing duplicates", async () => {
    const added = await call("POST", `/projects/${pid}/document-dictionaries`, { kind: "discipline", code: "АВТ", name: "Автоматизация" });
    expect(added.status, JSON.stringify(added.body)).toBe(200);
    expect(added.body).toMatchObject({ kind: "discipline", code: "АВТ", name: "Автоматизация" });
    const dup = await call("POST", `/projects/${pid}/document-dictionaries`, { kind: "discipline", code: "АВТ", name: "Автоматизация" });
    expect(dup.status).toBe(409);
    const type = await call("POST", `/projects/${pid}/document-dictionaries`, { kind: "type", category: "project", name: "Чертеж-тест" });
    expect(type.status, JSON.stringify(type.body)).toBe(200);
    expect(type.body).toMatchObject({ kind: "type", category: "project", code: "Чертеж-тест" });
    const none = await call("POST", `/projects/${pid}/document-dictionaries`, { kind: "type", name: "Без категории" });
    expect(none.status).toBe(400);
    expect((await call("DELETE", `/projects/${pid}/document-dictionaries/${added.body.id}`)).status).toBe(200);
    const after = await call("GET", `/projects/${pid}/document-dictionaries`);
    expect(after.body.disciplines.some((x: { code: string }) => x.code === "АВТ")).toBe(false);
  });

  it("assigns a default approval route to a document type and clears it when the route is archived", async () => {
    const dict = await call("GET", `/projects/${pid}/document-dictionaries`);
    const type = dict.body.types.find((x: { name: string }) => x.name === "Том");
    const review = await call("POST", `/projects/${pid}/workflow-templates`, {
      kind: "review",
      name: "Маршрут тома",
      steps: [
        {
          name: "Проверка",
          assignees: [{ type: "role", id: "project_admin" }],
          rule: "any",
          days: 2,
          outcomes: ["approved", "revise_resubmit"],
        },
      ],
      finalOutcomes: {},
      chain: {},
    });
    expect(review.status, JSON.stringify(review.body)).toBe(200);
    const form = await call("POST", `/projects/${pid}/workflow-templates`, {
      kind: "form",
      name: "Форма",
      steps: [
        {
          name: "Форма",
          assignees: [{ type: "role", id: "project_admin" }],
          rule: "any",
          days: 2,
          outcomes: ["reviewed"],
        },
      ],
      finalOutcomes: {},
      chain: {},
    });
    expect(form.status, JSON.stringify(form.body)).toBe(200);

    const assigned = await call("PATCH", `/projects/${pid}/document-dictionaries/${type.id}`, {
      defaultWorkflowTemplateId: review.body.id,
    });
    expect(assigned.status, JSON.stringify(assigned.body)).toBe(200);
    expect(assigned.body.defaultWorkflowTemplateId).toBe(review.body.id);
    const after = await call("GET", `/projects/${pid}/document-dictionaries`);
    expect(after.body.types.find((x: { id: string }) => x.id === type.id).defaultWorkflowTemplateId).toBe(review.body.id);

    expect(
      (await call("PATCH", `/projects/${pid}/document-dictionaries/${type.id}`, { defaultWorkflowTemplateId: form.body.id })).status,
    ).toBe(400);
    const discipline = dict.body.disciplines[0] as { id: string };
    expect(
      (await call("PATCH", `/projects/${pid}/document-dictionaries/${discipline.id}`, { defaultWorkflowTemplateId: review.body.id })).status,
    ).toBe(400);
    expect(
      (await call("PATCH", `/projects/${pid}/document-dictionaries/${type.id}`, { defaultWorkflowTemplateId: crypto.randomUUID() })).status,
    ).toBe(400);

    expect((await call("DELETE", `/projects/${pid}/workflow-templates/${review.body.id}`)).status).toBe(200);
    const cleared = await call("GET", `/projects/${pid}/document-dictionaries`);
    expect(cleared.body.types.find((x: { id: string }) => x.id === type.id).defaultWorkflowTemplateId).toBeNull();
  });
});
