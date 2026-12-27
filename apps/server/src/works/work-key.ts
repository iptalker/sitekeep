/** Stable Latin keys for user-created work types; the editor no longer asks for a key. */
const TRANSLIT: Record<string, string> = {
  а: "a", б: "b", в: "v", г: "g", д: "d", е: "e", ё: "e", ж: "zh", з: "z", и: "i", й: "y",
  к: "k", л: "l", м: "m", н: "n", о: "o", п: "p", р: "r", с: "s", т: "t", у: "u", ф: "f",
  х: "h", ц: "ts", ч: "ch", ш: "sh", щ: "shch", ъ: "", ы: "y", ь: "", э: "e", ю: "yu", я: "ya",
};

export function workTypeKeyBase(name: string): string {
  const transliterated = [...name.trim().toLowerCase()]
    .map((char) => TRANSLIT[char] ?? char.normalize("NFKD").replace(/\p{M}/gu, ""))
    .join("")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return transliterated.replace(/-+$/g, "").slice(0, 36) || "type";
}

export function nextWorkTypeKey(name: string, used: ReadonlySet<string>): string {
  const base = workTypeKeyBase(name);
  if (!used.has(base)) return base;
  for (let n = 2; ; n++) {
    const key = `${base}-${n}`;
    if (!used.has(key)) return key;
  }
}
