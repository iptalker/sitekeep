import { test, expect, runState } from "../support/fixtures";

test("phase 1 core: RFI register, meeting box, letters and the + New cards work without Manage", async ({ page }) => {
  const { project } = await runState();
  const modules = await page.request.put(`/api/v1/projects/${project.id}/modules`, {
    data: { modules: { rfi: true, correspondence: true, meetings: true } },
  });
  expect(modules.ok(), await modules.text()).toBe(true);

  const suffix = Date.now().toString(36);
  const rfiTitle = `E2E RFI ${suffix}`;
  const rfi = await page.request.post(`/api/v1/projects/${project.id}/works`, {
    data: {
      typeKey: "rfi",
      title: rfiTitle,
      fields: {
        soru: "Kolon ölçüsü nedir?",
        kategori: "Tasarım Koordinasyonu",
        disiplin: "M - Mekanik",
        oncelik: "Normal",
        maliyet_etkisi: "Yok",
        takvim_etkisi: "Yok",
      },
    },
  });
  expect(rfi.ok(), await rfi.text()).toBe(true);
  const rfiId = ((await rfi.json()) as { id: string }).id;
  const opened = await page.request.patch(`/api/v1/projects/${project.id}/works/${rfiId}`, {
    data: { status: "acik", fields: { resmi_cevap: "Resmi cevap" } },
  });
  expect(opened.ok(), await opened.text()).toBe(true);

  const meetingTitle = `E2E toplantı ${suffix}`;
  const meeting = await page.request.post(`/api/v1/projects/${project.id}/works`, {
    data: { typeKey: "toplanti", title: meetingTitle, fields: { tur: "Koordinasyon", tarih: "2026-11-30" } },
  });
  expect(meeting.ok(), await meeting.text()).toBe(true);
  const meetingId = ((await meeting.json()) as { id: string }).id;
  const savedMeeting = await page.request.put(`/api/v1/projects/${project.id}/works/${meetingId}/meeting`, {
    data: {
      attendees: [{ name: "Ali Veli", companyText: "Dış danışman", present: true }],
      agenda: [{ text: "Gündem maddesi" }],
    },
  });
  expect(savedMeeting.ok(), await savedMeeting.text()).toBe(true);
  const savedMinutes = await page.request.put(`/api/v1/projects/${project.id}/works/${meetingId}/minutes`, {
    data: { items: [{ konu: "Görev maddesi", karar: "Yapılacak", termin: "2026-12-31" }] },
  });
  expect(savedMinutes.ok(), await savedMinutes.text()).toBe(true);

  const letterTitle = `E2E gelen yazı ${suffix}`;
  const letter = await page.request.post(`/api/v1/projects/${project.id}/works`, {
    data: { typeKey: "gelen-yazi", title: letterTitle, fields: { konu: "Gelen yazı" } },
  });
  expect(letter.ok(), await letter.text()).toBe(true);

  await page.goto(`/projects/${project.id}/works`);
  await expect(page.getByRole("heading", { name: "Tüm İşler" })).toBeVisible();
  const views = page.getByRole("complementary", { name: "Görünümler" });
  await expect(views.getByRole("link", { name: "Yazışmalar" })).toBeVisible();
  await expect(views.getByRole("link", { name: "Bilgi Talepleri" })).toBeVisible();

  await page.getByRole("button", { name: "+ Yeni" }).click();
  const dialog = page.getByRole("dialog", { name: "Ne Yapmak İstiyorsunuz?" });
  await expect(dialog.getByText("Bilgi Talebi", { exact: true })).toBeVisible();
  await expect(dialog.getByText("Toplantı", { exact: true })).toBeVisible();
  await expect(dialog.getByText("Gelen Yazı", { exact: true })).toBeVisible();
  await expect(dialog.getByText("Giden Yazı", { exact: true })).toBeVisible();

  await page.goto(`/projects/${project.id}/works?bolum=bilgi-talepleri&hizli=rfi-log`);
  await expect(page.getByText("Bilgi Talebi Listesi").first()).toBeVisible();
  await expect(page.getByRole("link", { name: rfiTitle })).toBeVisible();
  await expect(page.locator('a[href*="/rfis/log?format=xlsx"]')).toBeVisible();

  await page.goto(`/projects/${project.id}/works/${meetingId}`);
  await expect(page.getByRole("heading", { name: "Toplantı", exact: true })).toBeVisible();
  await expect(page.getByText("Ali Veli").first()).toBeVisible();
  await expect
    .poll(() => page.locator("input").evaluateAll((els) => els.map((el) => (el as HTMLInputElement).value)))
    .toContain("Gündem maddesi");
  await expect
    .poll(() => page.locator("input").evaluateAll((els) => els.map((el) => (el as HTMLInputElement).value)))
    .toContain("Görev maddesi");
  await expect(page.getByRole("link", { name: /Görev maddesi/ })).toBeVisible();

  await page.goto(`/projects/${project.id}/works?bolum=yazismalar`);
  await expect(page.getByRole("row").filter({ hasText: letterTitle })).toBeVisible();
});
