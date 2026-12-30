# Manage module

SiteKeep Manage: project management categories and tools. All Works categories are in the Community
core since phases 1–2 (29–30.12.2026): RFIs, meetings/actions, formal correspondence, submittals and
their packages, the submittal register/import and the specification register. The private package may
still add AI drafts, "Drop and save" and its own copies of the module UI/routes. Product description:
SiteKeep editions and modules §2, §3.2. See
[Works core, phase 1](../features/WORKS_CORE_PHASE1.md) and
[Works core, phase 2 ТЗ](../features/WORKS_CORE_PHASE2_TZ.md).

| | |
|---|---|
| Repository | [sitekeephq/sitekeep-manage](https://github.com/sitekeephq/sitekeep-manage) (private); local clone `~/Desktop/7dimensions/sitekeep-manage` |
| Package | `@sitekeephq/sitekeep-ee-manage` (GitHub Packages) |
| Version in this repository | `0.5.0` (`apps/server/package.json`, `apps/web/package.json`) |
| SDK used | `@sitekeephq/sitekeep-sdk` `>=0.16.0 <1.0.0` |
| ID | `manage` (`SITEKEEP_MODULES`) |

## Boundary: the Works engine is in the core

"Works" (İşler: work types, records, numbering, links, events, workflow, attachments, letter and transmittal
infrastructure, receipt record) is in the core. The reasons:

- **Transmittal** is ISO 19650's information transmittal and is in Community (product document §6, ISO-6). As a work category it uses this engine.
- The automatic transmittal from a review (`works/transmittal-listener.ts`) and general work items with workflow templates also use this engine.
- Letter data (subject, recipient, signatory, PDF, email, KEP) is shared with the transmittal cover and the sending channels.

All Works categories are Community core categories. `correspondence`, `rfi`, `submittals`,
`meetings` (also covers `action`) and `spec` are normal project switches, and every module is on by
default for a new project. `PRODUCT_SWITCHES.manage` is empty. If a project administrator turns a
switch off, the existing mechanism applies: a new record gets `403 module_disabled`, and the related
sections/options disappear; existing records stay readable. If the private package is installed, its
routes/UI may take over, but the core has its own implementations for the categories above.

Parts moved into the core:

| Core | What |
|---|---|
| `works/detail.ts` | Detail attachments of work items with workflow (`buildDetail`), visible work items, workflow status |
| `works/meeting-data.ts` | Reading meeting data (detail and reports) |
| `works/routes/work-flow.ts` | `submit`, `respond`, `revise`, `cancel` and the automatic transmittal listener |
| `works/letter-translate.ts` | Letter translation (through the AI gate) |
| `contracts/works.ts` | AI schemas for actions, RFI draft and "Drop and save" (the AI module also validates them) |
| `reports/datasets-works.ts` | `correspondence`, `rfis`, `submittals`, `meetings`, `actions` datasets; core, filtered by the project's module switches |
| web `BuildPanel` | The workflow panel in the work detail |
| `works/routes/rfi-log.ts` | RFI log (`GET /projects/:pid/rfis/log`, Excel/CSV export) and its visibility rules |
| `works/routes/meetings.ts` | Attendees/agenda, minutes → action works, next meeting with carried actions, minutes PDF |
| `works/meeting-pdf.ts` | A4 meeting minutes PDF |
| `works/routes/works.ts` | Registers the core RFI log and meeting routes only when Manage is not installed |
| web `RfiRegister` | RFI log table and Excel link (fallback when `manage.ui.RegisterView` is absent) |
| web `CoreMeetingBox` | Attendees, agenda, minutes, actions and carried actions (fallback when `manage.ui.MeetingBox` is absent) |
| `works/routes/submittal-register.ts` | Submittal register (`GET /projects/:pid/submittals/register`, Excel/CSV), import (JSON/CSV/XLSX, preview/create) |
| `works/routes/package-items.ts` | Add/remove submittal items in a package, status roll-up |
| `works/document-classification.ts` | Free-form shifr, find-or-create dictionary entry, volume-mark split, classification edit |
| web `SubmittalRegister` | Submittal register table, grouping and Excel link (fallback when `manage.ui.RegisterView` is absent) |
| web `CorePackageItems` | Package items in the work detail (fallback when `manage.ui.PackageItems` is absent) |
| web `SubmittalImportDialog` | Core import dialog for the register and specification analysis (fallback when `manage.ui.ImportDialog` is absent) |
| web `FileClassificationDialog` | Correct the shifr/classification of an existing file (editor or project administrator) |

## What is in the package

| Location (in the repository) | Contents |
|---|---|
| `server/index.ts` | Module: routes |
| `server/routes/build-works.ts` | Submittal package items, submittal register and RFI log (Excel), import from the specification register, numbering preset, AI action suggestion and RFI draft; its meeting/RFI-log handlers take over when the package is installed |
| `server/routes/intake.ts`, `intake*.ts` | "Drop and save": record draft from a PDF / email / Office file, optional AI pass |
| `server/build.ts`, `meetings.ts`, `build-ai.ts` | Registers, meetings, AI drafts |
| `web/` | Package items, meeting box, register views, import, RFI draft, "Drop and save" (`manage.ui`); the core renders its own package items, meeting box, registers and import dialog without the package |

It has no tables or migrations of its own; the records are in the core's `works` tables.

## Where it connects to the core

| Core | How |
|---|---|
| Routes | `ServerModule.routes` |
| Project switches | `PRODUCT_SWITCHES.manage` = [] (all Works modules are core project switches) |
| Report datasets | In the core, filtered by the project's module switches |
| Work detail: package items, meeting | web `manage.ui` when installed; core has `CorePackageItems` and `CoreMeetingBox` |
| Works: register and log views | `manage.ui.RegisterView` when installed; core renders `RfiRegister` and `SubmittalRegister` |
| Specification analysis: import the register | `manage.ui.ImportDialog` when installed; core renders `SubmittalImportDialog` |
| New work item: RFI draft; "+ New": record from file, dropping a file onto Works | `manage.ui.RfiDraftBox`, `FileRecordDialog`, `FileDropZone` |
| Project Settings → Modules | All Works module switches are visible; Manage only selects its optional UI when installed |
| `manage.workExists`, `manage.workLabels` | Provided by the core's Works engine (used by Cost, Coordinate) |
| Project templates: the template's `rfi`, `submittals`, `meetings` | `manage.templateApply` ([below](#project-templates)) |

## Project templates

A project template (format v2, [project templates](../features/PROJECT_TEMPLATES.md#module-hook)) may carry
RFI, submittal and meeting settings. The core hands them to Manage through the `manage.templateApply`
capability after the project is created; without Manage, or with a version without the handler, they are
skipped and reported (`module_not_installed` / `unsupported`).

| Part | Applied (branch `feat/template-apply` of `sitekeep-manage`, `server/template-apply.ts`) | Not applied yet (reported as a note) |
|---|---|---|
| `rfi` | On the project's RFI work type through the SDK's `patchWorkType`: `types` → options of the `disiplin` field (the `defaultType` first), `categories` → `kategori`, `responseDays` → `dueDays`, `numbering` → number pattern (checked), `workflow` → the default workflow | `permissions` (creator, coordinator, reviewer, manager, watcher): RFI roles follow the steps of the RFI workflow; a per-type role list needs a place on the work type and checks in the Works engine |
| `submittals` | On the submittal item type: `itemTypes` → `tur`, `specSections` → `disiplin` (also on the package type), `responseDays`, `numbering`, `workflow` | `responses` (the answers come from the workflow steps' outcome options), `watchers` |
| `meetings` | The meeting kinds: names → options of the meeting type's `tur` field | Standard agenda per kind, invited parties and the minutes folder: Manage has no meeting templates yet. Needed: store them per kind (for example on the meeting type's settings), fill the agenda and attendees of a new meeting of that kind, and file the minutes PDF in `minutesFolder` when the minutes are published |

Release: the handler needs SDK 0.13.0 (`patchWorkType`, `TemplateApplyContext`). Publish the SDK
(`sdk-v0.13.0`), raise the module's SDK `devDependencies` to `0.13.0` and `peerDependencies` to
`>=0.13.0 <1.0.0`, release the module and pin it here. `apps/server/test/modules/manage/template-apply.test.ts`
runs once the installed version has the handler.

## Tests

| Location | What |
|---|---|
| `sitekeep-manage`: `npm test` | Boundary check, matching for record from file |
| `apps/server/test/modules/manage/` | Registers, meetings, workflow steps, "Drop and save", formal correspondence, project template settings (`template-apply.test.ts`, skipped while the installed version has no handler) |
| Core phase 1 | `apps/server/test/works/phase1-core.test.ts`: RFI log + Excel, letters and reply chain, meeting attendees/minutes/actions/next meeting/PDF, module-off rules |
| Core phase 2 | `apps/server/test/works/phase2-core.test.ts`: submittal item/package, register + Excel, import JSON/CSV/XLSX with preview and packages, package items; `document-classification.test.ts` covers free shifr, split and post-upload correction |
| Cross-cutting tests | Older steps that create RFIs / correspondence / meetings still run with `hasManage`; the core has its own tests above |

## What stays in the core

The following stay in the core on purpose or are shared with other modules:

- The submittal list import and register are now in the core; Drop and save helpers and meeting action extraction remain in the package (`shared/`) where used by AI/Drop-and-save. The Works engine DTOs (work types, fields, response options, RFI/submittal rows) are in the core.
- In an install without Manage, the Works engine is tested through transmittals (`test/works/works.test.ts`) and the phase 1 core suite (`test/works/phase1-core.test.ts`). Older receipt-chain, KEP and "Today" inbox scenarios that still guard on `hasManage` need the package to run, although the underlying correspondence routes are core.
- Specification analysis (`docintel/spec.ts`) is in the core and available when the project's `spec` switch is on; its import uses the core dialog when Manage is not installed.
