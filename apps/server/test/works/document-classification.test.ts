import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { eq } from "drizzle-orm";
import { buildApp } from "../../src/app/build-app.js";
import { hashPassword } from "../../src/core/security/auth.js";
import { openDb, type DbHandle } from "../../src/db/index.js";
import { fileVersions, files, folders, projectRoles, users } from "../../src/db/schema.js";
import { JobQueue } from "../../src/jobs/queue.js";
import { LocalStorage } from "../../src/core/platform/storage.js";

let handle: DbHandle;
let app: FastifyInstance;
let dataDir: string;
let cookie: string;
let pid: string;
let teamId: string;
let adminId: string;
const PW = "Sifre-1234567";

beforeAll(async () => {
  dataDir = mkdtempSync(path.join(os.tmpdir(), "7dcde-classify-"));
  handle = await openDb("memory://");
  const storage = new LocalStorage(path.join(dataDir, "storage"));
  app = await buildApp({ db: handle.db, storage, jobs: new JobQueue(handle.db, storage) });
  const [admin] = await handle.db
    .insert(users)
    .values({ email: "admin@7d.test", name: "Admin", passwordHash: await hashPassword(PW), isAdmin: true })
    .returning();
  adminId = admin!.id;
  const login = await app.inject({ method: "POST", url: "/api/v1/auth/login", payload: { email: "admin@7d.test", password: PW } });
  cookie = `cde_session=${login.cookies.find((c) => c.name === "cde_session")!.value}`;
  const project = await call("POST", "/projects", { code: "CLS", name: "Classification", template: "iso19650" });
  pid = project.body.id;
  const [team] = await handle.db.insert(projectRoles).values({ projectId: pid, name: "Authors", kind: "task_team", code: "AUT" }).returning();
  teamId = team!.id;
});

afterAll(async () => {
  await app.close();
  await handle.close();
  rmSync(dataDir, { recursive: true, force: true });
});

async function call(method: string, url: string, payload?: unknown) {
  const res = await app.inject({
    method: method as "GET",
    url: `/api/v1${url}`,
    headers: { cookie, "accept-language": "en" },
    payload: payload as object,
  });
  let body: any = null;
  try {
    body = res.body ? res.json() : null;
  } catch {
    body = res.body;
  }
  return { status: res.statusCode, body };
}

async function upload(url: string, name: string, classification?: unknown) {
  const form = new FormData();
  form.append("__no_auto_classification", "1");
  if (classification !== undefined) form.append("classification", JSON.stringify(classification));
  form.append("file", new Blob([`%PDF-1.4 ${name} ${Math.random()}`]), name);
  const req = new Request("http://x", { method: "POST", body: form });
  const res = await app.inject({
    method: "POST",
    url: `/api/v1${url}`,
    headers: { cookie, "accept-language": "en", "content-type": req.headers.get("content-type")! },
    payload: Buffer.from(await req.arrayBuffer()),
  });
  let body: any = null;
  try {
    body = res.body ? res.json() : null;
  } catch {
    body = res.body;
  }
  return { status: res.statusCode, body };
}

describe("document classification on upload", () => {
  const ids: Record<string, string> = {};
  let wipId: string;
  let freeFileId = "";

  it("prepares project dictionaries and a WIP folder", async () => {
    const allFolders = await handle.db.select().from(folders).where(eq(folders.projectId, pid));
    wipId = allFolders.find((f) => f.state === "wip")!.id;
    const dict = await call("GET", `/projects/${pid}/document-dictionaries`);
    expect(dict.status, JSON.stringify(dict.body)).toBe(200);
    const shifr = await call("POST", `/projects/${pid}/document-dictionaries`, { kind: "shifr", code: "КЖ1", name: "Корпус 1" });
    expect(shifr.status, JSON.stringify(shifr.body)).toBe(200);
    ids.shifr = shifr.body.id;
    ids.tom = dict.body.types.find((x: { name: string }) => x.name === "Том").id;
    ids.sheet = dict.body.types.find((x: { name: string }) => x.name === "Лист").id;
    ids.act = dict.body.types.find((x: { name: string }) => x.name === "Акт").id;
    ids.letter = dict.body.types.find((x: { name: string }) => x.name === "Письмо").id;
    ids.kr = dict.body.disciplines.find((x: { code: string }) => x.code === "КР").id;
    ids.stageR = dict.body.stages.find((x: { code: string }) => x.code === "Р").id;
    ids.stageId = dict.body.stages.find((x: { code: string }) => x.code === "ИД").id;
    expect(Object.values(ids).every(Boolean)).toBe(true);
  });

  it("refuses a new file without a complete classification, including a required project code", async () => {
    const missing = await upload(`/projects/${pid}/folders/${wipId}/files`, "No-classification.pdf");
    expect(missing.status).toBe(400);
    expect(missing.body.results[0].ok).toBe(false);
    expect(missing.body.results[0].errors[0]).toContain("classification is invalid");
    const noShifr = await upload(`/projects/${pid}/folders/${wipId}/files`, "No-shifr.pdf", {
      category: "project",
      docTypeId: ids.tom,
      disciplineId: ids.kr,
      stageId: ids.stageR,
    });
    expect(noShifr.status).toBe(400);
    expect(noShifr.body.results[0].errors.join(" ")).toContain("project code is required");
  });

  it("stores the project classification and designation, and a new version inherits it", async () => {
    const classification = {
      category: "project",
      docTypeId: ids.tom,
      disciplineId: ids.kr,
      stageId: ids.stageR,
      shifrId: ids.shifr,
      sheetNo: "2",
    };
    const up = await upload(`/projects/${pid}/folders/${wipId}/files`, "Volume.pdf", classification);
    expect(up.status, JSON.stringify(up.body)).toBe(200);
    const file = await call("GET", `/projects/${pid}/files/${up.body.results[0].fileId}`);
    expect(file.body.classification).toMatchObject(classification);
    expect(file.body.documentCode).toBe("КЖ1-КР");

    const next = await upload(`/projects/${pid}/folders/${wipId}/files`, "Volume.pdf");
    expect(next.status, JSON.stringify(next.body)).toBe(200);
    expect(next.body.results[0].version).toBe(2);
    const after = await call("GET", `/projects/${pid}/files/${up.body.results[0].fileId}`);
    expect(after.body.classification).toMatchObject(classification);
    expect(after.body.documentCode).toBe("КЖ1-КР");
  });

  it("accepts a free-form shifr, splits the volume mark and creates the dictionary entry", async () => {
    const up = await upload(`/projects/${pid}/folders/${wipId}/files`, "Free code.pdf", {
      category: "project",
      docTypeId: ids.tom,
      stageId: ids.stageR,
      shifr: "123-456-78/90-КР",
    });
    expect(up.status, JSON.stringify(up.body)).toBe(200);
    freeFileId = up.body.results[0].fileId;
    const file = await call("GET", `/projects/${pid}/files/${freeFileId}`);
    expect(file.body.classification).toMatchObject({ disciplineId: ids.kr, shifrId: expect.any(String) });
    expect(file.body.documentCode).toBe("123-456-78/90-КР");
    const dict = await call("GET", `/projects/${pid}/document-dictionaries`);
    expect(dict.body.shifrs.find((x: { code: string }) => x.code === "123-456-78/90")).toMatchObject({
      kind: "shifr",
      code: "123-456-78/90",
    });
  });

  it("lets an editor change the shifr of an existing file and recalculates the document code", async () => {
    const patched = await call("PATCH", `/projects/${pid}/files/${freeFileId}`, {
      classification: { shifr: "NEW-001" },
    });
    expect(patched.status, JSON.stringify(patched.body)).toBe(200);
    expect(patched.body.documentCode).toBe("NEW-001-КР");
    const file = await call("GET", `/projects/${pid}/files/${freeFileId}`);
    expect(file.body.documentCode).toBe("NEW-001-КР");
    expect(file.body.classification).toMatchObject({ disciplineId: ids.kr, shifrId: expect.any(String) });
  });

  it("sets the ИД stage automatically for an executive document and accepts it without a discipline", async () => {
    const up = await upload(`/projects/${pid}/folders/${wipId}/files`, "Act.pdf", {
      category: "executive",
      docTypeId: ids.act,
    });
    expect(up.status, JSON.stringify(up.body)).toBe(200);
    const file = await call("GET", `/projects/${pid}/files/${up.body.results[0].fileId}`);
    expect(file.body.classification).toMatchObject({
      category: "executive",
      docTypeId: ids.act,
      stageId: ids.stageId,
    });
  });

  it("requires classification for a new version of an old unclassified file, then applies it to that version", async () => {
    const [legacy] = await handle.db
      .insert(files)
      .values({ projectId: pid, folderId: wipId, name: "Legacy.pdf", attributes: {}, createdBy: adminId })
      .returning();
    await handle.db.insert(fileVersions).values({
      fileId: legacy!.id,
      version: 1,
      storageKey: "legacy-object",
      size: 4,
      sha256: "legacy",
      uploadedBy: adminId,
      derivativeStatus: "none",
    });
    const refused = await upload(`/projects/${pid}/folders/${wipId}/files`, "Legacy.pdf");
    expect(refused.status).toBe(400);
    expect(refused.body.results[0].errors.join(" ")).toContain("classification");
    const accepted = await upload(`/projects/${pid}/folders/${wipId}/files`, "Legacy.pdf", {
      category: "support",
      docTypeId: ids.letter,
    });
    expect(accepted.status, JSON.stringify(accepted.body)).toBe(200);
    expect(accepted.body.results[0].version).toBe(2);
    const file = await call("GET", `/projects/${pid}/files/${legacy!.id}`);
    expect(file.body.classification).toMatchObject({ category: "support", docTypeId: ids.letter });
  });

  it("links an upload to a matching delivery-plan position and updates its status", async () => {
    const plan = await call("POST", `/projects/${pid}/delivery-plan/deliverables`, {
      teamId,
      code: "P-001",
      title: "Volume for link",
      category: "project",
      docTypeId: ids.tom,
      disciplineId: ids.kr,
      stageId: ids.stageR,
      shifrId: ids.shifr,
    });
    expect(plan.status, JSON.stringify(plan.body)).toBe(200);
    expect(plan.body).toMatchObject({
      category: "project",
      docTypeId: ids.tom,
      disciplineId: ids.kr,
      stageId: ids.stageR,
      shifrId: ids.shifr,
      docType: "Том",
    });
    const up = await upload(`/projects/${pid}/folders/${wipId}/files`, "Linked volume.pdf", {
      category: "project",
      docTypeId: ids.tom,
      disciplineId: ids.kr,
      stageId: ids.stageR,
      shifrId: ids.shifr,
      planDeliverableId: plan.body.id,
    });
    expect(up.status, JSON.stringify(up.body)).toBe(200);
    const after = await call("GET", `/projects/${pid}/delivery-plan`);
    const row = after.body.deliverables.find((x: { id: string }) => x.id === plan.body.id);
    expect(row.status).toBe("wip");
    expect(row.document?.fileId).toBe(up.body.results[0].fileId);
  });

  it("refuses a sheet as the linked position of a volume, and accepts an empty plan stage as wildcard", async () => {
    const plan = await call("POST", `/projects/${pid}/delivery-plan/deliverables`, {
      teamId,
      code: "P-002",
      title: "Volume with any stage",
      category: "project",
      docTypeId: ids.tom,
      disciplineId: ids.kr,
      shifrId: ids.shifr,
    });
    expect(plan.status, JSON.stringify(plan.body)).toBe(200);
    const sheet = await upload(`/projects/${pid}/folders/${wipId}/files`, "Sheet.pdf", {
      category: "project",
      docTypeId: ids.sheet,
      disciplineId: ids.kr,
      stageId: ids.stageR,
      shifrId: ids.shifr,
      planDeliverableId: plan.body.id,
    });
    expect(sheet.status).toBe(400);
    expect(sheet.body.results[0].errors.join(" ")).toContain("does not match");
    const wildcard = await upload(`/projects/${pid}/folders/${wipId}/files`, "Wildcard volume.pdf", {
      category: "project",
      docTypeId: ids.tom,
      disciplineId: ids.kr,
      stageId: ids.stageR,
      shifrId: ids.shifr,
      planDeliverableId: plan.body.id,
    });
    expect(wildcard.status, JSON.stringify(wildcard.body)).toBe(200);
  });

  it("imports and exports the classification columns of a delivery plan", async () => {
    const csv = [
      "Document Code,Title,Discipline,Type,Category,Stage,Project Code",
      "P-003,Imported volume,КР,Том,Project,Р,КЖ1",
    ].join("\n");
    const imported = await call("POST", `/projects/${pid}/delivery-plan/import`, {
      fileName: "plan.csv",
      content: Buffer.from(csv, "utf8").toString("base64"),
      teamId,
      dryRun: false,
    });
    expect(imported.status, JSON.stringify(imported.body)).toBe(200);
    expect(imported.body).toMatchObject({ applied: true, created: 1, errors: [] });
    const plan = await call("GET", `/projects/${pid}/delivery-plan`);
    const row = plan.body.deliverables.find((x: { code: string }) => x.code === "P-003");
    expect(row).toMatchObject({
      category: "project",
      docTypeId: ids.tom,
      disciplineId: ids.kr,
      stageId: ids.stageR,
      shifrId: ids.shifr,
      docType: "Том",
    });
    const exported = await call("GET", `/projects/${pid}/delivery-plan/export?format=csv`);
    expect(exported.status).toBe(200);
    expect(String(exported.body)).toContain("P-003");
    expect(String(exported.body)).toContain("КЖ1");
    expect(String(exported.body)).toContain("Project");
  });
});
