import { describe, expect, it } from "vitest";
import { isShifrText, normalizeShifrText, splitShifrDiscipline } from "../src/index.js";

describe("free-form document codes (shifr)", () => {
  it("accepts GOST-like designations with letters, digits and separators", () => {
    expect(isShifrText("XXX-XXX-XX/XXX-КЖ")).toBe(true);
    expect(isShifrText("123-456-78/90-КР")).toBe(true);
    expect(isShifrText("КЖ1")).toBe(true);
    expect(isShifrText("")).toBe(false);
    expect(isShifrText("   ")).toBe(false);
    expect(isShifrText("<>")).toBe(false);
    expect(normalizeShifrText("  АБВ-123   /  КЖ  ")).toBe("АБВ-123 / КЖ");
  });

  it("splits a known volume mark from the full designation", () => {
    expect(splitShifrDiscipline("XXX-XXX-XX/XXX-КЖ", ["АР", "КЖ", "КР"])).toEqual({
      shifr: "XXX-XXX-XX/XXX",
      disciplineCode: "КЖ",
    });
    expect(splitShifrDiscipline("123-456-КР", ["КР"])).toEqual({ shifr: "123-456", disciplineCode: "КР" });
    expect(splitShifrDiscipline("123-456", ["КР"])).toEqual({ shifr: "123-456", disciplineCode: null });
  });
});
