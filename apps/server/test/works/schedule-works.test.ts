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
  dataDir = mkdtempSync(path.join(os.tmpdir(), "7dcde-schedule-works-"));
  handle = await openDb("memory://");
  const storage = new LocalStorage(path.join(dataDir, "storage"));
  const jobs = new JobQueue(handle.db, storage);
  app = await buildApp({ db: handle.db, storage, jobs });
  await handle.db
    .insert(users)
    .values({ email: "admin@7d.test", name: "Admin", passwordHash: await hashPassword(PW), isAdmin: true });
  const res = await app.inject({ method: "POST", url: "/api/v1/auth/login", payload: { email: "admin@7d.test", password: PW } });
  cookie = `cde_session=${res.cookies.find((c) => c.name === "cde_session")!.value}`;
  const created = await call("POST", "/projects", { code: "SCH", name: "Schedule", template: "empty" });
  expect(created.status, JSON.stringify(created.body)).toBe(200);
  pid = created.body.id;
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
  return { status: res.statusCode, body, raw: res.body };
}

const base = () => `/projects/${pid}/schedule-works`;

describe("works schedule", () => {
  let workId: string;

  it("creates, lists, updates and validates works", async () => {
    expect((await call("GET", base())).body).toEqual([]);
    const created = await call("POST", base(), { name: "Фундамент", startDate: "2027-01-10", endDate: "2027-01-20", progress: 20, assignee: "Иван", status: "В работе" });
    expect(created.status, JSON.stringify(created.body)).toBe(200);
    expect(created.body).toMatchObject({ name: "Фундамент", startDate: "2027-01-10", endDate: "2027-01-20", progress: 20 });
    workId = created.body.id;

    const badOrder = await call("POST", base(), { name: "Плохая", startDate: "2027-02-01", endDate: "2027-01-01" });
    expect(badOrder.status).toBe(400);

    const updated = await call("PATCH", `${base()}/${workId}`, { progress: 60, endDate: "2027-01-25" });
    expect(updated.status, JSON.stringify(updated.body)).toBe(200);
    expect(updated.body).toMatchObject({ progress: 60, endDate: "2027-01-25" });
    expect((await call("GET", base())).body).toHaveLength(1);
  });

  it("exports CSV and round-trips updates and new rows", async () => {
    const csv = await app.inject({ method: "GET", url: `/api/v1${base()}/export?format=csv`, headers: { cookie } });
    expect(csv.statusCode).toBe(200);
    expect(csv.headers["content-type"]).toContain("text/csv");
    expect(csv.body).toContain("Фундамент");

    const importCsv = [
      "id,name,startDate,endDate,progress,assignee,status,notes",
      `${workId},Фундамент готов,2027-01-10,2027-01-30,80,Иван,Готово,ok`,
      ",Каркас,2027-02-01,2027-03-01,0,,,",
    ].join("\n");
    const preview = await call("POST", `${base()}/import`, { fileName: "works.csv", content: Buffer.from(importCsv).toString("base64"), dryRun: true });
    expect(preview.status, JSON.stringify(preview.body)).toBe(200);
    expect(preview.body).toMatchObject({ applied: false, created: 1, updated: 1, unchanged: 0, errors: [] });
    expect((await call("GET", base())).body).toHaveLength(1);

    const applied = await call("POST", `${base()}/import`, { fileName: "works.csv", content: Buffer.from(importCsv).toString("base64") });
    expect(applied.status, JSON.stringify(applied.body)).toBe(200);
    expect(applied.body).toMatchObject({ applied: true, created: 1, updated: 1 });
    const list = (await call("GET", base())).body;
    expect(list).toHaveLength(2);
    expect(list.find((w: { id: string }) => w.id === workId)).toMatchObject({ name: "Фундамент готов", progress: 80, status: "Готово" });
    expect(list.find((w: { name: string }) => w.name === "Каркас")).toBeTruthy();

    const broken = ["name,startDate,endDate", "Плохая,2027-01-10,2027-01-01"].join("\n");
    const report = await call("POST", `${base()}/import`, { fileName: "broken.csv", content: Buffer.from(broken).toString("base64") });
    expect(report.body.applied).toBe(false);
    expect(report.body.errors).toHaveLength(1);
  });

  it("deletes a work", async () => {
    expect((await call("DELETE", `${base()}/${workId}`)).status).toBe(200);
    expect((await call("GET", base())).body.some((w: { id: string }) => w.id === workId)).toBe(false);
  });

  it("supports a WBS parent and dependency arrows, and refuses cycles", async () => {
    const parent = await call("POST", base(), { name: "Этап", startDate: "2027-04-01", endDate: "2027-05-01" });
    const child = await call("POST", base(), { name: "Работа", startDate: "2027-04-02", endDate: "2027-04-15", parentId: parent.body.id });
    expect(child.status, JSON.stringify(child.body)).toBe(200);
    expect(child.body.parentId).toBe(parent.body.id);
    const withDep = await call("PATCH", `${base()}/${parent.body.id}`, { dependsOn: [child.body.id] });
    expect(withDep.status).toBe(200);
    expect(withDep.body.dependsOn).toEqual([child.body.id]);
    const depOn = await call("PATCH", `${base()}/${child.body.id}`, { dependsOn: [child.body.id] });
    expect(depOn.status).toBe(400);
    const cycle = await call("PATCH", `${base()}/${child.body.id}`, { dependsOn: [parent.body.id] });
    expect(cycle.status).toBe(400);
    const noParent = await call("PATCH", `${base()}/${child.body.id}`, { parentId: null });
    expect(noParent.body.parentId).toBeNull();
  });
});
