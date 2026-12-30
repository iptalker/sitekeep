/**
 * Package items in the Community core: attach submittal items to a submittal package and detach
 * them again. Manage used to own these endpoints; their behaviour follows the core package model
 * (`parent_work_id` + status roll-up).
 */
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { projectAccess } from "../../core/security/access.js";
import { audit } from "../../core/platform/audit.js";
import { badRequest, notFound } from "../../core/platform/http.js";
import { msg } from "../../i18n/index.js";
import { works } from "../../db/schema.js";
import { addEvent, loadVisibleWork, requireEdit } from "../service.js";
import { rollupParent } from "../workflow.js";
import type { WorksRouteContext } from "./route-helpers.js";

export function registerCorePackageItemRoutes(r: WorksRouteContext) {
  const { api, db } = r;

  api.post<{ Params: { pid: string; wid: string } }>("/projects/:pid/works/:wid/items", async (req) => {
    const a = await projectAccess(db, req.params.pid, req.user!);
    const { work: pkg, type: pkgType } = await loadVisibleWork(db, a, req.params.wid);
    requireEdit(pkg, a);
    if (pkgType.category !== "submittal_package") throw badRequest(msg("works:errors.notSubmittalPackage"));
    const body = z.object({ workIds: z.array(z.string().uuid()).min(1).max(500) }).parse(req.body ?? {});
    const now = new Date();
    const added: string[] = [];
    for (const id of [...new Set(body.workIds)]) {
      if (id === pkg.id) throw badRequest(msg("works:errors.notSubmittalItem"));
      let item: Awaited<ReturnType<typeof loadVisibleWork>>;
      try {
        item = await loadVisibleWork(db, a, id);
      } catch {
        throw badRequest(msg("works:errors.notSubmittalItem"));
      }
      if (item.type.category !== "submittal") throw badRequest(msg("works:errors.notSubmittalItem"));
      const oldParent = item.work.parentWorkId;
      if (oldParent === pkg.id) continue;
      await db.update(works).set({ parentWorkId: pkg.id, updatedAt: now }).where(eq(works.id, id));
      await addEvent(db, id, "updated", a.user.id, null, { changed: ["parentWorkId"], parentWorkId: pkg.id });
      if (oldParent) await rollupParent(db, oldParent, a.user.id);
      added.push(id);
    }
    await rollupParent(db, pkg.id, a.user.id);
    await addEvent(db, pkg.id, "updated", a.user.id, null, { changed: ["items"], added });
    await audit(db, {
      projectId: a.project.id,
      userId: a.user.id,
      action: "work.updated",
      targetType: "work",
      targetId: pkg.id,
      details: { number: pkg.number, itemsAdded: added },
    });
    return { id: pkg.id };
  });

  api.delete<{ Params: { pid: string; wid: string; iid: string } }>(
    "/projects/:pid/works/:wid/items/:iid",
    async (req) => {
      const a = await projectAccess(db, req.params.pid, req.user!);
      const { work: pkg, type: pkgType } = await loadVisibleWork(db, a, req.params.wid);
      requireEdit(pkg, a);
      if (pkgType.category !== "submittal_package") throw badRequest(msg("works:errors.notSubmittalPackage"));
      const [item] = await db
        .select()
        .from(works)
        .where(and(eq(works.id, req.params.iid), eq(works.projectId, a.project.id), eq(works.parentWorkId, pkg.id)));
      if (!item) throw notFound(msg("works:errors.itemNotInPackage"));
      const now = new Date();
      await db.update(works).set({ parentWorkId: null, updatedAt: now }).where(eq(works.id, item.id));
      await addEvent(db, item.id, "updated", a.user.id, null, { changed: ["parentWorkId"], parentWorkId: null });
      await rollupParent(db, pkg.id, a.user.id);
      await addEvent(db, pkg.id, "updated", a.user.id, null, { changed: ["items"], removed: [item.id] });
      await audit(db, {
        projectId: a.project.id,
        userId: a.user.id,
        action: "work.updated",
        targetType: "work",
        targetId: pkg.id,
        details: { number: pkg.number, itemsRemoved: [item.id] },
      });
      return { id: pkg.id };
    },
  );
}
