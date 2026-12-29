/**
 * Meeting works in the Community core: attendees and agenda, minutes that turn into action works,
 * carrying open actions to the next meeting and the minutes PDF. Manage used to own these routes;
 * they are registered only while Manage is not installed.
 */
import { randomUUID } from "node:crypto";
import { and, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import type { FastifyReply } from "fastify";
import type { MeetingAgendaItem, MeetingAttendee, MinutesItem, WorkFieldValues } from "@sitekeep/shared";
import { projectAccess, userNames } from "../../core/security/access.js";
import { audit } from "../../core/platform/audit.js";
import { badRequest, conflict } from "../../core/platform/http.js";
import { requestLanguage, tFor } from "../../i18n/index.js";
import { requireProjectCompanies } from "../../projects/companies.js";
import { requireWorkModule } from "../../projects/modules.js";
import { works } from "../../db/schema.js";
import { notify } from "../../workflow/service.js";
import { notifyDelegates, workAssigneeDelegates } from "../../workflow/delegation.js";
import { meetingDataOf } from "../meeting-data.js";
import { buildMeetingMinutesPdf } from "../meeting-pdf.js";
import {
  addDaysIso,
  addEvent,
  checkMember,
  companyNames,
  createWork,
  isClosed,
  projectTypes,
  requireEdit,
  todayIso,
  viewerOf,
  workLink,
} from "../service.js";
import type { TypeRow, WorkRow } from "../service.js";
import { msg } from "../../i18n/index.js";
import { date, uuid, type WorksRouteContext } from "./route-helpers.js";

const attendeeSchema = z.object({
  userId: uuid.nullish().optional(),
  name: z.string().trim().max(200).nullish().optional(),
  companyId: uuid.nullish().optional(),
  companyText: z.string().trim().max(200).nullish().optional(),
  present: z.boolean().optional(),
  /** Older Manage clients sent attendance instead of present. */
  attendance: z.enum(["present", "excused", "maybe"]).optional(),
});

const agendaSchema = z.object({
  text: z.string().trim().min(1).max(1000),
  note: z.string().trim().max(2000).nullish().optional(),
});

const minutesItemSchema = z.object({
  id: z.string().max(80).nullish().optional(),
  konu: z.string().trim().min(1).max(300),
  karar: z.string().trim().max(10_000).nullish().optional(),
  sorumluUserId: uuid.nullish().optional(),
  sorumluCompanyId: uuid.nullish().optional(),
  termin: date.nullish().optional(),
});

const meetingBody = z.object({
  attendees: z.array(attendeeSchema).max(300).optional(),
  agenda: z.array(agendaSchema).max(300).optional(),
});

const minutesBody = z.object({
  items: z.array(minutesItemSchema).max(500),
  notes: z.string().trim().max(20_000).nullish().optional(),
});

const nextMeetingBody = z.object({ tarih: date.nullish().optional() });

const isMeeting = (type: TypeRow) => type.category === "meeting";

function normalizeAttendees(input: z.infer<typeof attendeeSchema>[] | undefined): MeetingAttendee[] {
  if (!input) return [];
  return input.map((a) => {
    const userId = a.userId ?? null;
    const name = a.name?.trim() || null;
    if (!userId && !name) throw badRequest(msg("works:errors.attendeeIdentityRequired"));
    return {
      userId,
      name,
      companyId: a.companyId ?? null,
      companyText: a.companyText?.trim() || null,
      present: a.attendance ? a.attendance === "present" : !!a.present,
    };
  });
}

function normalizeAgenda(input: z.infer<typeof agendaSchema>[] | undefined): MeetingAgendaItem[] {
  return (input ?? []).map((a) => ({ text: a.text.trim(), note: a.note?.trim() || null }));
}

function actionValues(item: z.infer<typeof minutesItemSchema>, karar: string | null, title: string): Record<string, string> {
  const fields: Record<string, string> = { aciklama: title };
  if (karar) fields.karar = karar;
  return fields;
}

async function findActionType(db: Parameters<typeof projectTypes>[0], projectId: string): Promise<TypeRow | null> {
  const types = await projectTypes(db, projectId);
  return (
    types.find((t) => t.key === "aksiyon" && !t.archivedAt) ??
    types.find((t) => t.category === "action" && !t.archivedAt) ??
    null
  );
}

export function registerCoreMeetingRoutes(r: WorksRouteContext) {
  const { api, db, deps } = r;

  api.put<{ Params: { pid: string; wid: string } }>("/projects/:pid/works/:wid/meeting", async (req) => {
    const a = await projectAccess(db, req.params.pid, req.user!);
    const { work, type } = await r.visible(a, req.params.wid);
    requireEdit(work, a);
    if (!isMeeting(type)) throw badRequest(msg("works:errors.notMeeting"));
    const body = meetingBody.parse(req.body ?? {});
    const attendees = body.attendees === undefined ? undefined : normalizeAttendees(body.attendees);
    const agenda = body.agenda === undefined ? undefined : normalizeAgenda(body.agenda);
    await requireProjectCompanies(db, a, (attendees ?? []).map((x) => x.companyId));
    for (const attendee of attendees ?? []) await checkMember(db, a.project.id, attendee.userId);
    const current = meetingDataOf(work);
    const next = {
      ...work.data,
      ...current,
      ...(attendees === undefined ? {} : { attendees }),
      ...(agenda === undefined ? {} : { agenda }),
    };
    const now = new Date();
    await db.update(works).set({ data: next, updatedAt: now }).where(eq(works.id, work.id));
    const changed = [...(attendees === undefined ? [] : ["attendees"]), ...(agenda === undefined ? [] : ["agenda"])];
    if (changed.length) await addEvent(db, work.id, "updated", a.user.id, null, { changed });
    await audit(db, {
      projectId: a.project.id,
      userId: a.user.id,
      action: "work.updated",
      targetType: "work",
      targetId: work.id,
      details: { number: work.number, meeting: changed },
    });
    return { id: work.id };
  });

  api.put<{ Params: { pid: string; wid: string } }>("/projects/:pid/works/:wid/minutes", async (req) => {
    const a = await projectAccess(db, req.params.pid, req.user!);
    const { work, type } = await r.visible(a, req.params.wid);
    requireEdit(work, a);
    if (!isMeeting(type)) throw badRequest(msg("works:errors.notMeeting"));
    const body = minutesBody.parse(req.body ?? {});
    const current = meetingDataOf(work);
    const currentItems = new Map(current.minutes.items.map((x) => [x.id, x]));
    const actionIds = [...new Set(current.minutes.items.map((x) => x.actionWorkId).filter((x): x is string => !!x))];
    const actionRows = actionIds.length
      ? await db
          .select()
          .from(works)
          .where(and(eq(works.projectId, a.project.id), eq(works.parentWorkId, work.id), inArray(works.id, actionIds)))
      : [];
    const actionsById = new Map(actionRows.map((x) => [x.id, x]));
    const needsAction = (item: z.infer<typeof minutesItemSchema>) => !!(item.sorumluUserId || item.sorumluCompanyId || item.termin);
    const newActions: { item: z.infer<typeof minutesItemSchema>; id: string }[] = [];
    for (const item of body.items) {
      const old = item.id ? currentItems.get(item.id) : undefined;
      const existing = old?.actionWorkId ? actionsById.get(old.actionWorkId) : undefined;
      if (!existing && needsAction(item)) newActions.push({ item, id: item.id || randomUUID() });
    }
    // Check the module and the action type before writing anything: a refused request changes nothing.
    const actionType = newActions.length ? await findActionType(db, a.project.id) : null;
    if (newActions.length) {
      requireWorkModule(a, "action");
      if (!actionType) throw badRequest(msg("works:errors.actionTypeMissing"));
    }
    await requireProjectCompanies(db, a, body.items.map((x) => x.sorumluCompanyId));
    for (const item of body.items) await checkMember(db, a.project.id, item.sorumluUserId);

    const now = new Date();
    const creator = { userId: a.user.id, companyId: viewerOf(a).companyId };
    let created = 0;
    let updated = 0;
    const saved: MinutesItem[] = [];
    for (const item of body.items) {
      const id = item.id || randomUUID();
      const old = currentItems.get(id);
      const existing = old?.actionWorkId ? actionsById.get(old.actionWorkId) : undefined;
      let actionWorkId: string | null = existing?.id ?? null;
      const karar = item.karar?.trim() || null;
      if (existing) {
        const nextAssignee = item.sorumluUserId ?? null;
        const reassigned = nextAssignee !== existing.assigneeUserId;
        const delegates = reassigned ? await workAssigneeDelegates(db, a.project.id, nextAssignee, now) : undefined;
        const fields: WorkFieldValues = { ...existing.fields, ...actionValues(item, karar, item.konu) };
        if (!karar) delete fields.karar;
        const to = item.sorumluCompanyId ? [item.sorumluCompanyId] : [];
        await db
          .update(works)
          .set({
            title: item.konu,
            fields,
            assigneeUserId: nextAssignee,
            ...(delegates === undefined ? {} : { assigneeDelegates: delegates }),
            dueDate: item.termin ?? null,
            toCompanyIds: to,
            updatedAt: now,
          })
          .where(eq(works.id, existing.id));
        await addEvent(db, existing.id, "updated", a.user.id, null, { changed: ["title", "fields", "assigneeUserId", "dueDate", "toCompanyIds"] });
        if (reassigned && nextAssignee && nextAssignee !== a.user.id) {
          const n = {
            projectId: a.project.id,
            kind: "work.assigned",
            title: msg("works:notifications.assigned", { number: existing.number, title: item.konu }),
            link: workLink(a.project.id, existing.id),
            due: item.termin ?? null,
            actorId: a.user.id,
          };
          await notify(db, [nextAssignee], n);
          await notifyDelegates(db, delegates ?? [], n);
        }
        updated += 1;
      } else if (needsAction(item)) {
        if (!actionType) throw badRequest(msg("works:errors.actionTypeMissing"));
        const action = await createWork(
          db,
          a,
          a.project,
          actionType,
          creator,
          {
            title: item.konu,
            fields: actionValues(item, karar, item.konu),
            assigneeUserId: item.sorumluUserId ?? null,
            dueDate: item.termin ?? null,
            toCompanyIds: item.sorumluCompanyId ? [item.sorumluCompanyId] : [],
            parentWorkId: work.id,
            lang: requestLanguage(req),
          },
          null,
        );
        actionWorkId = action.id;
        created += 1;
      }
      saved.push({
        id,
        konu: item.konu,
        karar,
        sorumluUserId: item.sorumluUserId ?? null,
        sorumluCompanyId: item.sorumluCompanyId ?? null,
        termin: item.termin ?? null,
        actionWorkId,
      });
    }
    const nextStatus = work.status === "planlandi" ? "yapildi" : work.status;
    const notes = body.notes !== undefined ? body.notes ?? null : current.minutes.notes ?? null;
    const nextData = {
      ...work.data,
      ...current,
      minutes: { items: saved, notes, updatedAt: now.toISOString() },
    };
    await db
      .update(works)
      .set({ data: nextData, ...(nextStatus === work.status ? {} : { status: nextStatus }), updatedAt: now })
      .where(eq(works.id, work.id));
    await addEvent(db, work.id, "minutes", a.user.id, null, { created, updated });
    if (nextStatus !== work.status) await addEvent(db, work.id, "status", a.user.id, null, { from: work.status, to: nextStatus });
    await audit(db, {
      projectId: a.project.id,
      userId: a.user.id,
      action: "work.updated",
      targetType: "work",
      targetId: work.id,
      details: { number: work.number, minutes: { created, updated } },
    });
    return { id: work.id, created, updated };
  });

  api.post<{ Params: { pid: string; wid: string } }>("/projects/:pid/works/:wid/next-meeting", async (req) => {
    const a = await projectAccess(db, req.params.pid, req.user!);
    const { work, type } = await r.visible(a, req.params.wid);
    requireEdit(work, a);
    if (!isMeeting(type)) throw badRequest(msg("works:errors.notMeeting"));
    requireWorkModule(a, "meeting");
    const body = nextMeetingBody.parse(req.body ?? {});
    const current = meetingDataOf(work);
    if (current.nextMeetingId) {
      const [existing] = await db.select({ id: works.id }).from(works).where(eq(works.id, current.nextMeetingId));
      if (existing) throw conflict(msg("works:errors.nextMeetingExists"));
    }
    const types = await projectTypes(db, a.project.id);
    const actionType = types.find((t) => t.key === "aksiyon") ?? types.find((t) => t.category === "action");
    const childRows = await db
      .select()
      .from(works)
      .where(and(eq(works.projectId, a.project.id), eq(works.parentWorkId, work.id)));
    const openActions = (rows: WorkRow[]) =>
      rows.filter((w) => {
        const t = types.find((x) => x.id === w.typeId);
        return !!t && t.category === "action" && !isClosed(t, w.status);
      });
    const carriedRows = new Map<string, WorkRow>();
    for (const row of openActions(childRows)) carriedRows.set(row.id, row);
    const previousIds = [...new Set(current.carriedActionIds ?? [])];
    if (previousIds.length) {
      const previous = await db.select().from(works).where(inArray(works.id, previousIds));
      for (const row of openActions(previous)) carriedRows.set(row.id, row);
    }
    const carried = [...carriedRows.values()];
    const t = tFor(requestLanguage(req));
    const carriedLabel = t("works:meeting.agendaCarried");
    const agenda = current.agenda.filter((x) => !x.text.startsWith(carriedLabel)).map((x) => ({ ...x }));
    if (carried.length) {
      agenda.unshift({ text: `${carriedLabel}: ${carried.map((x) => x.title).join(", ")}`, note: null });
    }
    const baseDate = typeof work.fields.tarih === "string" && /^\d{4}-\d{2}-\d{2}$/.test(work.fields.tarih) ? work.fields.tarih : todayIso();
    const nextDate = body.tarih ?? addDaysIso(baseDate, 7);
    const next = await createWork(
      db,
      a,
      a.project,
      type,
      { userId: a.user.id, companyId: viewerOf(a).companyId },
      {
        title: work.title,
        fields: { ...work.fields, tarih: nextDate },
        fromCompanyId: work.fromCompanyId,
        toCompanyIds: [...work.toCompanyIds],
        ccCompanyIds: [...work.ccCompanyIds],
        data: {
          ...current,
          attendees: current.attendees.map((x) => ({ ...x })),
          agenda,
          minutes: { items: [] },
          carriedActionIds: carried.map((x) => x.id),
          previousMeetingId: work.id,
          nextMeetingId: null,
        },
        lang: requestLanguage(req),
      },
      null,
    );
    await db
      .update(works)
      .set({ data: { ...work.data, ...current, nextMeetingId: next.id }, updatedAt: new Date() })
      .where(eq(works.id, work.id));
    await addEvent(db, work.id, "updated", a.user.id, null, { changed: ["nextMeetingId"] });
    await audit(db, {
      projectId: a.project.id,
      userId: a.user.id,
      action: "work.updated",
      targetType: "work",
      targetId: work.id,
      details: { number: work.number, nextMeetingId: next.id },
    });
    return { id: next.id, number: next.number };
  });

  api.get<{ Params: { pid: string; wid: string }; Querystring: { inline?: string } }>(
    "/projects/:pid/works/:wid/minutes.pdf",
    async (req, reply: FastifyReply) => {
      const a = await projectAccess(db, req.params.pid, req.user!);
      const { work, type } = await r.visible(a, req.params.wid);
      if (!isMeeting(type)) throw badRequest(msg("works:errors.notMeeting"));
      const meeting = meetingDataOf(work);
      const people = await userNames(db, [
        ...new Set([
          ...meeting.attendees.map((x) => x.userId).filter((x): x is string => !!x),
          ...meeting.minutes.items.map((x) => x.sorumluUserId).filter((x): x is string => !!x),
        ]),
      ]);
      const companies = await companyNames(db, [
        ...meeting.attendees.map((x) => x.companyId).filter((x): x is string => !!x),
        ...meeting.minutes.items.map((x) => x.sorumluCompanyId).filter((x): x is string => !!x),
      ]);
      const pdf = await buildMeetingMinutesPdf({
        project: a.project,
        work: { number: work.number, title: work.title, fields: work.fields },
        meeting,
        userNames: people,
        companyNames: companies,
        lang: requestLanguage(req),
      });
      const name = `${work.number}-minutes.pdf`;
      reply.header("Content-Type", "application/pdf");
      reply.header(
        "Content-Disposition",
        `${req.query.inline === "1" ? "inline" : "attachment"}; filename="${name.replace(/[^\x20-\x7e]/g, "_")}"; filename*=UTF-8''${encodeURIComponent(name)}`,
      );
      return reply.send(Buffer.from(pdf));
    },
  );
}
