/** Preselects a review route from the document type's default approval template. */
import type { DocumentDictionaryItemDto, FileDto } from "@sitekeep/shared";

export interface ReviewTemplateRecommendation {
  /** One common default template, or null when there is none / the files disagree. */
  templateId: string | null;
  /** Types of the selected documents that have a default route (for the hint). */
  typeNames: string[];
  /** The selected documents have different default routes. */
  conflict: boolean;
}

export function recommendReviewTemplate(
  files: readonly Pick<FileDto, "classification">[],
  types: readonly DocumentDictionaryItemDto[],
): ReviewTemplateRecommendation {
  const templates = new Set<string>();
  const names = new Map<string, string>();
  for (const file of files) {
    const typeId = file.classification?.docTypeId;
    if (!typeId) continue;
    const type = types.find((x) => x.id === typeId);
    if (!type?.defaultWorkflowTemplateId) continue;
    templates.add(type.defaultWorkflowTemplateId);
    names.set(type.id, type.name);
  }
  return {
    templateId: templates.size === 1 ? [...templates][0]! : null,
    typeNames: [...names.values()],
    conflict: templates.size > 1,
  };
}
