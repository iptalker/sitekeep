import { describe, expect, it } from "vitest";
import type { WorkerPage } from "../../src/docintel/pdf-worker.js";
import { analyzePage, readLabel } from "../../src/docintel/antet.js";

const item = (s: string, x: number, y: number, w: number, h = 9) => ({ s, x, y, w, h, hz: true });

function russianStampPage(): WorkerPage {
  return {
    n: 1,
    width: 1191,
    height: 842,
    items: [
      item("ХКН-12/26-МНЖ-АР", 956, 691, 101),
      item("Стадия", 1043, 753, 26),
      item("Лист", 1090, 753, 18),
      item("Листов", 1135, 753, 26),
      item("РД", 1049, 776, 13),
      item("1", 1096, 776, 4),
      item("4", 1145, 776, 6),
      item("План АР", 915, 811, 40),
      item("Дата", 812, 739, 20),
    ],
  };
}

describe("Russian GOST title block", () => {
  it("folds Cyrillic labels and recognises the Russian field names", () => {
    expect(readLabel("Стадия")).toMatchObject({ key: "status", inline: null });
    expect(readLabel("Лист")).toMatchObject({ key: "sheetNo", inline: null });
    expect(readLabel("Разраб.")).toMatchObject({ key: "drawnBy", inline: null });
    expect(readLabel("Шифр")).toMatchObject({ key: "projectNo", inline: null });
  });

  it("reads the stage, sheet number and Cyrillic designation from the stamp", () => {
    const antet = analyzePage(russianStampPage(), 1, "ru");
    expect(antet.kind).toBe("drawing");
    expect(antet.region).not.toBeNull();
    expect(antet.fields).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ key: "docNo", value: "ХКН-12/26-МНЖ-АР" }),
        expect.objectContaining({ key: "status", value: "РД" }),
        expect.objectContaining({ key: "sheetNo", value: "1" }),
      ]),
    );
    expect(antet.codes).toContain("ХКН-12/26-МНЖ-АР");
    expect(antet.note).toBeUndefined();
  });
});
