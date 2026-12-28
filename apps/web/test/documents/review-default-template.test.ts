import { describe, expect, it } from "vitest";
import type { DocumentDictionaryItemDto, FileDto } from "@sitekeep/shared";
import { recommendReviewTemplate } from "../../src/features/documents/review-default-template";

const file = (docTypeId?: string): Pick<FileDto, "classification"> => ({
  classification: docTypeId
    ? {
        category: "project",
        docTypeId,
        shifrId: null,
        disciplineId: null,
        stageId: null,
        sheetNo: null,
        planDeliverableId: null,
      }
    : null,
});

const type = (id: string, name: string, defaultWorkflowTemplateId: string | null): DocumentDictionaryItemDto => ({
  id,
  projectId: "p",
  kind: "type",
  category: "project",
  code: name,
  name,
  position: 0,
  defaultWorkflowTemplateId,
});

describe("review-default-template", () => {
  const types = [type("tom", "Том", "route-tom"), type("list", "Лист", "route-list"), type("act", "Акт", null)];

  it("uses the document type's default route", () => {
    const r = recommendReviewTemplate([file("tom")], types);
    expect(r).toEqual({ templateId: "route-tom", typeNames: ["Том"], conflict: false });
  });

  it("keeps a common route for several documents of the same or equally routed types", () => {
    expect(recommendReviewTemplate([file("tom"), file("tom")], types).templateId).toBe("route-tom");
    const same = [types[0]!, { ...types[1]!, defaultWorkflowTemplateId: "route-tom" }];
    expect(recommendReviewTemplate([file("tom"), file("list")], same)).toMatchObject({
      templateId: "route-tom",
      typeNames: ["Том", "Лист"],
      conflict: false,
    });
  });

  it("does not choose silently when the selected documents have different defaults", () => {
    expect(recommendReviewTemplate([file("tom"), file("list")], types)).toMatchObject({
      templateId: null,
      conflict: true,
    });
  });

  it("falls back when no type has a default route or the document is unclassified", () => {
    expect(recommendReviewTemplate([file("act"), file()], types)).toEqual({
      templateId: null,
      typeNames: [],
      conflict: false,
    });
  });
});
