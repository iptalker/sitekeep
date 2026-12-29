import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { PDFDocument } from "pdf-lib";
import { buildApp } from "../../src/app/build-app.js";
import { hashPassword } from "../../src/core/security/auth.js";
import { openDb, type DbHandle } from "../../src/db/index.js";
import { users } from "../../src/db/schema.js";
import { JobQueue } from "../../src/jobs/queue.js";
import { LocalStorage } from "../../src/core/platform/storage.js";
import { readXlsx } from "../../src/core/formats/xlsx.js";

const PW = "Sifre-1234567";
let handle: DbHandle;
let app: FastifyInstance;
let dataDir: string;

beforeAll(async () => {
  dataDir = mkdtempSync(path.join(os.tmpdir(), "sitekeep-phase1-"));
  handle = await openDb("memory://");
  const storage = new LocalStorage(path.join(dataDir, "storage"));
  app = await buildApp({ db: handle.db, storage, jobs: new JobQueue(handle.db, storage), secretKey: Buffer.alloc(32, 3) });
  await handle.db.insert(users).values({ email: "admin@phase1.test", name: "Admin", passwordHash: await hashPassword(PW), isAdmin: true });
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
  };
}
type Client = ReturnType<typeof api>;

const RFI_FIELDS = {
  soru: "Kolon ölçüsü nedir?",
  kategori: "Tasarım Koordinasyonu",
  disiplin: "M - Mekanik",
  oncelik: "Normal",
  maliyet_etkisi: "Yok",
  takvim_etkisi: "Var",
};

describe("phase 1 in the Community core: RFI log, meetings, letters", () => {
  let admin: Client, semih: Client, aytug: Client, murat: Client;
  const ids: Record<string, string> = {};
  let pid: string;
  let draftId: string;
  let openId: string;
  let meetingId: string;
  let incomingId: string;
  const P = () => `/projects/${pid}`;

  it("sets up a project without Mindset/Manage switches for RFI, meetings and letters", async () => {
    admin = api(await login("admin@phase1.test"));
    for (const c of ["CNS", "HLL", "ZRT", "DIS"]) ids[c] = (await admin.post("/companies", { name: c })).body.id;
    pid = (await admin.post("/projects", { code: "PAS", name: "Phase 1" })).body.id;
    for (const [key, company] of [
      ["semih", "CNS"],
      ["aytug", "HLL"],
      ["zeynep", "ZRT"],
      ["murat", "DIS"],
    ] as const) {
      ids[key] = (await admin.post("/users", { email: `${key}@phase1.test`, name: key, password: PW, companyId: ids[company] })).body.id;
      expect((await admin.post(`${P()}/members`, { email: `${key}@phase1.test` })).status).toBe(200);
    }
    semih = api(await login("semih@phase1.test"));
    aytug = api(await login("aytug@phase1.test"));
    murat = api(await login("murat@phase1.test"));
    const modules = await admin.put(`${P()}/modules`, { modules: { rfi: true, correspondence: true, meetings: true } });
    expect(modules.status, JSON.stringify(modules.body)).toBe(200);
  });

  it("lists RFI drafts and open RFIs in the register, hides other companies' drafts and exports Excel", async () => {
    const draft = await semih.post(`${P()}/works`, {
      typeKey: "rfi",
      title: "Taslak RFI",
      fields: RFI_FIELDS,
      toCompanyIds: [ids.HLL],
    });
    expect(draft.status, JSON.stringify(draft.body)).toBe(200);
    draftId = draft.body.id;
    const opened = await semih.post(`${P()}/works`, {
      typeKey: "rfi",
      title: "Açık RFI",
      fields: RFI_FIELDS,
      toCompanyIds: [ids.HLL],
      dueDate: "2020-01-01",
    });
    expect(opened.status, JSON.stringify(opened.body)).toBe(200);
    openId = opened.body.id;
    expect((await semih.patch(`${P()}/works/${openId}`, { status: "acik" })).status).toBe(200);

    const log = (await semih.get(`${P()}/rfis/log`)).body;
    expect(log.find((x: any) => x.id === draftId)).toMatchObject({
      title: "Taslak RFI",
      status: "taslak",
      discipline: "M - Mekanik",
      priority: "Normal",
      from: "CNS",
      to: ["HLL"],
      daysOpen: null,
      overdue: false,
    });
    expect(log.find((x: any) => x.id === openId)).toMatchObject({
      status: "acik",
      ballInCourt: ["HLL"],
      overdue: true,
    });
    // Another company does not see the draft, even though it is a recipient.
    expect((await aytug.get(`${P()}/rfis/log`)).body.some((x: any) => x.id === draftId)).toBe(false);
    expect((await murat.get(`${P()}/rfis/log`)).body).toHaveLength(0);

    // The official answer comes from the revision/field, and closing keeps the response in the register.
    expect(
      (
        await semih.patch(`${P()}/works/${openId}`, {
          fields: { resmi_cevap: "Kolon 60x60 olacak." },
          status: "kapandi",
        })
      ).status,
    ).toBe(200);
    const closed = (await semih.get(`${P()}/rfis/log`)).body.find((x: any) => x.id === openId);
    expect(closed).toMatchObject({ status: "kapandi", closed: true, response: "Kolon 60x60 olacak." });

    const file = await semih.get(`${P()}/rfis/log?format=xlsx`);
    expect(file.status).toBe(200);
    expect(file.raw.headers["content-type"]).toContain("spreadsheetml");
    const table = readXlsx(file.raw.rawPayload);
    expect(table[0]![0]).toBe("Numara");
    expect(table.length).toBe(log.length + 1);
    expect(table.some((r) => r.includes(openId ? opened.body.number : ""))).toBe(true);
  });

  it("sends an RFI through a core workflow route and shows it in the assignee's tasks", async () => {
    const tpl = await admin.post(`${P()}/workflow-templates`, {
      kind: "rfi",
      name: "RFI: HLL",
      steps: [
        {
          name: "HLL",
          assignees: [{ type: "company", id: ids.HLL }],
          rule: "any",
          days: 3,
          outcomes: ["reviewed", "revise_resubmit"],
        },
      ],
    });
    expect(tpl.status, JSON.stringify(tpl.body)).toBe(200);
    const rfiType = (await admin.get(`${P()}/work-types`)).body.find((t: any) => t.key === "rfi");
    expect((await admin.put(`${P()}/work-types/${rfiType.id}`, { defaultWorkflowTemplateId: tpl.body.id })).status).toBe(200);

    const created = await semih.post(`${P()}/works`, {
      typeKey: "rfi",
      title: "Маршрутный RFI",
      fields: RFI_FIELDS,
      toCompanyIds: [ids.HLL],
    });
    expect(created.status, JSON.stringify(created.body)).toBe(200);
    const id = created.body.id;
    const submitted = await semih.post(`${P()}/works/${id}/submit`, { comment: "Нужен ответ" });
    expect(submitted.status, JSON.stringify(submitted.body)).toBe(200);
    const tasks = (await aytug.get("/my-tasks")).body;
    expect(tasks.find((x: any) => x.subjectId === id)).toMatchObject({ kind: "rfi", code: created.body.number });
    expect((await aytug.get(`${P()}/works/${id}`)).body.build.ballInCourt).toEqual([ids.HLL]);

    const answered = await aytug.post(`${P()}/works/${id}/respond`, {
      outcome: "reviewed",
      response: "Официальный ответ: колон 70x70.",
    });
    expect(answered.status, JSON.stringify(answered.body)).toBe(200);
    const detail = (await semih.get(`${P()}/works/${id}`)).body;
    expect(detail).toMatchObject({ status: "cevaplandi", build: { officialResponse: "Официальный ответ: колон 70x70." } });
    expect((await semih.patch(`${P()}/works/${id}`, { status: "kapandi" })).status).toBe(200);
    expect((await semih.get(`${P()}/rfis/log`)).body.find((x: any) => x.id === id)).toMatchObject({
      status: "kapandi",
      closed: true,
      response: "Официальный ответ: колон 70x70.",
    });
  });

  it("creates incoming and outgoing letters and a reply chain without Manage", async () => {
    const incoming = await semih.post(`${P()}/works`, {
      typeKey: "gelen-yazi",
      title: "Gelen resmi yazı",
      fields: { konu: "Uygulama talebi" },
      fromCompanyId: ids.CNS,
      toCompanyIds: [ids.HLL],
    });
    expect(incoming.status, JSON.stringify(incoming.body)).toBe(200);
    incomingId = incoming.body.id;
    expect(incoming.body).toMatchObject({ category: "correspondence", fromCompanyId: ids.CNS, toCompanyIds: [ids.HLL] });
    expect(incoming.body.number).toBeTruthy();
    expect(incoming.body.number).toMatch(/^\d{4}-0001$/);
    expect((await aytug.get(`${P()}/works/${incomingId}`)).status).toBe(200);

    const reply = await aytug.post(`${P()}/works/${incomingId}/reply`, { title: "Cevap yazısı" });
    expect(reply.status, JSON.stringify(reply.body)).toBe(200);
    expect(reply.body).toMatchObject({ category: "correspondence", title: "Cevap yazısı" });
    expect(reply.body.number).toMatch(/^\d{4}-0001$/);

    const outgoing = await semih.post(`${P()}/works`, {
      typeKey: "giden-yazi",
      title: "Giden resmi yazı",
      fields: { konu: "Bilgilendirme" },
      toCompanyIds: [ids.HLL],
    });
    expect(outgoing.status, JSON.stringify(outgoing.body)).toBe(200);
    expect(outgoing.body).toMatchObject({ category: "correspondence", status: "taslak" });
    expect(outgoing.body.number).toMatch(/^\d{4}-0002$/);
    const list = (await aytug.get(`${P()}/works?category=correspondence`)).body;
    expect(list.map((x: any) => x.id)).toEqual(expect.arrayContaining([incomingId, reply.body.id]));
    expect((await aytug.get(`${P()}/works/${incomingId}/thread`)).status).toBe(200);
  });

  it("keeps meeting attendees, minutes, actions, carried actions and the minutes PDF", async () => {
    const m = await semih.post(`${P()}/works`, {
      typeKey: "toplanti",
      title: "Haftalık koordinasyon",
      fields: { tur: "Koordinasyon", tarih: "2026-10-12", saat: "10:00", yer: "Şantiye ofisi" },
      toCompanyIds: [ids.HLL, ids.ZRT],
    });
    expect(m.status, JSON.stringify(m.body)).toBe(200);
    meetingId = m.body.id;
    expect(m.body.status).toBe("planlandi");

    const save = await semih.put(`${P()}/works/${meetingId}/meeting`, {
      attendees: [
        { userId: ids.semih, companyId: ids.CNS, present: true },
        { name: "Ali Veli", companyText: "Tasarım ofisi", present: true },
      ],
      agenda: [{ text: "İş programı" }, { text: "Kalıp çizimleri" }],
    });
    expect(save.status, JSON.stringify(save.body)).toBe(200);
    expect((await semih.put(`${P()}/works/${meetingId}/meeting`, { attendees: [{ present: true }] })).status).toBe(400);

    const min = await semih.put(`${P()}/works/${meetingId}/minutes`, {
      items: [
        { konu: "İş programı", karar: "Program onaylandı" },
        { konu: "Kalıp çizimi revizyonu", karar: "Revize edilecek", sorumluUserId: ids.aytug, termin: "2026-10-20" },
        { konu: "İSG eğitimi", sorumluCompanyId: ids.ZRT, termin: "2026-10-25" },
      ],
      notes: "Bir sonraki toplantı pazartesi.",
    });
    expect(min.status, JSON.stringify(min.body)).toBe(200);
    expect(min.body).toMatchObject({ created: 2, updated: 0 });
    let d = (await semih.get(`${P()}/works/${meetingId}`)).body;
    expect(d.status).toBe("yapildi");
    expect(d.build.children).toHaveLength(2);
    expect(d.build.children.every((c: any) => c.typeKey === "aksiyon" && c.status === "acik")).toBe(true);
    const items = d.build.meeting.minutes.items;
    expect(items[0].actionWorkId).toBeNull();
    const actionId = items[1].actionWorkId;
    expect(items[2].actionWorkId).toBeTruthy();
    expect(items[0].konu).toBe("İş programı");

    // Saving again updates the same actions instead of creating duplicates.
    const again = await semih.put(`${P()}/works/${meetingId}/minutes`, {
      items: items.map((i: any) => ({ ...i, termin: i.termin ?? null })),
    });
    expect(again.status, JSON.stringify(again.body)).toBe(200);
    expect(again.body).toMatchObject({ created: 0, updated: 2 });

    const action = (await aytug.get(`${P()}/works/${actionId}`)).body;
    expect(action).toMatchObject({
      assigneeUserId: ids.aytug,
      dueDate: "2026-10-20",
      parentWorkId: meetingId,
      build: { parent: { id: meetingId } },
    });
    expect((await aytug.patch(`${P()}/works/${actionId}`, { status: "kapandi" })).status).toBe(200);

    // Existing meetings, actions and the minutes PDF remain readable while the module is off.
    expect((await admin.put(`${P()}/modules`, { modules: { meetings: false } })).status).toBe(200);
    try {
      expect((await semih.get(`${P()}/works/${meetingId}`)).status).toBe(200);
      expect((await aytug.get(`${P()}/works/${actionId}`)).status).toBe(200);
      const pdf = await semih.get(`${P()}/works/${meetingId}/minutes.pdf`);
      expect(pdf.status).toBe(200);
      expect(pdf.raw.headers["content-type"]).toBe("application/pdf");
      const doc = await PDFDocument.load(pdf.raw.rawPayload);
      expect(doc.getPageCount()).toBeGreaterThanOrEqual(1);
      expect(doc.getTitle()).toContain("tutanağı");

      // A new action line is refused and changes nothing; editing an existing action and adding a
      // plain line still works.
      const refused = await semih.put(`${P()}/works/${meetingId}/minutes`, {
        items: [
          ...items.map((i: any) => ({ ...i, termin: i.termin ?? null })),
          { konu: "Yeni eylem", sorumluCompanyId: ids.ZRT, termin: "2026-11-16" },
        ],
      });
      expect(refused.status).toBe(403);
      expect(refused.body.error).toBe("module_disabled");
      expect((await semih.get(`${P()}/works/${meetingId}`)).body.build.children).toHaveLength(2);
      const edit = await semih.put(`${P()}/works/${meetingId}/minutes`, {
        items: [{ ...items[1], konu: "Kalıp (revize)", termin: "2026-10-21" }, { konu: "Bilgi notu", karar: "Not alındı" }],
      });
      expect(edit.status, JSON.stringify(edit.body)).toBe(200);
      expect(edit.body).toMatchObject({ created: 0, updated: 1 });
      expect((await semih.post(`${P()}/works/${meetingId}/next-meeting`, {})).status).toBe(403);
    } finally {
      expect((await admin.put(`${P()}/modules`, { modules: { meetings: true } })).status).toBe(200);
    }

    const next = await semih.post(`${P()}/works/${meetingId}/next-meeting`, {});
    expect(next.status, JSON.stringify(next.body)).toBe(200);
    const n = (await semih.get(`${P()}/works/${next.body.id}`)).body;
    expect(n.fields.tarih).toBe("2026-10-19");
    expect(n.build.carried).toHaveLength(1);
    expect(n.build.carried[0].title).toBe("İSG eğitimi");
    expect(n.build.meeting.agenda[0].text).toContain("devreden");
    expect(n.build.meeting.attendees).toHaveLength(2);
    expect((await semih.post(`${P()}/works/${meetingId}/next-meeting`, {})).status).toBe(409);
    expect((await semih.get(`${P()}/works/${next.body.id}/minutes.pdf`)).status).toBe(200);
  });
});
