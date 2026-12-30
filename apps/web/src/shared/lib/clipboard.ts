/**
 * Copies plain text to the clipboard.
 *
 * Browsers on plain HTTP (a LAN installation, for example) have no `navigator.clipboard`.
 * Then, or when the Clipboard API rejects, the selection API copies through a visible input or
 * a temporary textarea. The return value says whether the browser reported a successful copy;
 * a visible input is left selected so the person can still press Ctrl+C.
 */

function selectInput(input: HTMLInputElement, text: string): void {
  try {
    input.focus();
    input.select();
    input.setSelectionRange(0, text.length);
  } catch {
    /* selection is best effort; Ctrl+C can still be used after focus. */
  }
}

function legacyCopy(text: string | null, input: HTMLInputElement | null): boolean {
  if (typeof document === "undefined" || typeof document.execCommand !== "function") return false;
  if (input) {
    if (text !== null) selectInput(input, text);
    try {
      if (document.execCommand("copy")) return true;
    } catch {
      /* try the textarea below */
    }
  }
  if (text === null || !document.body) return false;
  const area = document.createElement("textarea");
  area.value = text;
  area.setAttribute("readonly", "");
  area.style.position = "fixed";
  area.style.top = "-9999px";
  area.style.opacity = "0";
  document.body.appendChild(area);
  try {
    area.focus();
    area.select();
    area.setSelectionRange(0, text.length);
    return document.execCommand("copy");
  } catch {
    return false;
  } finally {
    area.remove();
  }
}

export async function copyText(text: string, visibleInput?: HTMLInputElement | null): Promise<boolean> {
  try {
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* fall back to the selection API */
  }
  if (legacyCopy(text, visibleInput ?? null)) return true;
  // Leave the link selected even when the browser refused the automatic copy.
  if (visibleInput) selectInput(visibleInput, text);
  return false;
}
