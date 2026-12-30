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
import { readXlsx, writeXlsx } from "../../src/core/formats/xlsx.js";

const PW = "Sifre-1234567";
let handle: DbHandle;
let app: FastifyInstance;
let dataDir: string;

beforeAll(async () => {
  dataDir = mkdtempSync(path.join(os.tmpdir(), "sitekeep-phase2-"));
  handle = await openDb("memory://");
  const storage = new LocalStorage(path.join(dataDir, "storage"));
  app = await buildApp({ db: handle.db, storage, jobs: new JobQueue(handle.db, storage), secretKey: Buffer.alloc(32, 3) });
  await handle.db.insert(users).values({ email: "admin@phase2.test", name: "Admin", passwordHash: await hashPassword(PW), isAdmin: true });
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
    const res = await app.inject({
      method: method as "GET",
      url: `/api/v1${url}`,
      headers: { cookie, "x-sitekeep-language": "tr" },
      payload: payload as object,
    });
    let body: any = null;
    try {
      body = res.body ? res.json() : null;
    } catch {
      body = res.body;
    }
    return { status: res.statusCode, body, raw: res };
  };
  return {
    get: (u: string) => call("GET", u),
    post: (u: string, p?: unknown) => call("POST", u, p ?? {}),
    put: (u: string, p: unknown) => call("PUT", u, p),
    patch: (u: string, p: unknown) => call("PATCH", u, p),
    del: (u: string) => call("DELETE", u),
  };
}
type Client = ReturnType<typeof api>;

const ITEM_FIELDS = {
  bolum_kodu: "23 73 00",
  bolum_adi: "Klima santralleri",
  tur: "MOS - Malzeme Onay",
  disiplin: "M - Mekanik",
  aciklama: "Klima santrali",
};

describe("phase 2 in the Community core: submittals, packages, register and import", () => {
  let admin: Client, semih: Client, aytug: Client;
  const ids: Record<string, string> = {};
  let pid: string;
  let itemId: string;
  let itemNumber: string;
  let packageId: string;
  const P = () => `/projects/${pid}`;

  it("sets up a project and exposes submittals/spec as core switches", async () => {
    admin = api(await login("admin@phase2.test"));
    for (const c of ["CNS", "HLL"]) ids[c] = (await admin.post("/companies", { name: c })).body.id;
    pid = (await admin.post("/projects", { code: "PH2", name: "Phase 2" })).body.id;
    for (const [key, company] of [["semih", "CNS"], ["aytug", "HLL"]] as const) {
      ids[key] = (await admin.post("/users", { email: `${key}@phase2.test`, name: key, password: PW, companyId: ids[company] })).body.id;
      expect((await admin.post(`${P()}/members`, { email: `${key}@phase2.test` })).status).toBe(200);
    }
    semih = api(await login("semih@phase2.test"));
    aytug = api(await login("aytug@phase2.test"));
    const modules = await admin.get(`${P()}/modules`);
    expect(modules.status, JSON.stringify(modules.body)).toBe(200);
    expect(modules.body).toMatchObject({ submittals: true, spec: true });
  });

  it("creates a submittal item and a package, attaches and detaches the item", async () => {
    const item = await semih.post(`${P()}/works`, {
      typeKey: "submittal-kalemi",
      title: "Klima santrali",
      fields: ITEM_FIELDS,
      toCompanyIds: [ids.HLL],
    });
    expect(item.status, JSON.stringify(item.body)).toBe(200);
    itemId = item.body.id;
    itemNumber = item.body.number;
    expect(item.body).toMatchObject({ category: "submittal", status: "taslak" });

    const pkg = await semih.post(`${P()}/works`, {
      typeKey: "submittal-paketi",
      title: "Klima santrali paketi",
      fields: { bolum: "23 73 00", disiplin: "M - Mekanik" },
      toCompanyIds: [ids.HLL],
    });
    expect(pkg.status, JSON.stringify(pkg.body)).toBe(200);
    packageId = pkg.body.id;

    const added = await semih.post(`${P()}/works/${packageId}/items`, { workIds: [itemId] });
    expect(added.status, JSON.stringify(added.body)).toBe(200);
    let detail = (await semih.get(`${P()}/works/${packageId}`)).body;
    expect(detail.build.children.map((x: any) => x.id)).toEqual([itemId]);
    expect((await semih.get(`${P()}/works/${itemId}`)).body.parentWorkId).toBe(packageId);

    const removed = await semih.del(`${P()}/works/${packageId}/items/${itemId}`);
    expect(removed.status, JSON.stringify(removed.body)).toBe(200);
    detail = (await semih.get(`${P()}/works/${packageId}`)).body;
    expect(detail.build.children).toHaveLength(0);
    expect((await semih.get(`${P()}/works/${itemId}`)).body.parentWorkId).toBeNull();
  });

  it("lists the submittal register, exports Excel and exposes the core spec registers", async () => {
    const register = await semih.get(`${P()}/submittals/register`);
    expect(register.status, JSON.stringify(register.body)).toBe(200);
    expect(register.body.find((x: any) => x.id === itemId)).toMatchObject({
      status: "taslak",
      kind: "MOS",
      kindLabel: "Malzeme Onay",
      rev: 0,
      discipline: "M - Mekanik",
      ballInCourt: [],
    });
    const file = await semih.get(`${P()}/submittals/register?format=xlsx`);
    expect(file.status).toBe(200);
    expect(file.raw.headers["content-type"]).toContain("spreadsheetml");
    const table = readXlsx(file.raw.rawPayload);
    expect(table[0]![0]).toBe("Numara");
    expect(table.length).toBeGreaterThan(1);
    expect((await semih.get(`${P()}/docintel/spec-registers`)).status).toBe(200);
    const report = await semih.post(`${P()}/reports/query`, {
      queries: [{ id: "sub", spec: { dataset: "submittals", filters: [], fields: ["number", "title"] } }],
    });
    expect(report.status, JSON.stringify(report.body)).toBe(200);
    expect(report.body.results.sub.some((x: any) => x.number === itemNumber)).toBe(true);
  });

  it("previews and imports a submittal register with packages, trusting valid rows", async () => {
    const items = [
      {
        sectionCode: "08 71 00",
        sectionTitle: "Kapı donanımı",
        type: "MOS",
        discipline: "A",
        description: "Kapı kolu numunesi ve föyü",
        page: 12,
        excerpt: "Yüklenici ... sunacaktır.",
      },
      {
        sectionCode: "08 71 00",
        sectionTitle: "Kapı donanımı",
        type: "Uygulama / Atölye Çizimi",
        discipline: "Mimari",
        description: "Kapı detayları",
        page: 13,
      },
      { sectionCode: "09 30 00", type: "XYZ", discipline: "A", description: "Seramik" },
    ];
    const preview = await semih.post(`${P()}/submittals/import`, { items, packages: "section" });
    expect(preview.status, JSON.stringify(preview.body)).toBe(200);
    expect(preview.body).toMatchObject({ dryRun: true, valid: 2, invalid: 1, created: null });
    expect(preview.body.rows[0]).toMatchObject({
      kind: "MOS - Malzeme Onay",
      discipline: "A - Mimari",
      packageKey: "08 71 00|A - Mimari",
    });
    expect(preview.body.rows[2].problems[0]).toContain("XYZ");
    expect(preview.body.packages).toEqual([
      { key: "08 71 00|A - Mimari", bolum: "08 71 00", discipline: "A - Mimari", count: 2, existingId: null },
    ]);

    const made = await semih.post(`${P()}/submittals/import`, {
      items,
      packages: "section",
      dryRun: false,
      toCompanyIds: [ids.HLL],
    });
    expect(made.status, JSON.stringify(made.body)).toBe(200);
    expect(made.body.created.items).toHaveLength(2);
    expect(made.body.created.packages).toHaveLength(1);
    const pkg = (await semih.get(`${P()}/works/${made.body.created.packages[0]}`)).body;
    expect(pkg.build.children).toHaveLength(2);
    const first = (await semih.get(`${P()}/works/${made.body.created.items[0]}`)).body;
    expect(first).toMatchObject({
      fields: { bolum_kodu: "08 71 00", sayfa: "12", alinti: "Yüklenici ... sunacaktır." },
    });
    const register = (await semih.get(`${P()}/submittals/register`)).body;
    expect(register.some((x: any) => x.id === first.id)).toBe(true);
  });

  it("imports CSV and XLSX rows", async () => {
    const csv = "Bölüm kodu;Bölüm adı;Tür;Disiplin;Açıklama;Sayfa\n09 30 00;Seramik;NUM;A;\"Seramik numunesi; 3 renk\";4\n";
    const c = await semih.post(`${P()}/submittals/import`, { format: "csv", content: csv, packages: "none" });
    expect(c.status, JSON.stringify(c.body)).toBe(200);
    expect(c.body).toMatchObject({ dryRun: true, valid: 1, invalid: 0 });
    expect(c.body.rows[0]).toMatchObject({
      kind: "NUM - Numune",
      discipline: "A - Mimari",
    });
    const xlsx = await writeXlsx([
      {
        name: "Register",
        columns: [{ title: "Section code" }, { title: "Type" }, { title: "Discipline" }, { title: "Description" }, { title: "Page" }],
        rows: [["05 12 00", "UCZ", "S", "Çelik atölye çizimleri", 7]],
      },
    ]);
    const x = await semih.post(`${P()}/submittals/import`, {
      format: "xlsx",
      content: xlsx.toString("base64"),
      packages: "none",
      dryRun: false,
      toCompanyIds: [ids.HLL],
    });
    expect(x.status, JSON.stringify(x.body)).toBe(200);
    expect(x.body.created.items).toHaveLength(1);
    expect(x.body.rows[0]).toMatchObject({ kind: "UCZ - Uygulama / Atölye Çizimi", discipline: "S - Statik" });
  });
});
