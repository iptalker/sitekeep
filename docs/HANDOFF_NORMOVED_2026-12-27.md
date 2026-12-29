# Handoff — Нормовед × SiteKeep, 27.12.2026

Состояние на 29.12.2026. Репозиторий SiteKeep: `C:\Users\user\Downloads\DSH\sitekeep`,
ветка `main`, удалённый `origin/main` синхронизирован. Рабочее дерево чистое.

Актуальный код включён в **`ccd60e7`** (`feat: prepare Russian release with pipeline routes and OCR`).
Последующие коммиты — документация релиза и хэндоффа.

## Сделано и запушено

| Коммит | Содержание |
|---|---|
| `8780db1` | UI-очистка: скрыты ключи видов работ; удалены поля шаблона номера проверки и подпапки копий (миграция `0092` чистит сохранённые шаблоны); проверки получают ручное имя, согласованные копии идут в выбранную папку; кнопка «Заполнить стандартную схему переходов»; убраны формулировки ISO 19650 из настроек переходов |
| `25af1b3` | SiteKeep-сторона блока 2: серверный `normoved_cde`-гейт на платные проектные write-действия, `403 normoved_cde_required`; создание проекта при `cde=true` без системного админа; создатель — project admin; админ-разделы без гейта; токены и WebDAV/OpenCDE проходят ту же проверку |
| `43643d2` | Согласованные CSS-токены `DESIGN_TZ` §3.1 в `apps/web/src/theme.css` (light theme) |
| `c15e7e3` | Блок 3: роль «Наблюдатель» (`Gözlemci`, `view`, без root-гранта); приглашение всегда только в Наблюдатели, без выбора ролей; платные роли только при `cde=true`, серверные guards; нормализация ролей при OIDC `cde=false`; токен приглашения в fragment + `sessionStorage`, кнопка Нормоведа, возврат через OIDC/2FA; тесты и документация |
| `4e5ebf1` | Брендинг по `DESIGN_TZ v1.1` §9: H-марка Нормоведа, «Нормовед.Среда», favicon/PWA-иконки, manifest/title, пользовательские строки; старые `sitekeep-*.svg` удалены из `apps/web/public/brand/`; обязательная атрибуция в About и футере входа |
| `7bc49a1` | Этот handoff и ссылка на него в `docs/README.md` |
| `69a633d` | Закрыты хвосты полного suite: `OBSERVER_ROLE_NAME` добавлен в сгенерированный SDK shared-shim; HTTP realm переведён на ASCII (`Normoved.Sreda`) в OAuth/WebDAV; фикстура блока 2 приведена к новому правилу ролей; тест menu-access использует отдельную роль вместо занятого имени `Gözlemci` |
| `8d5908f` | H-марка в хедере/на входе — без белой квадратной подложки: углы синего скруглённого тайла прозрачные; `onDark`-вариант удалён |
| `4adf0bd` | Убраны устаревшие подписи: проверка стандарта именования в обучении, «ISO 19650» из колонки состояния отчёта; из футера отчётов убрано упоминание ИИ (AI — отдельный Enterprise-модуль, в Community он не установлен) |
| `6818b39` | ТЗ «График работ»: простой Frappe Gantt, работы отдельной сущностью, read-only автоподмешивание Delivery Plan при открытии |
| `af4443a` | Реализованы: русский язык по умолчанию (web + server); турецкий скрыт из переключателя; 8 стандартных маршрутов согласования для новых проектов (только если у шаблона нет своих); «График работ» (таблица `schedule_works`, миграция `0093`, API, CSV, UI /projects/:pid/works-schedule, read-only выдача); кириллица Noto Sans latin/latin-ext/cyrillic/cyrillic-ext в DWG/DXF |
| `540bca2` | Gantt переделан на `frappe-gantt/timeline`: WBS до 5 уровней, стрелки зависимостей (`depends_on`), zoom-кнопки/Ctrl+колесо, компактные строки, Delivery Plan отдельным read-only блоком; миграция `0094` (`parent_id`, `depends_on`); UI работ упрощён (без status/фильтров/поиска) |
| `2857099` | Начало классификации: project-scoped `document_dictionaries` (шифры, дисциплины, типы, стадии), seed базовых значений, API `/projects/:pid/document-dictionaries`, поля классификации у `files` и `delivery_deliverables`, миграция `0095` |
| `28bb5eb` | Тест проектных справочников: seed, добавление/удаление, запрет дублей и типа без категории |
| `d4d9aa2` | Страница администратора проекта «Справочники документов»: типа, стадии, дисциплины и шифры; добавление/удаление, readonly для остальных |
| `ebe6d59` | Обязательная классификация при загрузке: поля в диалоге, привязка к позиции плана, серверная проверка в `addVersion`, наследование версией, WebDAV/OpenCDE через `X-SiteKeep-Classification`, копирование классификации; план: поля-справочники, статус по `plan_deliverable_id`, импорт/экспорт классификации, миграция `0096` (FK на словари); документация |
| `7644d2c` | Для исполнительных документов кандидаты плана сопоставляются с учётом автоматически подставляемой стадии `ИД`; CORS OpenCDE разрешает заголовок классификации |
| `d99f69e` | Импорт классификации плана понимает категорию на любом из языков (en/tr/ru); тест новой версии старого неклассифицированного файла |
| `21bd3d0` | Маршрут согласования по типу документа: поле `default_workflow_template_id` у типа (миграция `0097`), назначение в справочниках, автоподстановка при запуске проверки с ручным переопределением, предупреждение при разных маршрутах, очистка при архивировании шаблона; документация |
| `ccd60e7` | Релиз: русские названия CDE (Разработка/Согласование), меню «Задачи», вкладки «Типы задач»/«Маршруты согласования»/«Уведомления»; скрыты UI стандартов именования и Field/Cost-шаблонов; 6 документных + RFI + техсогласование стандартных маршрутов с пустыми исполнителями, папки/маршруты пайплайна и default-route проектных типов; русские основная надпись и OCR (`@tesseract.js-data/rus`); тесты и документация |

Нормоведский репозиторий не изменялся. Его обновлённое ТЗ `TZ_SITEKEEP_BLOCK3.md`
(`4a5eb15`) уже описывает ту же упрощённую модель; `DESIGN_TZ_NORMOVED_3.md` v1.1
включает §9 о брендинге.

Стандартные маршруты (`ccd60e7`) сидируются только новым проектам, у которых нет своих
шаблонов маршрутов; существующие проекты не бэкфилятся. Набор заменён на шесть документных
маршрутов (включая финальный «Проверка техзаказчиком» и внутренний «Проверка
генпроектировщиком») плюс RFI и «Техническое согласование». Исполнители шагов пустые:
администратор назначает компании, людей или группы вручную; запуск с пустым исполнителем
блокируется. Маршрут «Проверка техзаказчиком» назначается типом проектных документов во всех
новых проектах, получивших стандартные маршруты. Галочка пайплайна в быстром создании по
умолчанию включена, скрывает выбор шаблона и создаёт папки `01-Разработка`,
`02-Согласование`, `03-Опубликовано`, `04-Архив`; при снятой галочке снова доступен выбор
готового шаблона. RFI и «Техническое согласование» получают соответствующие маршруты как
`defaultWorkflowTemplateId`. Русский — default web и server; `tr` остаётся в файлах, но скрыт
из переключателя, существующие `prefs.language=tr` не мигрируются.

## Что проверено

- `tsc` для shared, server и web, `i18n-check` (368 файлов, захардкоженного текста нет) и
  production `vite build` — успешно.
- Web-тесты (`ccd60e7`, 29.12.2026): **332 passed / 3 skipped** (54 файла passed, 1 skipped).
- Полный серверный suite (`ccd60e7`, 29.12.2026; `--pool=forks --maxWorkers=2
  --fileParallelism=true`, вне sandbox): **`Test Files 163 passed | 10 skipped (173)`,
  `Tests 1363 passed | 249 skipped (1612)`, `0 failed`, duration `1002.46s`**.
  Целевые: `sheets.test.ts` — 25/25, `antet-russian.test.ts` — 2/2,
  `default-routes.test.ts`/`workflow.test.ts`/`document-dictionaries.test.ts` — зелёные.
- Контрастные тесты токенов: **16/16**.
- Серверные выборки после брендинга (license, admin-status, invitations, sign-in-security,
  setup-wizard, i18n, smtp-admin, smtp-client-name, updates): **111 passed / 2 skipped**.
- Целевые серверные тесты блока 3: `test/auth/observer-role.test.ts` — 1/1;
  `normoved-oidc.test.ts` — 15 старых + 2 новых теста блока 3; объединённые прогоны
  roles/invitations/OIDC/observer/setup-wizard/templates/i18n-139 — **69 passed**.
- Блок 2: `test/auth/normoved-cde-gate.test.ts` — **5/5**.
- **Полный серверный прогон после основного остатка завершён успешно (28.12.2026):**
  `Test Files 160 passed | 10 skipped (170)`, `Tests 1347 passed | 249 skipped (1596)`,
  `0 failed`, duration `994.10s`. До этого полный прогон после блока 3/брендинга был
  `158 passed / 1342 tests`; новые тесты — `workflow/default-routes.test.ts` и
  `works/schedule-works.test.ts`. I18n-check web — успешно (364 файла).
  Запуск: `vitest run --pool=forks --maxWorkers=2 --fileParallelism=true` вне sandbox
  (`danger-full-access`). Причина: `--pool=threads` на этой Windows-машине транзиентно падает
  с V8 fatal `jit_page_->allocations_.erase(addr)` до завершения набора, а два теста
  (`template-v2` generator check и `dev-tools` health) используют дочерние процессы и в
  обычной песочнице получают `EPERM`. Отдельно оба теста и все пять когда-либо упавших
  файлов перепроверены — зелёные. Повторить полный прогон:
  `cd apps/server && node ..\..\node_modules\vitest\vitest.mjs run --pool=forks --maxWorkers=2 --fileParallelism=true`
  (на Windows вне sandbox). Для CI Linux-окружение без этих ограничений.

## Прод и сборка

- VPS: `iptalker@ubuntuvps`, каталог `~/sitekeep`. Внешний IP меняется каждый день; на
  28.12 старый `172.26.153.157:8081` извне недоступен. Служебный вход —
  `http://<новый-IP>:8081/login?local=1` (локальный пароль + 2FA); он работает.
  OIDC Нормоведа (`OIDC_REDIRECT_URIS`) всё ещё знает только старый IP и
  `app.normoved.ru`; при смене IP вход через Нормовед не работает, пока не обновлён callback.
- Образ собирается через `docker compose up -d --build` / `docker compose build app`;
  compose-локальный тег — `sitekeep-local:community`; `app` слушает `0.0.0.0:8081→8080`,
  `db` — `postgres:17`.
- Первая долгая сборка (`1884s 26/57`) в итоге успешно завершилась после повторного запуска;
  пользователь поднял `sitekeep-app-1`, скриншоты подтвердили новый бренд и токены.
  Если docker-сборка снова «долгая» — она, скорее всего, на слое `npm ci`/нативных сборок;
  запускать с `--progress=plain` и смотреть последний слой.
- После ребрендинга браузер/PWA может держать старый favicon/иконку/название: проверить
  в новом окне инкогнито или очистить кэш/PWA.
- Миграций БД для блоков 2–3 и брендинга нет; новая миграция `0093_schedule_works` — для
  «Графика работ». Для блока 3 role «Наблюдатель» добавляется
  лениво при `ensureDefaultProjectRoles`; старые open invitations при активации
  нормализуются в Observer. Миграция `0092` относится к UI-очистке.

Короткая проверка после рестарта:

```bash
cd ~/sitekeep
git pull --ff-only
docker compose up -d --build
docker compose ps
curl -fsS http://127.0.0.1:8081/api/v1/health
```

## Где смотреть реализацию

- [CDE gate block 2](features/NORMOVED_CDE_GATE.md): `apps/server/src/core/security/cde.ts`,
  `apps/server/src/app/build-app.ts` (`authenticate` + hook), `apps/server/src/opencde/common.ts`.
- [Observer block 3](features/NORMOVED_OBSERVER.md): `apps/server/src/core/security/cde-roles.ts`,
  `apps/server/src/auth/normoved.ts`, `auth/invitation-routes.ts`, `auth/invitations.ts`,
  `apps/web/src/features/auth/pages/AcceptInvitation.tsx`, `invitation-token.ts`.
- [OIDC block 1](features/OIDC_SIGN_IN.md), [production runbook](onprem/NORMOVED_PRODUCTION_RUNBOOK.md),
  [invitations](features/INVITATIONS.md).
- Брендинг: `apps/web/src/shared/ui/BrandMark.tsx`, `apps/web/src/app/brand.ts` (и его consumers),
  `apps/web/public/brand/`, `apps/web/index.html`,
  `apps/web/public/manifest.webmanifest`, `apps/web/test/app/branding.test.ts`.
- Обновлённые CSS-токены: `apps/web/src/theme.css`. Тёмная тема (`theme-dark.css`) имеет
  собственные значения и в рамках этой итерации не менялась.

## Важные ограничения / следующие шаги

1. **Строгое «без скачивания» для Наблюдателя.** Явные download-маршруты (файл, ZIP,
   share-link, COPY) требуют `download` и закрыты. Но существующий preview API для
   просмотра может отдавать оригинальные PDF/DXF байты; если требуется буквально
   запретить сохранение содержимого, нужен отдельный растровый/производный preview-режим.
   Зафиксировано в [NORMOVED_OBSERVER.md](features/NORMOVED_OBSERVER.md).
2. **Нормализация ролей при `cde=false`** выполнена для OIDC-входа (как согласовано);
   локальные старые аккаунты с `cde=false`, входившие паролем, не переписываются на входе.
   Назначение им ролей выше Observer через API уже запрещено.
3. **Ссылка «исходный код»** в About ведёт на `github.com/sitekeephq/sitekeep`
   (атрибуция базового SiteKeep Community); если публичный исходник форка будет в другом
   месте — поменять `SOURCE_REPOSITORY_URL` в `packages/shared/src/platform/source.ts`.
4. **Тёмная тема** сохраняет собственные токены; отдельного согласования по ней не было.
5. В `docs/brand/` остался архивный `SiteKeep` brand guide (помечен как upstream);
   runtime использует `apps/web/public/brand/normoved-*`.

## Проверенные рабочие данные

- Владелец `ip-talker@yandex.ru` после OIDC имеет `normoved_cde=true`, `is_admin=true`;
  старый локальный админ — break-glass.
- Показывать/копировать OIDC client secret нельзя; он хранится отдельно от репозитория.
