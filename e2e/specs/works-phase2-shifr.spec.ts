import { test, expect, runState } from "../support/fixtures";

async function wipFolder(request: import("@playwright/test").APIRequestContext) {
  const { project } = await runState();
  const res = await request.get(`/api/v1/projects/${project.id}/folders/${project.rootFolderId}/contents`);
  expect(res.ok()).toBe(true);
  const contents = (await res.json()) as { folders: { id: string; state: string | null }[] };
  return { project, wipId: contents.folders.find((f) => f.state === "wip")!.id };
}

test("phase 2 core: a free-form shifr is entered at upload and creates its dictionary entry", async ({ page }) => {
  const { project, wipId } = await wipFolder(page.request);
  const name = `free-shifr-${Date.now().toString(36)}.txt`;
  await page.goto(`/projects/${project.id}/files/${wipId}`);
  await page.locator(".docs-toolbar input[type=file]").setInputFiles({
    name,
    mimeType: "text/plain",
    buffer: Buffer.from("Free-form shifr"),
  });

  const upload = page.getByRole("dialog", { name: /Yükle/ });
  const classification = upload.getByTestId("upload-classification");
  await expect(classification).toBeVisible();
  await classification.getByLabel("Kategori").selectOption("project");
  await classification.getByLabel("Belge türü").selectOption({ label: "Том" });
  const shifr = classification.getByLabel("Proje kodu");
  await shifr.fill("123-456-78/90-КЖ");
  await expect(classification.getByLabel("Disiplin / marka")).not.toHaveValue("");
  await upload.getByRole("button", { name: "1 Dosyayı Yükle" }).click();
  await expect(upload.getByText(/Yüklendi · V1/)).toBeVisible();
  await upload.locator(".dialog-actions").getByRole("button", { name: "Kapat" }).click();

  const contents = (await (await page.request.get(`/api/v1/projects/${project.id}/folders/${wipId}/contents`)).json()) as {
    files: { id: string; name: string }[];
  };
  const file = contents.files.find((f) => f.name === name);
  expect(file).toBeTruthy();
  const detail = (await (await page.request.get(`/api/v1/projects/${project.id}/files/${file!.id}`)).json()) as {
    documentCode: string | null;
    classification: { shifrId: string | null; disciplineId: string | null };
  };
  expect(detail.documentCode).toBe("123-456-78/90-КЖ");
  expect(detail.classification.shifrId).toBeTruthy();
  expect(detail.classification.disciplineId).toBeTruthy();
  const dictionaries = (await (await page.request.get(`/api/v1/projects/${project.id}/document-dictionaries`)).json()) as {
    shifrs: { code: string }[];
  };
  expect(dictionaries.shifrs.some((s) => s.code === "123-456-78/90")).toBe(true);

  // Correct the shifr from the file drawer: the editor can change it and the code is recalculated.
  await page.getByText(name, { exact: true }).click();
  const drawer = page.locator("aside.drawer");
  await expect(drawer).toBeVisible();
  await drawer.getByRole("button", { name: "Sınıflandırmayı değiştir" }).click();
  const classificationDialog = page.getByRole("dialog", { name: "Belge sınıflandırması" });
  await classificationDialog.getByLabel("Proje kodu").fill("NEW-001-КЖ");
  await classificationDialog.getByRole("button", { name: "Kaydet", exact: true }).click();
  const corrected = (await (await page.request.get(`/api/v1/projects/${project.id}/files/${file!.id}`)).json()) as {
    documentCode: string | null;
  };
  expect(corrected.documentCode).toBe("NEW-001-КЖ");
});

test("phase 2 core: the submittal register, its import dialog and package items work without Manage", async ({ page }) => {
  const { project } = await runState();
  const suffix = Date.now().toString(36);
  const title = `E2E submittal ${suffix}`;
  const item = await page.request.post(`/api/v1/projects/${project.id}/works`, {
    data: {
      typeKey: "submittal-kalemi",
      title,
      fields: {
        bolum_kodu: "23 73 00",
        bolum_adi: "Klima santralleri",
        tur: "MOS - Malzeme Onay",
        disiplin: "M - Mekanik",
      },
    },
  });
  expect(item.ok(), await item.text()).toBe(true);
  const itemId = ((await item.json()) as { id: string }).id;

  await page.goto(`/projects/${project.id}/works?bolum=teknik-onaylar&hizli=register`);
  await expect(page.getByText("Teknik Onay Listesi").first()).toBeVisible();
  await expect(page.getByRole("link", { name: title })).toBeVisible();
  await expect(page.locator('a[href*="/submittals/register?format=xlsx"]')).toBeVisible();

  // Import a CSV row through the core dialog.
  const csv = "Section code;Type;Discipline;Description;Page\n05 12 00;UCZ;S;İçe aktarılan çelik çizimi;7\n";
  await page.getByRole("button", { name: "İçe Aktar" }).click();
  const importDialog = page.getByRole("dialog", { name: "Teknik onay listesini içe aktar" });
  await importDialog.locator('input[type="file"]').setInputFiles({
    name: "submittals.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(csv),
  });
  await expect(importDialog.getByText("Hazır satır: 1")).toBeVisible();
  await importDialog.getByRole("button", { name: "İçe Aktar" }).click();
  await expect(page.getByRole("link", { name: "İçe aktarılan çelik çizimi" })).toBeVisible();

  const pkg = await page.request.post(`/api/v1/projects/${project.id}/works`, {
    data: {
      typeKey: "submittal-paketi",
      title: `E2E package ${suffix}`,
      fields: { bolum: "23 73 00", disiplin: "M - Mekanik" },
    },
  });
  expect(pkg.ok(), await pkg.text()).toBe(true);
  const pkgId = ((await pkg.json()) as { id: string }).id;
  const added = await page.request.post(`/api/v1/projects/${project.id}/works/${pkgId}/items`, { data: { workIds: [itemId] } });
  expect(added.ok(), await added.text()).toBe(true);

  await page.goto(`/projects/${project.id}/works/${pkgId}`);
  await expect(page.getByRole("heading", { name: "Paket kalemleri", exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: new RegExp(title) })).toBeVisible();
});
