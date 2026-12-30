import { describe, expect, it } from "vitest";
import setup from "../../src/i18n/locales/ru/projects.json";
import shell from "../../src/i18n/locales/ru/shell.json";
import onboarding from "../../src/i18n/locales/ru/onboarding.json";
import cde from "../../src/i18n/locales/ru/cde.json";

function strings(value: unknown): string[] {
  if (typeof value === "string") return [value];
  if (!value || typeof value !== "object") return [];
  return Object.values(value as Record<string, unknown>).flatMap(strings);
}

describe("Russian menu and onboarding wording", () => {
  it("names the tasks section and its all-items view consistently", () => {
    expect(shell.nav.items.isler).toBe("Задачи");
    expect(shell.nav.hubViews.tum).toBe("Все задачи");
    expect(onboarding.tour.steps.modules.works.title).toBe("Задачи");
    expect(onboarding.pageTour.works.title).toBe("Задачи");
    expect(onboarding.help.pages.works.title).toBe("Задачи");
    expect(onboarding.help.glossary.is.text).toContain("раздела «Задачи»");
  });

  it("keeps the project set-up wizard free of ISO and Enterprise jargon", () => {
    expect(strings(setup.setup).join("\n")).not.toMatch(/ISO|Enterprise/);
    expect(strings(setup.gettingStarted).join("\n")).not.toMatch(/ISO|Enterprise/);
  });

  it("describes the project plan without ISO", () => {
    expect(cde.deliveryPlan.description).not.toContain("ISO");
  });

  it("has help and a page tour under the current names of the two core menu pages", () => {
    expect(onboarding.pageTour.worksSchedule.title).toBe(shell.projectNav.items.worksSchedule);
    expect(onboarding.help.pages["works-schedule"].title).toBe(shell.projectNav.items.worksSchedule);
    expect(onboarding.pageTour.documentDictionaries.title).toBe(shell.projectNav.items.documentDictionaries);
    expect(onboarding.help.pages["document-dictionaries"].title).toBe(shell.projectNav.items.documentDictionaries);
  });

  it("explains the optional responsible party and that people and settings can be changed later", () => {
    expect(setup.setup.parties.teamsHint).toContain("необязательно");
    expect(setup.setup.parties.teamsHint).toContain("не меняет");
    expect(setup.setup.people.afterCreation).toContain("Настройки проекта");
    expect(setup.setup.people.afterCreation).toContain("Участники");
    expect(setup.setup.leads.people).toContain("позже");
  });
});
