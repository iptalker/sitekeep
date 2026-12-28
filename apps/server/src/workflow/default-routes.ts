/**
 * The eight standard approval routes seeded into a new project when no project template defines
 * its own routes. They are editable copies of the ISO 19650 construction template's routes, with
 * Russian names and a runnable default assignee: project administrators (a blank project has no
 * contractor/designer/consultant/client groups yet; the project administrator can edit them later).
 */
import { and, eq, isNull } from "drizzle-orm";
import type { ReviewChainConfig, WorkflowKind, WorkflowStep } from "@sitekeep/shared";
import { workflowTemplates } from "../db/schema-workflow.js";
import { workTypes } from "../db/schema-works.js";
import type { Db } from "../db/index.js";
import { ensureBuiltInTypes } from "../works/work-core.js";

export interface DefaultWorkflowTemplate {
  kind: WorkflowKind;
  name: string;
  steps: WorkflowStep[];
  chain: ReviewChainConfig;
}

const REVIEW_OUTCOMES = ["approved", "approved_with_comments", "revise_resubmit", "rejected"] as const;
const ADMIN = { type: "role", id: "project_admin" } as const;

/** Russian names of the 8 standard routes. */
export const DEFAULT_WORKFLOW_TEMPLATES: DefaultWorkflowTemplate[] = [
  {
    kind: "review",
    name: "Внутренняя проверка подрядчика → передача на согласование",
    steps: [
      { name: "Проверка", assignees: [ADMIN], rule: "any", days: 2, outcomes: [...REVIEW_OUTCOMES] },
      { name: "Рассмотрение", assignees: [ADMIN], rule: "any", days: 2, outcomes: [...REVIEW_OUTCOMES] },
      { name: "Утверждение", assignees: [ADMIN], rule: "any", days: 1, outcomes: [...REVIEW_OUTCOMES] },
    ],
    chain: { originParty: "contractor" },
  },
  {
    kind: "review",
    name: "Внутренняя проверка проектировщика → передача на согласование",
    steps: [
      { name: "Проверка", assignees: [ADMIN], rule: "any", days: 2, outcomes: [...REVIEW_OUTCOMES] },
      { name: "Рассмотрение", assignees: [ADMIN], rule: "any", days: 2, outcomes: [...REVIEW_OUTCOMES] },
      { name: "Утверждение", assignees: [ADMIN], rule: "any", days: 1, outcomes: [...REVIEW_OUTCOMES] },
    ],
    chain: { originParty: "designer" },
  },
  {
    kind: "review",
    name: "Передача на координацию (S1–S3)",
    steps: [
      {
        name: "Руководитель команды утверждает",
        assignees: [ADMIN],
        rule: "any",
        days: 2,
        outcomes: ["approved", "revise_resubmit", "rejected"],
      },
    ],
    chain: {},
  },
  {
    kind: "review",
    name: "Согласование: консультант + проектировщик → приёмка заказчиком → публикация",
    steps: [
      {
        name: "Согласование консультантом и проектировщиком",
        assignees: [ADMIN],
        rule: "all",
        days: 5,
        outcomes: ["approved", "approved_with_comments", "revise_resubmit", "rejected"],
        outcomeOptions: [
          { code: "MUS-A", label: "КОНСУЛЬТАНТ СОГЛАСОВАЛ", kind: "approved" },
          { code: "MUS-B", label: "КОНСУЛЬТАНТ СОГЛАСОВАЛ С ЗАМЕЧАНИЯМИ", kind: "approved_with_comments" },
          { code: "MUS-C", label: "КОНСУЛЬТАНТ: НА ДОРАБОТКУ", kind: "revise" },
          { code: "MUS-D", label: "КОНСУЛЬТАНТ ОТКЛОНИЛ", kind: "rejected" },
        ],
        stage: 0,
      },
      {
        name: "Приёмка заказчиком",
        assignees: [ADMIN],
        rule: "any",
        days: 3,
        outcomes: ["approved", "approved_with_comments", "revise_resubmit", "rejected"],
        outcomeOptions: [
          { code: "IDR-A", label: "ЗАКАЗЧИК СОГЛАСОВАЛ", kind: "approved" },
          { code: "IDR-B", label: "ЗАКАЗЧИК СОГЛАСОВАЛ С ЗАМЕЧАНИЯМИ", kind: "approved_with_comments" },
          { code: "IDR-C", label: "ЗАКАЗЧИК: НА ДОРАБОТКУ", kind: "revise" },
          { code: "IDR-D", label: "ЗАКАЗЧИК ОТКЛОНИЛ", kind: "rejected" },
        ],
        stage: 1,
      },
    ],
    chain: {
      stages: [
        { name: "Консультант и проектировщик", party: "consultant", days: 5, onRevise: "stop" },
        { name: "Заказчик", party: "client", days: 3, onRevise: "stop" },
      ],
      originParty: "contractor",
    },
  },
  {
    kind: "rfi",
    name: "RFI: консультант координирует → проектировщик отвечает → консультант даёт официальный ответ → заказчик закрывает",
    steps: [
      { name: "Координация консультантом", assignees: [ADMIN], rule: "any", days: 1, outcomes: ["reviewed", "rejected"] },
      { name: "Ответ проектировщика", assignees: [ADMIN], rule: "any", days: 3, outcomes: ["reviewed"] },
      { name: "Официальный ответ консультанта", assignees: [ADMIN], rule: "any", days: 1, outcomes: ["reviewed", "revise_resubmit"] },
      { name: "Закрытие заказчиком", assignees: [ADMIN], rule: "any", days: 2, outcomes: ["approved", "revise_resubmit"] },
    ],
    chain: {},
  },
  {
    kind: "submittal",
    name: "Согласование материалов/методов: консультант (+ заключение проектировщика) → заказчик",
    steps: [
      {
        name: "Техническое заключение проектировщика",
        assignees: [ADMIN],
        rule: "any",
        days: 3,
        outcomes: ["reviewed", "approved_with_comments", "revise_resubmit"],
      },
      {
        name: "Оценка консультантом",
        assignees: [ADMIN],
        rule: "any",
        days: 2,
        outcomes: ["approved", "approved_with_comments", "reviewed", "revise_resubmit", "rejected"],
      },
      {
        name: "Окончательное решение заказчика",
        assignees: [ADMIN],
        rule: "any",
        days: 3,
        outcomes: ["approved", "approved_with_comments", "reviewed", "revise_resubmit", "rejected"],
      },
    ],
    chain: {},
  },
  {
    kind: "form",
    name: "Запрос на изменение: консультант → заказчик",
    steps: [
      {
        name: "Оценка консультантом",
        assignees: [ADMIN],
        rule: "any",
        days: 5,
        outcomes: [...REVIEW_OUTCOMES],
      },
      {
        name: "Решение заказчика",
        assignees: [ADMIN],
        rule: "any",
        days: 5,
        outcomes: ["approved", "approved_with_comments", "rejected"],
      },
    ],
    chain: {},
  },
  {
    kind: "form",
    name: "Согласование субподрядчика: консультант → заказчик",
    steps: [
      {
        name: "Оценка консультантом",
        assignees: [ADMIN],
        rule: "any",
        days: 5,
        outcomes: [...REVIEW_OUTCOMES],
      },
      {
        name: "Решение заказчика",
        assignees: [ADMIN],
        rule: "any",
        days: 5,
        outcomes: ["approved", "approved_with_comments", "rejected"],
      },
    ],
    chain: {},
  },
];

/** Inserts the 8 standard routes for a new project. No existing project is touched. */
export async function seedDefaultWorkflowTemplates(
  db: Db,
  projectId: string,
  createdBy: string | null,
): Promise<Map<string, string>> {
  const rows = await db
    .insert(workflowTemplates)
    .values(
      DEFAULT_WORKFLOW_TEMPLATES.map((workflow) => ({
        projectId,
        kind: workflow.kind,
        name: workflow.name,
        steps: workflow.steps,
        finalOutcomes: {},
        chainConfig: workflow.chain,
        createdBy,
      })),
    )
    .returning({ id: workflowTemplates.id, name: workflowTemplates.name });
  return new Map(rows.map((row) => [row.name, row.id]));
}

/**
 * For a new project that has no workflow templates of its own: add the 8 standard routes and
 * attach the clear ones to the built-in work types (RFI / technical submittal). Existing projects
 * are never backfilled.
 */
export async function seedDefaultWorkflowTemplatesIfEmpty(
  db: Db,
  projectId: string,
  createdBy: string | null,
): Promise<boolean> {
  const [existing] = await db
    .select({ id: workflowTemplates.id })
    .from(workflowTemplates)
    .where(eq(workflowTemplates.projectId, projectId))
    .limit(1);
  if (existing) return false;

  const ids = await seedDefaultWorkflowTemplates(db, projectId, createdBy);
  const rfiId = ids.get(DEFAULT_WORKFLOW_TEMPLATES.find((w) => w.kind === "rfi")!.name);
  const submittalId = ids.get(DEFAULT_WORKFLOW_TEMPLATES.find((w) => w.kind === "submittal")!.name);
  await ensureBuiltInTypes(db, projectId);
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
  return true;
}
