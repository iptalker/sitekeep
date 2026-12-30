import { describe, expect, it } from "vitest";
import type { DocumentDictionaryItemDto, SuggestFileResultDto } from "@sitekeep/shared";
import { shifrCandidates, shifrSuggestion } from "../../src/features/documents/components/UploadDialog";

const discipline = (id: string, code: string, name = code): DocumentDictionaryItemDto => ({
  id,
  projectId: "p",
  kind: "discipline",
  category: null,
  code,
  name,
  position: 0,
  defaultWorkflowTemplateId: null,
});

function info(fields: { key: string; value: string }[], codes: string[]): SuggestFileResultDto {
  return {
    name: "drawing.pdf",
    size: 10,
    ok: true,
    antet: {
      page: 1,
      pageCount: 1,
      pageSize: { width: 100, height: 100 },
      region: null,
      fields: fields.map((f) => ({ key: f.key, label: f.key, value: f.value, confidence: 0.9, source: "label", page: 1 })),
      pairs: [],
      revisionTable: [],
      codes,
      hasText: true,
      kind: "drawing",
    },
    revision: null,
    suggestion: null,
  } as unknown as SuggestFileResultDto;
}

describe("shifr suggestion from the title block", () => {
  it("takes the designation from docNo and splits the volume mark into the discipline", () => {
    const result = shifrSuggestion(info([{ key: "docNo", value: "ХКН-12/26-МНЖ-АР" }], []), [
      discipline("ar", "АР", "Архитектура"),
      discipline("kr", "КР", "Конструкции"),
    ]);
    expect(result).toMatchObject({ display: "ХКН-12/26-МНЖ-АР", value: "ХКН-12/26-МНЖ", disciplineId: "ar" });
  });

  it("falls back to code-like strings and ignores non-designation text", () => {
    expect(shifrCandidates(info([], ["<>", "123-456-78/90-КЖ"]))).toEqual(["123-456-78/90-КЖ"]);
    expect(shifrSuggestion(info([], ["<>"]), [discipline("h", "H")])).toBeNull();
  });

  it("keeps a designation without a known volume mark whole", () => {
    expect(shifrSuggestion(info([{ key: "projectNo", value: "P-001" }], ["123-456"]), [discipline("ar", "АР")])).toMatchObject({
      display: "123-456",
      value: "123-456",
      disciplineId: undefined,
    });
  });
});
