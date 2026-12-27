# Normoved OIDC — production deployment runbook

Status: **draft 0.1, 27.12.2026. Not yet executed on production.**
Scope: production origin `https://app.normoved.ru`, SiteKeep fork `main` at or after block 1
(`3763733` plus the compose pass-through in `582f57c`).

This runbook covers **block 1**: the Normoved OIDC provider, external identity, the last
`shelf`/`cde` claims and the owner bootstrap. The SiteKeep-side block 2 `normoved_cde` write gate
is implemented — see [Normoved CDE: серверный гейт](../features/NORMOVED_CDE_GATE.md). This
runbook does not cover the Normoved `/shelf`/word-export gates, the Viewer role/invitation UI
(block 3), removing other sign-in methods or back-channel logout. Those are separate changes.

Normoved is the OIDC provider and the source of truth for accounts and subscriptions. SiteKeep
remains the owner of projects, roles, folders and permissions.

> Never put the client secret or an authorization code in this document, Git, chat or an issue.
> Enter the secret only in the SiteKeep OIDC provider form; SiteKeep stores it encrypted with the
> installation key. Request logs redact OIDC `code` and `state`.

## 1. Pre-flight

Confirm with the Normoved operator:

- issuer: `https://app.normoved.ru/oauth/normoved`;
- discovery returns issuer above, RS256 only, PKCE S256 and `client_secret_basic`/`_post`;
- client id: `sitekeeper`;
- client secret is delivered through the agreed out-of-band channel;
- the exact production callback is in the provider's allowlist:
  `https://app.normoved.ru/api/v1/auth/oidc/normoved/callback`;
- the owner has a verified Normoved email and `shelf=true`, `cde=true` in the signed ID token;
- the owner's immutable `sub` is known, or the verified owner email is accepted for the one-time
  email fallback.

On the SiteKeep host:

- DNS and TLS for `https://app.normoved.ru` work; the reverse proxy sends SiteKeep's routes to the
  SiteKeep app and leaves `/oauth/normoved/*` with Normoved;
- the local break-glass administrator still exists and has its password and 2FA available;
- a recent database backup exists (and is checked, not only created);
- the existing `main` checkout is clean and the previous image can be tagged for rollback.

If this is a fresh production installation, finish the local bootstrap first (`ADMIN_EMAIL` /
`ADMIN_PASSWORD` or the installer), sign in at `/login?local=1` and set the OIDC provider up using
that administrator. Do not begin with a database without an administrator.

## 2. Record the current state and back up

In the SiteKeep checkout on the production host:

```bash
cd <sitekeep-checkout>
git status --porcelain           # must be empty
git rev-parse --short HEAD       # record the previous revision
docker image tag sitekeep-local:community sitekeep-local:pre-normoved-oidc

BACKUP_DIR="$HOME/sitekeep-backups"
mkdir -p "$BACKUP_DIR"
docker compose exec -T db pg_dump -U cde -d cde \
  | gzip > "$BACKUP_DIR/prod-pre-normoved-$(date +%Y%m%d-%H%M%S).sql.gz"
ls -lh "$BACKUP_DIR"/prod-pre-normoved-*.sql.gz | tail -1
```

The image name/tag may differ if production uses another compose file; in that case tag the actual
app image and use the same compose file in every command below.

## 3. Variables on the production host

Update `.env` (or the environment source used by the production compose):

```dotenv
CDE_PUBLIC_URL=https://app.normoved.ru
SECURE_COOKIES=1
# Keep the existing CDE_TRUST_PROXY value for the real reverse proxy; do not copy a broad value.
SITEKEEP_ADMIN_SUB=<owner's Normoved UUID>
# One-time alternative when the UUID is not known yet:
# SITEKEEP_ADMIN_EMAIL=<owner's verified Normoved email>
```

`SITEKEEP_ADMIN_SUB` has priority and applies only to the OIDC provider whose id is exactly
`normoved`. `SITEKEEP_ADMIN_EMAIL` is a one-time fallback: after the first successful bootstrap
sign-in SiteKeep stores the fact of use and ignores the email fallback from then on. Keep
`ADMIN_EMAIL` / `ADMIN_PASSWORD` of the existing local administrator for break-glass until the OIDC
sign-in is verified; do not delete the local administrator as part of this deployment.

The stock compose file passes these variables to the `app` container since `582f57c`. If
production has its own compose file, add the same three variables to the `app.environment` block
before recreating the container.

## 4. Deploy the application

```bash
git pull --ff-only
git log -1 --oneline
docker compose build app
docker compose up -d --force-recreate app
docker compose logs --tail=100 app
docker compose exec -T db psql -U cde -d cde -c "\d users" \
  | grep -E 'external_provider|external_subject|normoved_shelf|normoved_cde'
```

Migration `0091_normoved_identity.sql` is applied automatically when the app starts. It adds the
four columns and the partial unique index on `(external_provider, external_subject)`.

Check the service:

```bash
curl -fsS https://app.normoved.ru/api/v1/auth/methods
```

Before the provider is configured it still lists the existing methods; after step 5 it must include
`"id":"normoved"`.

## 5. Configure the Normoved provider in SiteKeep

Open `https://app.normoved.ru/login?local=1`, sign in as the existing local break-glass
administrator, then go to **Administration → Sign-in Security → OpenID Connect Sign-in** and
create a provider:

| Field | Value |
|---|---|
| Short id | `normoved` |
| Display name | `Нормовед` |
| Issuer URL | `https://app.normoved.ru/oauth/normoved` |
| Client id | `sitekeeper` |
| Client secret | from the agreed out-of-band file; never paste it into a ticket or chat |
| Scopes | `openid email profile` |
| Enabled | on |
| Create accounts at first sign-in | on |
| Allowed e-mail domains | empty |
| E-mail / Name claim | `email` / `name` |
| Trust unverified e-mail | off |
| Trust provider's multi-factor sign-in | off |
| System administrator group | empty |
| Default company | empty |

The dialog's redirect URI must be exactly:

```text
https://app.normoved.ru/api/v1/auth/oidc/normoved/callback
```

The `normoved` provider is a special, stricter OIDC path: it ignores the administrator group and
reads the account keys from the signed ID token only. The generic OIDC documentation still applies
to all other provider ids.

After saving:

```bash
curl -fsS https://app.normoved.ru/api/v1/auth/methods
```

The result must include the `normoved` button. If it does not, check the provider is enabled and
its Privacy Centre connection `oidc:normoved` is on.

## 6. First owner sign-in

Use a private browser window at `https://app.normoved.ru/login` and press **Войти через
Нормовед**. Complete the Normoved sign-in in the same tab. The owner must have a verified email
and the signed ID-token claims `shelf=true`, `cde=true`.

If the Normoved magic-link landing page stays on `normoved.ru` instead of redirecting back, press
**Войти через Нормовед** again in SiteKeep while the Normoved session is active. The email
magic-link handler currently loses the OAuth `next` path; this belongs to the Normoved login flow
and is recorded as a follow-up for the provider team. Never paste a magic-link token or the
callback URL with `code` into SiteKeep manually.

Verify the result:

```bash
docker compose exec -T db psql -U cde -d cde -c \
"select email, external_provider, external_subject, normoved_shelf, normoved_cde, is_admin, disabled
 from users order by created_at;"
```

Expected for the owner: `external_provider=normoved`, a non-null `external_subject`,
`normoved_shelf=true`, `normoved_cde=true`, `is_admin=true`. If the owner email belonged to the
existing local administrator, that account is linked to `(normoved, sub)`. If the existing local
administrator has another email, a new OIDC administrator is created and the existing local
administrator remains break-glass.

After success the one-time email fallback is consumed (stored in `system_settings` under
`auth.normoved_admin_bootstrap_used`). Replacing `SITEKEEP_ADMIN_EMAIL` with
`SITEKEEP_ADMIN_SUB` is recommended; this can be done before or after the first sign-in.

## 7. Post-deploy checks

- `/login` shows the explicit Normoved button; it does not redirect to Normoved on page load.
- `/login?local=1` still opens the local break-glass form; the old administrator can sign in with
  password and 2FA.
- `Выйти` shows the signed-out page (“Вы вышли”) and the provider is not started automatically.
- A second OIDC sign-in with the same `sub` opens the same SiteKeep account; it does not create a
  duplicate by email.
- `auth.oidc_login` and `auth.login_failed` rows appear in the audit log with provider
  `normoved` / `oidc:normoved` as appropriate. The log must not contain a client secret, ID token
  or authorization code.
- Existing projects, roles and memberships are unchanged.

## 8. Rollback

The database migration is additive; do not drop the new columns during an application rollback.

If the deployment fails before the provider is configured, switch back to the previous image and
recreate the app (use the actual image name if production differs):

```bash
docker image tag sitekeep-local:pre-normoved-oidc sitekeep-local:community
docker compose up -d --no-build --force-recreate app
docker compose logs --tail=80 app
```

If the provider has already been configured, **disable/remove the `normoved` provider in SiteKeep
before starting code older than block 1**. Older releases treat any OIDC provider as the generic
email-based flow and must not handle the Normoved provider. If that is not possible, restore the
pre-deployment database backup instead. Do not leave the provider enabled while running pre-block-1
code.

## 9. Troubleshooting

| Symptom | Check / action |
|---|---|
| After Normoved login the browser stays on `normoved.ru` | The magic-link landing lost OAuth `next`; press the SiteKeep button again with the Normoved session active. If it keeps happening, report the lost `next` to the Normoved provider team. |
| `/login?authError=normoved_no_access` | New user has `cde=false` without an invitation, or the bootstrap email/sub does not match. Check `SITEKEEP_ADMIN_EMAIL` / `SITEKEEP_ADMIN_SUB` in the app container, the ID-token claims and the pending invitation. |
| `/login?authError=normoved_identity_conflict` | The verified email belongs to another SiteKeep account (or another provider). Do not auto-link; check which email Normoved returns and use the owner's matching email/sub. Administrators can resolve the account later. |
| `/login?authError=normoved_email_not_verified` | Normoved returned `email_verified` other than true; fix the account at the provider. |
| `/login?authError=normoved_oidc_failed` | Check SiteKeep's `OpenID Connect sign-in failed` log line, issuer/redirect URI allowlist, RS256, client id and secret. The address does not mean the secret is necessarily wrong. |
| `/login?twoFactor=1` | Not an error: enter the SiteKeep 2FA code. `returnTo` is carried in the signed challenge and returned after verify. |
| No `auth.login_failed` row and no callback request | The browser never reached SiteKeep. Check the Normoved redirect and the `/oauth/normoved/*` reverse-proxy route. |
| Login succeeds but `normoved_shelf` / `normoved_cde` are false | Normoved did not sign the claims as `true`; they are stored as false. Update the owner's claims at the provider. |
| Owner is logged in but is not administrator | Check `SITEKEEP_ADMIN_EMAIL`/`SITEKEEP_ADMIN_SUB` inside the container, whether the email belongs to an existing local administrator, and whether the email bootstrap was already consumed. |

The exact refusal reason is in the audit table:

```bash
docker compose exec -T db psql -U cde -d cde -c \
"select at, details->>'provider' as provider, details->>'reason' as reason
 from audit_log where action = 'auth.login_failed' order by at desc limit 10;"
```

## 10. Open items after this draft

- Run this runbook once on production and record the real checkout path, compose file, proxy rule
  and backup directory here.
- Resolve the Normoved magic-link `next` behaviour with the provider team.
- Block 2: Normoved-side `/shelf` gate, word-export gate and return `next` handling remain on
the provider side. The SiteKeep-side `normoved_cde` checks for paid project actions are now in
this release: after deployment, users with `normoved_cde=false` (including a local break-glass
admin) keep their roles and read access but cannot make paid project writes.
- Block 3: new invitation/Viewer flows and manual linking of ordinary accounts.
- Rotation of the client secret, unified logout and removal of the other sign-in methods are out of
  block 1.
