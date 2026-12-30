/**
 * Project set-up wizard (docs/features/PROJECT_SETUP_WIZARD.md): the fixed Russian pipeline template
 * creates a project with its parties, task teams, people, folders, eight empty standard routes and
 * CDE defaults. There is no language or foreign-template choice. Quick create still offers the
 * templates. The interface is Turkish (admin profile).
 */
import { randomUUID } from "node:crypto";
import type { Page } from "@playwright/test";
import { test, expect } from "../support/fixtures";

async function ok<T>(response: { ok(): boolean; status(): number; text(): Promise<string>; json(): Promise<T> }, action: string): Promise<T> {
  if (!response.ok()) throw new Error(`${action} failed (${response.status()}): ${await response.text()}`);
  return response.json();
}

async function next(page: Page) {
  await page.getByRole("dialog", { name: "Yeni Proje" }).getByRole("button", { name: "İleri", exact: true }).click();
}

async function openWizard(page: Page) {
  await page.goto("/home");
  await page.getByRole("button", { name: "Yeni proje" }).click();
  const dialog = page.getByRole("dialog", { name: "Yeni Proje" });
  await expect(dialog).toBeVisible();
  await dialog.getByTestId("new-project-wizard").click();
  return dialog;
}

type Role = { id: string; name: string; kind: string; companyId: string | null; isLead: boolean };

test("set-up wizard: the fixed Russian pipeline template, parties, folder, empty routes and defaults", async ({ page, request }) => {
  test.setTimeout(120_000);
  const s = randomUUID().slice(0, 6);
  const code = `WZ${s}`.toUpperCase();
  const company = async (name: string) => (await ok<{ id: string; name: string }>(await request.post("/api/v1/companies", { data: { name: `${name} ${s}` } }), name)).name;
  const names = {
    designer: await company("Wizard Designer"),
    client: await company("Wizard Client"),
    general_contractor: await company("Wizard Contractor"),
  };
  const personEmail = `wizard-person-${s}@7d-cde.localhost`;
  await ok(await request.post("/api/v1/users", { data: { email: personEmail, name: `Wizard Person ${s}`, password: "Sihirbaz-12345678" } }), "user");

  const dialog = await openWizard(page);

  // 1 Template: only the fixed Russian pipeline template, with no language choice or file upload.
  await expect(dialog.getByRole("radio", { name: /English|Türkçe/ })).toHaveCount(0);
  await expect(dialog.locator('[data-template="pipeline-ru"]')).toHaveClass(/selected/);
  await expect(dialog.getByTestId("setup-template-parts")).toContainText("Проектировщик → Технический заказчик → Генподрядчик");
  await expect(dialog.locator('input[type="file"]')).toHaveCount(0);
  await next(page);

  // 2 Basics.
  await dialog.getByLabel("Proje adı").fill(`Wizard Project ${s}`);
  await dialog.getByLabel("Proje kodu").fill(code);
  await dialog.getByLabel("Başlangıç Tarihi").fill("2026-12-01");
  await dialog.getByLabel("Bitiş Tarihi").fill("2028-06-30");
  await dialog.getByLabel("Konum").fill("Istanbul");
  await next(page);

  // 3 Parties: the three main pipeline companies; the designer's task team leads.
  const labels = { designer: "Проектировщик", client: "Технический заказчик", general_contractor: "Генподрядчик" };
  for (const [slot, label] of Object.entries(labels) as [keyof typeof labels, string][]) {
    await expect(dialog.locator(`[data-slot="${slot}"]`)).toContainText(label);
    await dialog.locator(`[data-slot="${slot}"] select`).selectOption({ label: names[slot] });
  }
  await dialog.locator('[data-slot="designer"]').getByRole("radio").check();
  await next(page);

  // 4 People: an existing user joins the client's party; the pipeline template has no custom roles.
  await expect(dialog.getByTestId("setup-people-after-creation")).toContainText("Proje Ayarları → Üyeler");
  await dialog.getByLabel("E-posta Adresleri").fill(personEmail);
  await dialog.getByRole("button", { name: "Ekle", exact: true }).click();
  const row = dialog.locator(`[data-email="${personEmail}"]`);
  await row.getByLabel(`${personEmail} tarafı`).selectOption("client");
  await next(page);

  // 5 Folders: one added below the development folder.
  await dialog.getByLabel("Altına").selectOption("01-Разработка");
  await dialog.getByLabel("Klasör Adı").fill("Авторский надзор");
  await dialog.getByRole("button", { name: "Klasör Ekle", exact: true }).click();
  await dialog.getByRole("button", { name: "Önizlemeyi Yenile" }).click();
  await expect(dialog.getByTestId("setup-folder-tree")).toContainText("01-Разработка");
  await next(page);

  // 6 Workflows: eight standard routes; all steps start without executors and empty is allowed.
  await expect(dialog.locator(".setup-workflow")).toHaveCount(8);
  await expect(dialog.locator(".setup-workflow").first()).toContainText("Проверка техзаказчиком");
  await next(page);

  // 7 ISO rules: the pipeline template starts with enforcement off.
  await expect(dialog.getByRole("checkbox", { name: "Geçiş Tablosu Uygulansın" })).not.toBeChecked();
  await next(page);

  // 8 Summary: the dry run, then create.
  await expect(dialog.getByText("Her şey uygun. Proje oluşturulabilir.")).toBeVisible();
  await dialog.getByRole("button", { name: "Projeyi Oluştur" }).click();
  const report = dialog.getByTestId("setup-report");
  await expect(report).toBeVisible();
  await report.getByRole("button", { name: "Projeyi Aç" }).click();
  await expect(page).toHaveURL(/\/projects\/[0-9a-f-]+\/files/);
  const pid = /\/projects\/([0-9a-f-]+)\//.exec(page.url())![1]!;

  // What the project got.
  const projects = await ok<{ id: string; code: string }[]>(await request.get("/api/v1/projects"), "projects");
  expect(projects.find((p) => p.id === pid)?.code).toBe(code);
  const project = await ok<{ rootFolderId: string; details?: Record<string, string> }>(await request.get(`/api/v1/projects/${pid}`), "project");
  expect(project.details).toMatchObject({ startDate: "2026-12-01", endDate: "2028-06-30", location: "Istanbul" });
  const root = await ok<{ folders: { id: string; name: string }[] }>(await request.get(`/api/v1/projects/${pid}/folders/${project.rootFolderId}/contents`), "root");
  expect(root.folders.map((f) => f.name).sort()).toEqual(["01-Разработка", "02-Согласование", "03-Опубликовано", "04-Архив"].sort());
  const wip = root.folders.find((f) => f.name === "01-Разработка")!;
  const inWip = await ok<{ folders: { name: string }[] }>(await request.get(`/api/v1/projects/${pid}/folders/${wip.id}/contents`), "wip");
  expect(inWip.folders.map((f) => f.name)).toContain("Авторский надзор");

  const roles = await ok<Role[]>(await request.get(`/api/v1/projects/${pid}/roles`), "roles");
  const companies = await ok<{ id: string; name: string }[]>(await request.get("/api/v1/companies"), "companies");
  const idOf = (name: string) => companies.find((c) => c.name === name)!.id;
  const teams = roles.filter((r) => r.kind === "task_team");
  for (const name of Object.values(names)) expect(teams.some((t) => t.companyId === idOf(name)), name).toBe(true);
  expect(teams.filter((t) => t.isLead).map((t) => t.companyId)).toEqual([idOf(names.designer)]);

  const members = await ok<{ email: string; companyId: string }[]>(await request.get(`/api/v1/projects/${pid}/members`), "members");
  expect(members.find((m) => m.email === personEmail)?.companyId).toBe(idOf(names.client));

  const cde = await ok<{ enforceTransitions: boolean; wipPolicy: string; adminSeesWip: boolean }>(
    await request.get(`/api/v1/projects/${pid}/cde/settings`),
    "cde",
  );
  expect(cde).toMatchObject({ enforceTransitions: false, wipPolicy: "grants", adminSeesWip: true });

  const templates = await ok<{ id: string; name: string; steps: { assignees: unknown[] }[] }[]>(
    await request.get(`/api/v1/projects/${pid}/workflow-templates`),
    "workflows",
  );
  expect(templates).toHaveLength(8);
  for (const t of templates) for (const step of t.steps) expect(step.assignees).toEqual([]);
  const defaultRoute = templates.find((t) => t.name === "Проверка техзаказчиком")!;
  const dict = await ok<{ types: { category: string; defaultWorkflowTemplateId: string | null }[] }>(
    await request.get(`/api/v1/projects/${pid}/document-dictionaries`),
    "dictionaries",
  );
  for (const type of dict.types.filter((t) => t.category === "project")) expect(type.defaultWorkflowTemplateId).toBe(defaultRoute.id);
  const workTypes = await ok<{ key: string; defaultWorkflowTemplateId: string | null }[]>(await request.get(`/api/v1/projects/${pid}/work-types`), "types");
  expect(workTypes.find((t) => t.key === "rfi")?.defaultWorkflowTemplateId).toBe(templates.find((t) => t.name.startsWith("RFI:"))!.id);
  expect(workTypes.find((t) => t.key === "submittal-kalemi")?.defaultWorkflowTemplateId).toBe(
    templates.find((t) => t.name.startsWith("Техническое согласование:"))!.id,
  );
});

test("set-up wizard: the draft survives a reload and can be started over", async ({ page }) => {
  const dialog = await openWizard(page);
  await next(page);
  await dialog.getByLabel("Proje adı").fill("Draft Project");
  await page.reload();
  await page.getByRole("button", { name: "Yeni proje" }).click();
  const again = page.getByRole("dialog", { name: "Yeni Proje" });
  await expect(again.getByText("Yarım kalan kurulumunuz bu tarayıcıdan geri yüklendi.")).toBeVisible();
  await expect(again.getByLabel("Proje adı")).toHaveValue("Draft Project");
  await again.getByRole("button", { name: "Baştan Başla" }).click();
  await expect(again.getByRole("heading", { name: /Adım 1 \/ 8/ })).toBeVisible();
  // Keyboard: the step heading takes the focus, Next is reachable.
  await expect(again.getByRole("heading", { name: /Adım 1 \/ 8/ })).toBeFocused();
});

test("quick create: a template, a name and a code", async ({ page }) => {
  const s = randomUUID().slice(0, 6).toUpperCase();
  await page.goto("/home");
  await page.getByRole("button", { name: "Yeni proje" }).click();
  const dialog = page.getByRole("dialog", { name: "Yeni Proje" });
  await dialog.getByTestId("new-project-quick").click();
  await dialog.getByTestId("new-project-pipeline").uncheck();
  await dialog.getByLabel("Şablon").selectOption("iso19650-temel");
  await dialog.getByLabel("Proje adı").fill(`Quick ${s}`);
  await dialog.getByLabel("Proje kodu").fill(`QC${s}`);
  await dialog.getByRole("button", { name: "Projeyi Oluştur" }).click();
  await expect(page).toHaveURL(/\/projects\/[0-9a-f-]+\/files/);
  await expect(page.getByText("Proje Dosyaları", { exact: true }).first()).toBeVisible();
});
