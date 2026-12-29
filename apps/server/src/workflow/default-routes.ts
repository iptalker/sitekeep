/**
 * The eight standard routes seeded into a new project when no project template defines
 * its own routes: six document review routes and two task routes (RFI and technical submittal).
 *
 * The routes are prepared for the Designer → Client → General Contractor pipeline: the party
 * stages are set, while the actual step assignees are deliberately empty until a project
 * administrator picks a company, person or project role. Existing projects are never backfilled.
 */
import { and, asc, eq, isNull } from "drizzle-orm";
import type { ReviewChainConfig, WorkflowKind, WorkflowStep } from "@sitekeep/shared";
import { documentDictionaries, folders, workflowTemplates } from "../db/schema.js";
import { workTypes } from "../db/schema-works.js";
import type { Db } from "../db/index.js";
import { ensureDocumentDictionaries } from "../works/document-dictionaries.js";
import { ensureBuiltInTypes } from "../works/work-core.js";

export interface DefaultWorkflowTemplate {
  kind: WorkflowKind;
  name: string;
  steps: WorkflowStep[];
  chain: ReviewChainConfig;
  /** State folder whose approved copies finish the route; absent for task routes. */
  targetState?: "shared" | "published";
}

/** The default approval route for project document types. */
export const PIPELINE_DEFAULT_ROUTE_NAME = "Проверка техзаказчиком";
/** The standard RFI route. */
export const PIPELINE_RFI_ROUTE_NAME = "RFI: Заказчик → Проектировщик → Заказчик";
/** The standard technical-submittal route. */
export const PIPELINE_SUBMITTAL_ROUTE_NAME = "Техническое согласование: Заказчик → Проектировщик";

const REVIEW_OUTCOMES = ["approved", "approved_with_comments", "revise_resubmit", "rejected"] as const;
const DAYS = 2;

const step = (
  name: string,
  stage: number,
  options: { rule?: WorkflowStep["rule"]; outcomes?: readonly WorkflowStep["outcomes"][number][] } = {},
): WorkflowStep => ({
  name,
  assignees: [],
  rule: options.rule ?? "any",
  days: DAYS,
  outcomes: [...(options.outcomes ?? REVIEW_OUTCOMES)],
  stage,
});

/** Russian names of the 8 standard routes. */
export const DEFAULT_WORKFLOW_TEMPLATES: DefaultWorkflowTemplate[] = [
  {
    kind: "review",
    name: PIPELINE_DEFAULT_ROUTE_NAME,
    steps: [step("Проверка техзаказчиком", 0)],
    chain: {
      originParty: "designer",
      stages: [{ name: "Заказчик", party: "client", days: DAYS, onRevise: "stop" }],
    },
    targetState: "published",
  },
  {
    kind: "review",
    name: "Проверка техзаказчиком с консультантом",
    steps: [step("Проверка техзаказчиком и консультантом", 0, { rule: "all" })],
    chain: {
      originParty: "designer",
      stages: [{ name: "Заказчик и Консультант", party: "client", days: DAYS, onRevise: "stop" }],
    },
    targetState: "published",
  },
  {
    kind: "review",
    name: "Проверка генпроектировщиком",
    steps: [step("Проверка генпроектировщиком", 0)],
    chain: {
      originParty: "designer",
      stages: [{ name: "Генпроектировщик", party: "general_designer", days: DAYS, onRevise: "stop" }],
    },
    targetState: "shared",
  },
  {
    kind: "review",
    name: "Проверка генпроектировщиком и техзаказчиком",
    steps: [step("Проверка генпроектировщиком", 0), step("Проверка техзаказчиком", 1)],
    chain: {
      originParty: "designer",
      stages: [
        { name: "Генпроектировщик", party: "general_designer", days: DAYS, onRevise: "stop" },
        { name: "Заказчик", party: "client", days: DAYS, onRevise: "stop" },
      ],
    },
    targetState: "published",
  },
  {
    kind: "review",
    name: "Выдача генподрядчику",
    steps: [step("Проверка генподрядчиком", 0)],
    chain: {
      originParty: "client",
      stages: [{ name: "Генподрядчик", party: "general_contractor", days: DAYS, onRevise: "stop" }],
    },
    targetState: "published",
  },
  {
    kind: "review",
    name: "Выдача через генподрядчика строителю",
    steps: [step("Проверка генподрядчиком", 0), step("Проверка подрядчиком", 1)],
    chain: {
      originParty: "client",
      stages: [
        { name: "Генподрядчик", party: "general_contractor", days: DAYS, onRevise: "stop" },
        { name: "Подрядчик", party: "contractor", days: DAYS, onRevise: "stop" },
      ],
    },
    targetState: "published",
  },
  {
    kind: "rfi",
    name: PIPELINE_RFI_ROUTE_NAME,
    steps: [step("Ответ проектировщика", 0, { outcomes: ["reviewed"] }), step("Закрытие заказчиком", 1, { outcomes: ["approved", "revise_resubmit"] })],
    chain: {
      originParty: "client",
      stages: [
        { name: "Проектировщик", party: "designer", days: DAYS, onRevise: "stop" },
        { name: "Заказчик", party: "client", days: DAYS, onRevise: "stop" },
      ],
    },
  },
  {
    kind: "submittal",
    name: PIPELINE_SUBMITTAL_ROUTE_NAME,
    steps: [step("Техническое заключение проектировщика", 0)],
    chain: {
      originParty: "client",
      stages: [{ name: "Проектировщик", party: "designer", days: DAYS, onRevise: "stop" }],
    },
  },
];

function withTarget(workflow: DefaultWorkflowTemplate, targets: Partial<Record<"shared" | "published", string>>): ReviewChainConfig {
  const folderId = workflow.targetState ? targets[workflow.targetState] : undefined;
  return folderId ? { ...workflow.chain, copyTarget: { folderId, pattern: "" } } : workflow.chain;
}

/** Inserts the 8 standard routes for a new project. No existing project is touched. */
export async function seedDefaultWorkflowTemplates(
  db: Db,
  projectId: string,
  createdBy: string | null,
): Promise<Map<string, string>> {
  const stateFolders = await db
    .select({ id: folders.id, state: folders.state })
    .from(folders)
    .where(and(eq(folders.projectId, projectId), isNull(folders.deletedAt)))
    .orderBy(asc(folders.createdAt));
  const targets: Partial<Record<"shared" | "published", string>> = {};
  for (const folder of stateFolders) {
    if ((folder.state === "shared" || folder.state === "published") && !targets[folder.state]) targets[folder.state] = folder.id;
  }
  const rows = await db
    .insert(workflowTemplates)
    .values(
      DEFAULT_WORKFLOW_TEMPLATES.map((workflow) => ({
        projectId,
        kind: workflow.kind,
        name: workflow.name,
        steps: workflow.steps,
        finalOutcomes: {},
        chainConfig: withTarget(workflow, targets),
        createdBy,
      })),
    )
    .returning({ id: workflowTemplates.id, name: workflowTemplates.name });
  return new Map(rows.map((row) => [row.name, row.id]));
}

/** Attaches the standard task routes and the project-document default route when a new project has them by name. */
async function linkStandardRouteDefaults(db: Db, projectId: string, routes: ReadonlyMap<string, string>): Promise<void> {
  const rfiId = routes.get(PIPELINE_RFI_ROUTE_NAME);
  const submittalId = routes.get(PIPELINE_SUBMITTAL_ROUTE_NAME);
  if (rfiId || submittalId) await ensureBuiltInTypes(db, projectId);
  if (rfiId) {
    await db
      .update(workTypes)
      .set({ defaultWorkflowTemplateId: rfiId })
      .where(and(eq(workTypes.projectId, projectId), eq(workTypes.key, "rfi"), isNull(workTypes.defaultWorkflowTemplateId)));
  }
  if (submittalId) {
    await db
      .update(workTypes)
      .set({ defaultWorkflowTemplateId: submittalId })
      .where(
        and(
          eq(workTypes.projectId, projectId),
          eq(workTypes.key, "submittal-kalemi"),
          isNull(workTypes.defaultWorkflowTemplateId),
        ),
      );
  }
  const defaultRouteId = routes.get(PIPELINE_DEFAULT_ROUTE_NAME);
  if (defaultRouteId) await applyPipelineDocumentDefaults(db, projectId, defaultRouteId);
}

/**
 * For a new project without workflow templates of its own: add the 8 standard routes. For every
 * new project whose routes include the standard names (including the Russian pipeline template),
 * attach RFI / technical submittal to the built-in work types and the default document route.
 */
export async function seedDefaultWorkflowTemplatesIfEmpty(
  db: Db,
  projectId: string,
  createdBy: string | null,
): Promise<Map<string, string>> {
  const existing = await db
    .select({ id: workflowTemplates.id, name: workflowTemplates.name })
    .from(workflowTemplates)
    .where(eq(workflowTemplates.projectId, projectId));
  if (existing.length) {
    await linkStandardRouteDefaults(db, projectId, new Map(existing.map((row) => [row.name, row.id])));
    return new Map();
  }

  const ids = await seedDefaultWorkflowTemplates(db, projectId, createdBy);
  await linkStandardRouteDefaults(db, projectId, ids);
  return ids;
}

/** Assigns the standard document-review route to every project document type of a new project. */
export async function applyPipelineDocumentDefaults(db: Db, projectId: string, routeId: string): Promise<void> {
  await ensureDocumentDictionaries(db, projectId);
  await db
    .update(documentDictionaries)
    .set({ defaultWorkflowTemplateId: routeId })
    .where(
      and(
        eq(documentDictionaries.projectId, projectId),
        eq(documentDictionaries.kind, "type"),
        eq(documentDictionaries.category, "project"),
      ),
    );
}
