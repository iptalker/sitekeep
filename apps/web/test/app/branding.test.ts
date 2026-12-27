/** Нормовед.Среда product branding (DESIGN_TZ_NORMOVED_3 v1.1 §9): no old SiteKeep product mark or name in the UI. */
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const here = path.dirname(fileURLToPath(import.meta.url));
const web = path.resolve(here, "../..");
const read = (rel: string) => readFileSync(path.join(web, rel), "utf8");
const json = (rel: string) => JSON.parse(read(rel)) as Record<string, unknown>;

describe("Нормовед.Среда branding", () => {
  it("uses the Normoved name, mark and favicon in the shell and manifest", () => {
    const html = read("index.html");
    expect(html).toContain("<title>Нормовед.Среда</title>");
    expect(html).toContain("/brand/normoved-favicon.svg");
    expect(html).not.toContain("sitekeep-favicon");
    const manifest = json("public/manifest.webmanifest");
    expect(manifest).toMatchObject({ name: "Нормовед.Среда", short_name: "Нормовед.Среда" });
    expect(read("src/app/brand.ts")).toContain('PRODUCT_NAME = "Нормовед.Среда"');
    expect(read("src/shared/ui/BrandMark.tsx")).toContain("Нормовед.");
    expect(read("src/shared/ui/BrandMark.tsx")).toContain("Среда");
    // The blue H-tile has transparent corners; no white square backing on the dark header.
    expect(read("src/shared/ui/BrandMark.tsx")).not.toContain('<rect width="64" height="64" fill="#ffffff"');
    expect(read("src/shared/ui/BrandMark.tsx")).not.toContain("onDark");
    expect(existsSync(path.join(web, "public/brand/normoved-mark.svg"))).toBe(true);
    expect(existsSync(path.join(web, "public/brand/normoved-favicon.svg"))).toBe(true);
    expect(existsSync(path.join(web, "public/brand/sitekeep-favicon.svg"))).toBe(false);
    expect(existsSync(path.join(web, "public/brand/sitekeep-logo-horizontal.svg"))).toBe(false);
  });

  it("keeps SiteKeep only in the required legal attribution", () => {
    for (const lang of ["en", "ru", "tr"]) {
      const about = json(`src/i18n/locales/${lang}/about.json`);
      expect(String(about.attribution)).toContain("SiteKeep Community");
      expect(String(about.trademark)).toContain("SiteKeep");
      const auth = json(`src/i18n/locales/${lang}/auth.json`);
      expect(String((auth.login as Record<string, unknown>).attribution)).toContain("SiteKeep Community");
      expect(String(about.title)).toContain("Нормовед.Среда");
    }
  });
});
