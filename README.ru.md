<p align="center"><img src="apps/web/public/brand/sitekeep-logo-horizontal.svg" alt="SiteKeep" width="320"></p>

# SiteKeep

**Открытая среда общих данных (СОД) для строительных проектов, в которой конфиденциальность — главный приоритет.**

SiteKeep хранит документы проекта, информационные модели BIM, замечания и согласования в одном месте — на вашем собственном сервере.
Он следует ISO 19650 и реализует стандарты buildingSMART OpenCDE и BCF. Трёхмерное средство просмотра построено на
компонентах [That Open Company](https://thatopen.com).

[English README](README.md) · [Türkçe README](README.tr.md)

| Редакция | Что это |
|---|---|
| **SiteKeep Community** | Этот репозиторий, свободно распространяемый под [AGPL-3.0](LICENSE): документы, права доступа к папкам, версии, стандарты именования, рабочие процессы проверки, правила ISO 19650 и журнал аудита, листы чертежей, сравнение и пометки, замечания и BCF, просмотр моделей, сопроводительные письма и переписка, отчётные списки с экспортом в CSV, API OpenCDE. Без лицензионных платежей и ограничений. |
| **SiteKeep Enterprise** | Community плюс платные модули: Cost, Field, Coordinate, Planning, AI, Manage, Connect, Platform, Autodesk Viewer ([модули](docs/modules/README.md)). Лицензируется для каждой установки; модули не входят в этот репозиторий. |

Интерфейс доступен на английском, турецком и русском языках.

## Возможности

| Область | Что входит |
|---|---|
| Пользователи | Локальные пользователи, компании, системные администраторы и администраторы проектов, вход через Google, токены доступа к API |
| Проекты | Шаблон папок по ISO 19650 (в работе / общий доступ / опубликовано / архив), участники, роли |
| Папки | Дерево папок с шестью уровнями прав для человека или компании; права наследуются вложенными папками |
| Файлы | Загрузка перетаскиванием, версионирование (то же имя — новая версия), атрибуты, SHA-256, сравнение документов |
| Именование | Стандарты именования проекта, привязанные к папкам и проверяемые при загрузке |
| Модели | Преобразование IFC → That Open Fragments на сервере, сводный просмотр моделей, выбор элементов и их свойства, предпросмотр DWG и PDF |
| Замечания | Метки в 3D, точки обзора BCF (камера, модели, выбранные элементы, снимок), статус, приоритет, исполнитель, срок, импорт и экспорт BCF |
| Проверки | Цепочки проверки и согласования документов |
| ISO 19650 | Правила проекта: переходы состояний только через проверку, архивирование при публикации, коды пригодности и редакций, уникальные коды документов, состояние «В работе» у групп по задачам; карта разделов и тестовый пакет — в документе [соответствие ISO 19650](docs/compliance/ISO19650.md) (решение следует ISO 19650; сертификации ПО по ISO 19650 не существует) |
| Аудит | Каждая запись, просмотр и скачивание фиксируются в добавляемом в конец журнале аудита с хеш-цепочкой и экспортом в CSV |
| Отчёты | Список для каждой области (документы, замечания, работы, проверки…) с учётом прав просматривающего и экспортом в CSV; панели мониторинга отчётов (шаблоны, ИИ, общий доступ, версии) входят в модуль Enterprise Platform |
| Интеграции | REST API (`/api/v1`), OpenCDE, локальный сервер MCP со stdio для ИИ-ассистентов (`apps/mcp`), преобразование офисных файлов в PDF (Gotenberg, ONLYOFFICE, Collabora); размещаемый на сервере MCP-эндпоинт (`/mcp`) входит в модуль Enterprise AI |
| Конфиденциальность | Сервер сам никуда не отправляет данные, пока администратор не включит интеграцию (ИИ, эл. почта, вход, Autodesk, проверка обновлений); каждое внешнее подключение перечислено в Центре конфиденциальности, записано в журнал и может быть отключено |

## Снимки экрана

Снимки экрана вымышленного демонстрационного проекта (линия метро Riverside).

| | |
|---|---|
| ![Сравнение версий](docs/images/documents-compare.jpg)<br>**Сравнение версий:** изменённые области, основная надпись и текст в двух редакциях чертежа. | ![Проверка и согласование](docs/images/review-completed.jpg)<br>**Проверка и согласование:** результаты по каждому файлу, полная хронология и копирование согласованных файлов в общий доступ. |
| ![Замечания и BCF](docs/images/issues-bcf.jpg)<br>**Замечания и BCF:** замечания, импортированные из BCF, со снимком, статусом, приоритетом и комментариями. | ![Просмотр DWG и DXF](docs/images/drawings-dxf-viewer.jpg)<br>**DWG и DXF в браузере:** слои, измерения и привязки без CAD-программы. |

## Скачивание

**Скачайте SiteKeep Community с [sitekeep.org/download](https://sitekeep.org/download)** (нужна бесплатная учётная запись): доступен установочный пакет для серверов Linux с контрольной суммой SHA-256. Те же файлы опубликованы на странице
[GitHub releases](https://github.com/sitekeephq/sitekeep/releases) для опытных пользователей и автоматизации.

## Быстрый старт (Docker)

Нужен Docker 24+ с Compose v2.

```bash
git clone https://github.com/iptalker/sitekeep.git && cd sitekeep
cp .env.example .env      # change ADMIN_EMAIL, ADMIN_PASSWORD and POSTGRES_PASSWORD
docker compose up -d --build
```

В этом форке автоматически подключается `docker-compose.override.yml`, поэтому обычные команды `docker compose up -d --build`, `docker compose down` и `docker compose logs` работают с локальным образом `sitekeep-local:community`, собранным из этого репозитория, а не с образом upstream из GHCR. После получения новых коммитов повторите `docker compose up -d --build`. Не указывайте только `-f docker-compose.yml`: явный `-f` отключает автоматическое подключение override; прежняя команда с двумя файлами (`-f docker-compose.yml -f docker-compose.build.yml`) продолжает работать.

Откройте `http://your-server:8080` и войдите с административной учётной записью из `.env`. Для HTTPS разместите впереди обратный прокси (Caddy, nginx, IIS ARR) и задайте `SECURE_COOKIES=1` ([IP-адрес клиента за прокси](docs/onprem/reverse-proxy.md)).

Делайте резервную копию двух томов вместе: `pgdata` (база данных) и `cdedata` (файлы и производные модели).

```bash
docker compose exec db pg_dump -U cde cde | gzip > backup-$(date +%F).sql.gz
```

Для серверов без доступа в интернет есть единый установочный пакет с HTTPS, ночным резервным копированием, обновлениями и откатом; скачайте его с [sitekeep.org/download](https://sitekeep.org/download) (также на странице [releases](https://github.com/sitekeephq/sitekeep/releases)).

## Разработка

Node.js 22 или новее.

```bash
npm ci
npm run build -w @sitekeephq/bim-viewer   # the 3D viewer; again after changing it
cp apps/server/.env.development.example apps/server/.env.development   # set the admin e-mail and password
npm run dev -w @sitekeep/server      # API → http://127.0.0.1:8787
npm run dev -w @sitekeep/web         # web app → http://localhost:5173
npm test                             # unit and API tests
npm run build && npm run e2e:install && npm run e2e   # end-to-end tests (Playwright)
```

Без `DATABASE_URL` сервер использует встроенный PostgreSQL (PGlite) в `DATA_DIR/db`; другие службы не нужны.

## Архитектура

```
packages/shared     уровни прав и наследование, проверка именования, общие типы
packages/bim-viewer движок 3D-просмотра и интеграция с React (That Open Components)
packages/sdk        SDK модулей (MIT): как модули SiteKeep Enterprise подключаются к ядру
packages/cde-tools  инструменты MCP cde_* (их используют общие stdio-сервер и эндпоинт /mcp модуля ИИ)
apps/server         Fastify + Drizzle ORM (PostgreSQL / PGlite), локальное дисковое хранилище, очередь преобразования IFC
apps/web            React + средство просмотра That Open Components
apps/mcp            stdio-сервер MCP с инструментами локальной загрузки и скачивания файлов
```

Правила прав доступа и именования находятся в одном месте (`packages/shared`); сервер, веб-приложение и MCP используют один и тот же код.

## Подключение ИИ-ассистентов (MCP)

В SiteKeep Community входит локальный сервер MCP (`apps/mcp`, stdio), который работает на компьютере пользователя и обращается к REST API сервера. Его может запустить любой MCP-клиент (Claude Code, Claude Desktop, Cline, Open WebUI, LibreChat…). Он использует токен доступа к API, созданный в разделе **Моя учётная запись → Токены доступа API**; каждый вызов выполняется с правами пользователя и записывается в журнал аудита. Инструменты локальной загрузки и скачивания файлов доступны только здесь.

```json
{
  "mcpServers": {
    "sitekeep": {
      "command": "node",
      "args": ["/path/to/sitekeep/apps/mcp/dist/index.js"],
      "env": { "CDE_URL": "https://your-server", "CDE_TOKEN": "<access key>" }
    }
  }
}
```

`CDE_READ_ONLY=1` отключает инструменты записи. По умолчанию токены предназначены только для чтения; для токенов с чтением и записью нужно разрешение администратора, их можно ограничить отдельными проектами и сроком действия.

Размещаемый на сервере MCP-эндпоинт (`https://your-server/mcp`, Streamable HTTP, без локальной установки) входит в модуль Enterprise [AI](docs/modules/ai.md).

## Документация

Начните с **[карты документации](docs/MAP.md)**: что относится к Community, а что к модулю Enterprise, где находится код и какие правила действуют.

- [Установка с Docker Compose](docs/onprem/docker-compose.md) и [установочный пакет](docs/onprem/installation-bundle.md)
- [Резервное копирование](docs/onprem/backups.md), [мониторинг](docs/onprem/monitoring.md), [ресурсы сервера](docs/onprem/capacity.md)
- [Структура репозитория](docs/architecture/structure.md) и [тесты](docs/architecture/tests.md)
- [Модули и SDK](docs/modules/README.md)
- Возможности: [OpenCDE](docs/features/OPENCDE.md), [BCF](docs/features/BCF.md), [просмотр файлов](docs/features/VIEWERS.md), [конфиденциальность](docs/features/PRIVACY.md), [отчёты](docs/features/REPORTS.md), [интеграция с Office](docs/features/OFFICE_INTEGRATION.md), [поставщики ИИ](docs/features/AI_PROVIDERS.md)
- [Вся документация](docs/README.md)

## Участие в разработке и безопасность

Мы рады вкладу в проект: см. [CONTRIBUTING.md](CONTRIBUTING.md) и [кодекс поведения](CODE_OF_CONDUCT.md).
О проблемах безопасности сообщайте конфиденциально, как описано в [SECURITY.md](SECURITY.md), и никогда — в публичном issue.

## Лицензия

SiteKeep Community распространяется под [GNU Affero General Public License v3.0](LICENSE). SDK модулей
(`packages/sdk`) распространяется под MIT. Сторонние компоненты сохраняют собственные лицензии (That Open Components / Fragments: MIT,
web-ifc: MPL-2.0); все они перечислены в [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

Название SiteKeep и логотипы являются товарными знаками 7Dimensions OÜ и не покрываются AGPL; см.
[TRADEMARKS.md](TRADEMARKS.md).
