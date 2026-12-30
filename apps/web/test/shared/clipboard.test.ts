import { afterEach, describe, expect, it, vi } from "vitest";
import { copyText } from "../../src/shared/lib/clipboard";

afterEach(() => vi.unstubAllGlobals());

function fakeInput() {
  return { focus: vi.fn(), select: vi.fn(), setSelectionRange: vi.fn() };
}

function fakeTextarea() {
  return {
    value: "",
    style: { position: "", top: "", opacity: "" },
    setAttribute: vi.fn(),
    focus: vi.fn(),
    select: vi.fn(),
    setSelectionRange: vi.fn(),
    remove: vi.fn(),
  };
}

describe("copyText", () => {
  it("uses the Clipboard API when it is available", async () => {
    const writeText = vi.fn(async () => undefined);
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    expect(await copyText("https://example.test/invite")).toBe(true);
    expect(writeText).toHaveBeenCalledWith("https://example.test/invite");
  });

  it("copies from the selected invitation input when the browser has no Clipboard API", async () => {
    const input = fakeInput();
    const execCommand = vi.fn(() => true);
    vi.stubGlobal("navigator", {});
    vi.stubGlobal("document", { execCommand, body: { appendChild: vi.fn() }, createElement: vi.fn() });
    expect(await copyText("https://example.test/invite", input as unknown as HTMLInputElement)).toBe(true);
    expect(input.focus).toHaveBeenCalled();
    expect(input.select).toHaveBeenCalled();
    expect(input.setSelectionRange).toHaveBeenCalledWith(0, "https://example.test/invite".length);
    expect(execCommand).toHaveBeenCalledWith("copy");
  });

  it("falls back after a Clipboard API failure to a temporary textarea", async () => {
    const input = fakeInput();
    const area = fakeTextarea();
    const execCommand = vi.fn().mockReturnValueOnce(false).mockReturnValueOnce(true);
    vi.stubGlobal("navigator", { clipboard: { writeText: vi.fn(async () => Promise.reject(new Error("denied"))) } });
    vi.stubGlobal("document", { execCommand, body: { appendChild: vi.fn() }, createElement: vi.fn(() => area) });
    expect(await copyText("https://example.test/invite", input as unknown as HTMLInputElement)).toBe(true);
    expect(execCommand).toHaveBeenCalledTimes(2);
    expect(area.value).toBe("https://example.test/invite");
    expect(area.remove).toHaveBeenCalled();
  });

  it("leaves the link selected and reports a failure when the browser refuses every copy", async () => {
    const input = fakeInput();
    vi.stubGlobal("navigator", {});
    vi.stubGlobal("document", {
      execCommand: vi.fn(() => false),
      body: { appendChild: vi.fn() },
      createElement: vi.fn(() => fakeTextarea()),
    });
    expect(await copyText("https://example.test/invite", input as unknown as HTMLInputElement)).toBe(false);
    expect(input.select).toHaveBeenCalledTimes(2);
  });
});
