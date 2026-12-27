# Handoff — Нормовед × SiteKeep, 27.12.2026

Состояние на конец сессии. Репозиторий SiteKeep: `C:\Users\user\Downloads\DSH\sitekeep`,
ветка `main`, удалённый `origin/main` синхронизирован. Рабочее дерево чистое.

Актуальный код включён в **`4adf0bd`** (`fix(ui): remove stale naming, ISO and AI upsell wording`);
последующие коммиты после него — только документация хэндоффа.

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

Нормоведский репозиторий не изменялся. Его обновлённое ТЗ `TZ_SITEKEEP_BLOCK3.md`
(`4a5eb15`) уже описывает ту же упрощённую модель; `DESIGN_TZ_NORMOVED_3.md` v1.1
включает §9 о брендинге.

## Что проверено

- `tsc -p apps/server/tsconfig.json --noEmit` и `tsc -p apps/web/tsconfig.json --noEmit` — успешно.
- `vite build` в `apps/web` — успешно (production web build).
- Web-тесты после брендинга: **324 passed**, 3 skipped (52 файла passed, 1 skipped).
- Контрастные тесты токенов: **16/16**.
- i18n-check: успешно, `no hard-coded interface text`.
- Серверные выборки после брендинга (license, admin-status, invitations, sign-in-security,
  setup-wizard, i18n, smtp-admin, smtp-client-name, updates): **111 passed / 2 skipped**.
- Целевые серверные тесты блока 3: `test/auth/observer-role.test.ts` — 1/1;
  `normoved-oidc.test.ts` — 15 старых + 2 новых теста блока 3; объединённые прогоны
  roles/invitations/OIDC/observer/setup-wizard/templates/i18n-139 — **69 passed**.
- Блок 2: `test/auth/normoved-cde-gate.test.ts` — **5/5**.
- **Полный серверный прогон после блока 3 и брендинга завершён успешно:**
  `Test Files 158 passed | 10 skipped (168)`, `Tests 1342 passed | 249 skipped (1591)`,
  `0 failed`, duration `972.63s`.
  Запуск: `vitest run --pool=forks --maxWorkers=2 --fileParallelism=true` вне sandbox
  (`danger-full-access`). Причина: `--pool=threads` на этой Windows-машине транзиентно падает
  с V8 fatal `jit_page_->allocations_.erase(addr)` до завершения набора, а два теста
  (`template-v2` generator check и `dev-tools` health) используют дочерние процессы и в
  обычной песочнице получают `EPERM`. Отдельно оба теста и все пять когда-либо упавших
  файлов перепроверены — зелёные. Повторить полный прогон:
  `cd apps/server && node ..\..\node_modules\vitest\vitest.mjs run --pool=forks --maxWorkers=2 --fileParallelism=true`
  (на Windows вне sandbox). Для CI Linux-окружение без этих ограничений.

## Прод и сборка

- VPS: `iptalker@ubuntuvps`, каталог `~/sitekeep`, сайт на `http://172.26.153.157:8081`.
- Образ собирается через `docker compose up -d --build` / `docker compose build app`;
  compose-локальный тег — `sitekeep-local:community`; `app` слушает `0.0.0.0:8081→8080`,
  `db` — `postgres:17`.
- Первая долгая сборка (`1884s 26/57`) в итоге успешно завершилась после повторного запуска;
  пользователь поднял `sitekeep-app-1`, скриншоты подтвердили новый бренд и токены.
  Если docker-сборка снова «долгая» — она, скорее всего, на слое `npm ci`/нативных сборок;
  запускать с `--progress=plain` и смотреть последний слой.
- После ребрендинга браузер/PWA может держать старый favicon/иконку/название: проверить
  в новом окне инкогнито или очистить кэш/PWA.
- Миграций БД для блоков 2–3 и брендинга нет. Для блока 3 role «Наблюдатель» добавляется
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
