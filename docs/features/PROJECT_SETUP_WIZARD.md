# Project set-up wizard

Projects → **New Project** offers three ways to create a project:

- **Quick Create**: a template (or a blank project), a name and a code. Everything else is what the
  template sets; parties, people and settings are changed later in Project Settings.
- **Setup Wizard**: eight steps on top of the built-in Russian pipeline template
  (`pipeline-ru`, see [approval routes](APPROVAL_ROUTES.md#пайплайн-при-создании-проекта)). The project
  content is Russian; the language step and the English/Turkish templates are not offered. Every
  choice of the wizard is an explicit override of the template, checked by the same template checks.
- **Copy Project**: the structure of an existing project (folders, naming, roles, templates and
  settings, optionally members).

Community ([map](../MAP.md#2-community-or-enterprise)). Only system administrators create projects,
with either path. The design and its background (in Turkish) are in
PROJE_KURULUM_SIHIRBAZI.md.

## Steps

| # | Step | What is chosen | Becomes |
|---|---|---|---|
| 1 | Template | The fixed built-in Russian pipeline template `pipeline-ru`: six parties, four state folders, eight standard workflows, task teams and the default CDE settings. The wizard offers no English/Turkish template, no file upload and no language choice | `templateId: "pipeline-ru"`, `language: "ru"` |
| 2 | Project basics | Name, code (proposed from the name; Cyrillic is transliterated), description, start and end dates, location, client; the ÇŞB EK-1 code only when a template's naming standard uses it | `code`, `name`, `description`; `details` → project settings (`settings.details`, returned as `details` on the project; `csbProjectCode` fills the `{EK1}` token) |
| 3 | Parties and task teams | A company per party (Проектировщик, Технический заказчик, Генпроектировщик, Генподрядчик, Подрядчик, Консультант): pick or create it, with its short code; more parties; which parties get a task team; optionally one party marked as responsible (the stored lead flag) | `slotCompanies`, `slotCodes`, `setup.parties` (added slots), `setup.taskTeams` (replaces `cde.taskTeams`) |
| 4 | People and roles | People by e-mail (several at once, or [from a CSV / Excel file](#importing-people)), the party each joins and the template's project roles; project administrators; **Invite People Without an Account** (on by default; the invitation uses the installation language) | `people`: members in the company of their party, in its task team, with the roles. With `invite`, addresses without an account are [invited](INVITATIONS.md) (a name can be given); without it they are listed and not added. Shared mailboxes (info@, noreply@ …) are never added |
| 5 | Folder structure | The template's four state folders: 01-Разработка, 02-Согласование, 03-Опубликовано, 04-Архив; folders added below them. State folders cannot be removed | `setup.folders.add` / `remove` |
| 6 | Workflows and transitions | The table of status transitions and the eight standard routes: six document reviews, RFI and technical submittal. Each step's executors start empty; a party's task team or the project administrators can be assigned here or later. A step may stay empty: review start blocks until an executor is assigned | `setup.workflows` (assignees, days, rule), `setup.transitions` |
| 7 | Document rules | Enforce the transition table; who sees work in progress (folder permissions / owning task team only); whether project administrators see all WIP. `pipeline-ru` starts with enforcement off and default visibility | `setup.cde.enforceTransitions`, `wipPolicy`, `adminSeesWip` |
| 8 | Summary | The choices (invitations on or off), the task teams with the optional responsible party, and the server's dry run: errors, warnings (parties without a company, people without an account when invitations are off), each person with what will happen (added, will be invited, no account, shared mailbox), folder and workflow counts, and per part whether it will be applied, is switched off or requires a module | `POST /projects/setup/preview`; **Create Project** sends the request to `POST /projects/from-template` |

After creation the wizard shows the report of the create answer: per part **Applied**, **Partly
Applied**, **Skipped** or **Failed** with the reason (module not installed, switched off, the installed
module version does not apply it, error) and the notes, the people (added, invited, no account, shared
mailbox) and the warnings; **Open Project** opens it. An invited person whose e-mail was not sent (no
e-mail server, e-mail switched off in the Privacy Centre, or sending failed) has the invitation link
next to it, to copy and hand over.

In the Russian interface the lead flag is labelled **«Ответственная сторона»** and explained as an
optional mark: it does not change folder access or approval routes and can be changed later. The
People step always states that people can be added later in **«Настройки проекта» → «Участники»** and
that the other project settings can also be changed after creation. Steps 6–7 no longer mention ISO
19650, and the step 7 help and the delivery-plan description do not mention Enterprise modules.

"Next" is blocked while the step has a problem (listed under the step); each step checks only its own
choices (`apps/web/src/features/projects/setup/steps.ts`), the summary checks everything and runs the
server's dry run, and **Create Project** is enabled only when the dry run passes.

### Limits

What the wizard may change is kept within the template's structure, so ISO 19650 behaviour does not
depend on the choices:

- Folders: at most 50 additions and removals. New folders go below folders the template declares (they
  inherit the state, permissions and naming of their parent). A folder can be left out only when neither
  it nor anything below it carries a CDE state or a skeleton, and the template does not use it (archive
  folder, review copy targets, meeting minutes folders).
- Workflows: assignees (including none), duration and rule of existing steps; steps are not added or
  removed. Review transitions take a workflow of the template or any approved review; modes stay
  those of the template.
- People: at most 200. Without an account they are invited ([invitations](INVITATIONS.md)) or, with
  invitations off, reported.
- Parties: at most 10 added; keys are generated from the name.

Naming standards, document-code steps and revision/suitability-code steps are not part of the
wizard in this build (`NAMING_STANDARDS_ENABLED=false`); they are configured in Project Settings
after creation.

### Importing people

**Import from CSV / Excel…** in the people step reads a `.csv` (`;`, `,` or tab; UTF-8 or the usual
Windows encodings) or `.xlsx` file (first sheet), at most 2 MB and 200 rows. The first row is the
header; columns are found by name (case, spaces and Turkish accents ignored):

| Column | Header names | Matched against |
|---|---|---|
| E-mail (required) | E-mail, Email, Mail, E-posta | — |
| Name | Name, Full name, Ad, Ad Soyad, İsim | the invitation's name |
| Company / party | Company, Party, Organisation, Firma, Şirket, Taraf | a party's key, name or code, or the company chosen for it in step 4 |
| Role | Role, Roles, Project role, Rol, Roller (several: `;` `,` or `\|`) | a project role's key or name |
| Task team | Task team, Team, Görev Ekibi, Ekip | a party with a task team; the person joins that party (it must be the same as the company column when both are given) |

The preview lists every row with its result: **has an account: added**, **no account: invited** (or
**listed only** with invitations off), **shared mailbox: not added**, or **not added** with the
problems (no or invalid address, listed twice, unknown party, team or role, a team or role of another
party). **Add N People** adds the rows without problems to the list (an address already listed gets
the file's party, roles and name; its administrator flag stays). The server only reads the file
(`POST /projects/setup/people-file`); matching and checks are in
`packages/shared/src/platform/people-import.ts`.

### Draft

The wizard keeps its state in the browser, per user (`localStorage`,
`sitekeep.projectSetup.draft.v2.<userId>`), on every change. Opening **New Project** with a draft goes
straight to the wizard and says it was restored; **Start Over** discards it. The draft is removed when
the project is created. Drafts from the old v1 key are not restored: the wizard now has a fixed
Russian template and no language choice, so old template-specific choices would not apply. Storage
that is blocked or full is ignored; the wizard works without it.
Nothing is stored on the server before **Create Project**.

### Module steps

An installed module that is on may add its own step after **ISO 19650 rules** and before the summary (SDK 0.23.0,
[modules](../modules/README.md#set-up-wizard-steps-sdk-0230)). Today: Connect's **Connect to ACC / Forma** (only when
Autodesk is configured; [Forma Sync](FORMA_SYNC.md#new-project-wizard)). The step's choices are kept in the draft
(`extensions`), checked by the module in the dry run (its errors block **Create Project**, its warnings are listed),
shown in the summary and applied by the module once the project exists; the report lists each module step with
**Applied**, **Partly Applied**, **Skipped** or **Failed** and its notes. A step that sends the person to another site
(an Autodesk sign-in) returns to `/home?newProject=1`, which opens the wizard again on that step with the draft.
Without modules (Community) the wizard has its eight steps and the request carries no `extensions`.

## Server

The wizard's choices are a `setup` object (`ProjectSetupOverrides`,
`packages/shared/src/platform/project-setup.ts`) on the template preview and create requests. The
server applies them to the template (`applySetupOverrides`), parses the result again with the template
schema and runs `checkProjectTemplate` and the usual preparation on it: a wizard request without
choices is exactly a template request.

| Method | Path | Who | Notes |
|---|---|---|---|
| POST | `/api/v1/templates/preview` | signed-in users | Also takes `setup`, `details` and `people`; their problems are `errors` |
| POST | `/api/v1/projects/setup/preview` | system administrators | The dry run: the preview with the choices, plus the project code checked against active projects and the people resolved (`people: [{ email, status: "added" \| "invite" \| "no_account" \| "group_address", userId?, name? }]`, warnings for the last two). Writes nothing; read-only API tokens may call it |
| POST | `/api/v1/projects/from-template` | system administrators | Also takes `setup`, `details`, `people`, `invite`. Answer: the project (with `details`), `warnings`, `counts`, `parts`, `people` (`invited` people with `invitation: { id, expiresAt, mailed, url?, mailSkipped? }`) |
| POST | `/api/v1/projects/setup/people-file` | system administrators | `{ fileName, content }` (base64 of a `.csv` / `.xlsx`, at most 4 MB of base64) → `{ table }`: the first sheet as strings |

```jsonc
{
  "templateId": "pipeline-ru", "language": "ru", "code": "ZAVM", "name": "Жилой комплекс",
  "slotCompanies": { "designer": "…", "client": "…", "general_contractor": "…" },
  "setup": {
    "parties": [{ "key": "auditor", "label": "Технический аудитор", "party": "consultant", "code": "AUD" }],
    "folders": { "add": [{ "parent": "01-Разработка", "name": "Авторский надзор" }] },
    "workflows": [{ "workflow": "Проверка техзаказчиком", "step": 0, "assignees": [{ "slot": "client" }], "days": 2 }],
    "cde": { "enforceTransitions": false, "wipPolicy": "grants" }
  },
  "details": { "startDate": "2026-12-01", "endDate": "2028-06-30", "location": "Istanbul", "client": "…" },
  "people": [
    { "email": "ivan@designer.example", "slot": "designer", "projectAdmin": false },
    { "email": "new.person@client.example", "name": "Новый человек", "slot": "client" }
  ],
  "invite": {}
}
```

Creation writes the project, folders, permissions, naming standards, attributes, project roles,
workflows, CDE settings, slots, members of the wizard with their roles, the default roles and the task
teams (with the lead and the WIP owner teams) in **one transaction**; a failure leaves nothing behind.
People invited by the wizard become pending members in the same transaction; their invitation e-mails
(or links) follow once the project exists.
The v2 parts are applied afterwards, each reported on its own, as for any template
([project templates](PROJECT_TEMPLATES.md#v2-parts)). The audit entry
`project.created_from_template` records the choices (`setup`) and the people with their outcome; each
invitation has its own `invitation.created` row.

## Code

| What | Where |
|---|---|
| Choices, checks, folder options, shared mailboxes (pure, shared by server and web) | `packages/shared/src/platform/project-setup.ts` |
| Request schema (`setup`, `details`, `people`) | `apps/server/src/projects/template-schemas.ts` |
| Applying the choices, dry run, people, one transaction | `apps/server/src/projects/template-apply.ts` (`requestTemplate`, `dryRunProjectSetup`, `createProjectFromTemplate`) |
| Routes | `apps/server/src/templates/routes.ts` |
| Module steps (check, apply, report) | `apps/server/src/projects/setup-extensions.ts`; web `ProjectSetupWizard.tsx` (`webModules[].projectSetupSteps`) |
| New Project dialog, quick create | `apps/web/src/features/projects/components/NewProjectWizard.tsx` |
| Wizard, steps, draft | `apps/web/src/features/projects/setup/` |
| People from CSV / Excel: columns, matching, row checks | `packages/shared/src/platform/people-import.ts`, `apps/web/src/features/projects/setup/PeopleImport.tsx` |
| Invitations | [invitations](INVITATIONS.md) |

## Tests

| What | Test |
|---|---|
| Choices applied to a copy, refused outside the limits, references checked; dry run (choices, code taken, accounts, administrators only); create with choices: task teams from parties and the lead, people in their party's company, team and roles, CDE settings, document code standard and codes, approvers, transition workflow, folders, details, part report with a switched-off module, audit; a request without choices equals a template request | `apps/server/test/projects/setup-wizard.test.ts` |
| Step validation, request built from the draft, template change, code proposal, browser draft; module steps (order, values sent, folder states) | `apps/web/test/projects/setup-wizard.test.ts` |
| Module steps: dry-run check with the template's folders, apply after create with folder ids and states, a failing step keeps the project, an unknown step is skipped, a request without steps unchanged | `apps/server/test/projects/setup-extensions.test.ts` |
| The full wizard with the fixed Russian pipeline template (parties, responsible party, people, folder, eight empty routes, document rules, defaults); the draft after a reload; quick create | `e2e/specs/project-setup-wizard.spec.ts` |
| iPhone: every step without sideways scrolling, a project created | `e2e/specs/mobile-project-setup-wizard.spec.ts` |
| Invitations in the dry run and on create, people files; people import, the request with invitations | `apps/server/test/auth/invitations.test.ts`, `apps/web/test/projects/invitations.test.ts` |
| A new address invited, the link accepted, the project visible; people from a CSV file | `e2e/specs/invitations.spec.ts` |

## Planned

- Disciplines and levels as their own step (today: the skeleton dimensions).
- Working-day calendars for step durations; importing a Forma naming workbook
  ([project templates](PROJECT_TEMPLATES.md#planned)).
- A set-up report (PDF) and an end-to-end trial (WIP → check → Shared → approval → Published) after
  creation, as in the design's verification step.
