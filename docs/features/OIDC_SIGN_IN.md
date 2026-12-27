# Sign in with OpenID Connect

Date: 16.11.2026. Issue #85, item G-3 (Community part). This document covers signing in to SiteKeep
with an organisation's identity provider over **OpenID Connect**: Microsoft Entra ID, Keycloak, Okta,
Google Workspace, Authentik and any other provider with discovery. [Sign in with Google](GOOGLE_SIGN_IN.md)
stays as it is (environment variables, one button). SAML 2.0 and the e-mail domain rules ("SSO
required") are in [enterprise single sign-on](SSO.md). LDAP is not part of this.

Related: [sign-in security](SIGN_IN_SECURITY.md) (two-factor, locks, sessions),
[invitations](INVITATIONS.md), [privacy](PRIVACY.md) (each provider is an outbound connection),
[audit log](AUDIT_LOG.md).

---

## In short

| | |
|---|---|
| Where | **Administration → Sign-in Security → OpenID Connect Sign-in**: one or more providers |
| Flow | Authorization code with **PKCE (S256)**, `state` and `nonce`; confidential (client secret) or public clients |
| ID token | Signature against the provider's JWKS (cached one hour, downloaded again once when a token names an unknown key), `iss`, `aud` (and `azp` with several audiences), `exp`/`iat` (60 s tolerance), `nonce`. Algorithms: RS256/384/512, PS256/384/512, ES256/384/512, EdDSA, narrowed by the provider's `id_token_signing_alg_values_supported`; never `none` or HS* |
| Userinfo | Read only when the ID token has no e-mail claim; its `sub` must be the ID token's. **For provider id `normoved`, userinfo is never a source of sign-in claims** |
| Who gets in | An active account with the same e-mail address; an invited person (their open invitation is accepted); a new person only when **Create Accounts at First Sign-in** is on (off by default). **Provider id `normoved` follows the stricter block-1 rules below** |
| E-mail | Must be verified by the provider (`email_verified: true`) unless **Trust Unverified E-mail Addresses** is on; must be in the provider's allowed domains when it has a list |
| Two-factor | Applies after the provider as after a password; skipped only when **Trust the Provider's Multi-factor Sign-in** is on and the ID token's `amr` reports it. **Not skipped for `normoved`** |
| Privacy | Each provider is its own connection `oidc:<id>` in Privacy Centre → External Connections (purpose `giris:oidc`); switched off, its button disappears and every step is refused |
| Audit | `auth.oidc_login` (success), `auth.login_failed` (with `reason`, the address only as its hash), `auth.oidc_provider_created/updated/deleted` |
| Library | [`jose`](https://github.com/panva/jose) (MIT) for JWKS and JWT checks; the protocol steps are in `apps/server/src/auth/oidc.ts` |

---

## Settings of a provider

| Field | Meaning |
|---|---|
| Short Id | Lower-case letters, digits, hyphens (`entra`, `keycloak`). Part of the redirect URI and the connection id; cannot be changed |
| Display Name | Shown in the Privacy Centre and the provider list |
| Issuer URL | `https://…`; SiteKeep reads `<issuer>/.well-known/openid-configuration` and requires the document's `issuer` to be the same. `http://` only for `localhost` / `127.0.0.1` (development) |
| Client Id / Client Secret | From the provider. The secret is stored encrypted (AES-256-GCM with the installation key, `core/platform/secrets.ts`) and never shown again; leave it empty when editing to keep it. No secret: a public client (PKCE only) |
| Scopes | Default `openid email profile`; `openid` is always sent. Add `groups` (Keycloak, Okta) when the admin group is used |
| Button Label / Icon Colour | The sign-in page's button |
| Allowed E-mail Domains | Empty: any. Otherwise only these domains and their subdomains, for existing users too |
| Create Accounts at First Sign-in | Off: only existing users and invited people. On: a new person becomes a normal user of the **Company of New Accounts** |
| E-mail / Name / Groups Claim | Default `email`, `name`, `groups`. A dotted name reads a nested claim (`extension.mail`) |
| System Administrator Group | Off (empty) by default. When set, a person whose groups claim contains it becomes a system administrator at sign-in (`user.updated` with `isAdmin: true`). It is never taken away automatically: remove it under Administration → Users |
| Trust Unverified E-mail Addresses | Off by default. Turn on only when the organisation itself assigns the addresses (see Entra ID below) |
| Trust the Provider's Multi-factor Sign-in | Off by default. On: when `amr` contains `mfa`, or two methods of which one is not only knowledge (`pwd`+`otp`, `pwd`+`hwk`; not `pwd`+`kba`), SiteKeep does not ask for its own code |

**Test** reads the discovery document now and shows the issuer and the accepted algorithms.

The **redirect URI** to register at the provider is shown in the edit dialog:
`<public address>/api/v1/auth/oidc/<id>/callback`. The public address is `CDE_PUBLIC_URL`, else the
address the browser used (behind a proxy, with `CDE_TRUST_PROXY`).

---

## Who can sign in

| Situation | Result (`/login?authError=…`) |
|---|---|
| Active account with the same address (lower case) | Session, or the two-factor step; `auth.oidc_login` |
| Invited (pending) person with an open invitation | The newest open invitation is accepted (`invitation.accepted`, provider `oidc:<id>`), the account activated; `auth.oidc_login` with `invitation: true` |
| No account, creation off | `oidc_account_not_allowed` |
| No account, creation on | Account created (`user.created`, provider `oidc:<id>`) |
| Disabled account | `oidc_account_not_allowed` |
| `email_verified` not true and not trusted | `oidc_email_not_verified` |
| Address outside the allowed domains | `oidc_domain_not_allowed` |
| No e-mail claim (also not in userinfo) | `oidc_no_email` |
| State does not match the browser's flow cookie, or the cookie expired (10 minutes) | `oidc_invalid_state` |
| ID token invalid, token exchange refused, provider unreachable | `oidc_failed` |
| The person cancelled at the provider (`access_denied`) | `oidc_cancelled` |
| Provider turned off, its connection off, or all external connections off | `oidc_disabled` |

Every refusal after the provider answered writes `auth.login_failed` with `provider: "oidc:<id>"` and
`reason` (`email_not_verified`, `domain_not_allowed`, `no_account`, `no_open_invitation`,
`account_disabled`, `no_email`, or the protocol error such as `id_token_nonce`, `id_token_invalid`,
`token_http_400`). The address goes to the personal part of the log; the row keeps its hash
([audit log](AUDIT_LOG.md)).

> **Fork-specific provider id `normoved`.** It implements block 1 of the Normoved contract (TZ
> v1.2) and differs from the generic flow in this document: identity is keyed by the provider's
> immutable `sub`, not by email; the signed ID token is the only source of `shelf`/`cde` and the
> other sign-in claims; and only RS256 is accepted. See [Normoved provider (block 1)](#normoved-provider-block-1)
> below. The generic rules above apply to every other provider id.

---

## Flow

```text
/login                                    button per enabled provider (GET /auth/methods → oidc[])
  → GET /api/v1/auth/oidc/<id>/start      discovery (cached 1 h); state, nonce, PKCE verifier in an
                                          encrypted httpOnly cookie (cde_oidc, path /api/v1/auth/oidc, 10 min)
  → provider authorization endpoint       response_type=code, scope, state, nonce, code_challenge (S256)
  → GET /api/v1/auth/oidc/<id>/callback   state checked against the cookie
  → token endpoint                        code + code_verifier; client_secret_basic, or _post when only that is offered
  → JWKS                                  ID token signature, iss, aud/azp, exp, nonce
  → userinfo (only without e-mail claim)  same sub
  → users.email                           link by verified address / accept invitation / create
  → two-factor step or session            /login?twoFactor=1 or /
```

Code: `apps/server/src/auth/oidc.ts` (protocol), `auth/oidc-routes.ts` (routes, accounts),
`auth/oidc-settings.ts` (stored in `system_settings` key `auth.oidc.providers`; no table, no migration),
`packages/shared/src/platform/oidc.ts` (types and rules). Web: `features/admin/pages/AdminOidc.tsx`,
`features/auth/pages/Login.tsx`. Tests: `apps/server/test/auth/oidc.test.ts` with the local mock
provider `apps/server/test/helpers/mock-oidc.ts`; e2e `e2e/specs/oidc-sign-in.spec.ts` serves the same
mock on `127.0.0.1` (`e2e/support/oidc-provider.ts`).

---

## Normoved provider (block 1)

Provider id **exactly `normoved`** enters `apps/server/src/auth/normoved.ts`; the generic account
rules in this document do not apply to it. The other OIDC providers and SAML/Google are unchanged.
The Normoved provider is configured as usual with issuer
`https://app.normoved.ru/oauth/normoved`, client id `sitekeeper`, scopes `openid email profile`,
`createAccounts=true`, empty allowed domains / admin group / default company and both trust
switches off. Its production callback is
`https://app.normoved.ru/api/v1/auth/oidc/normoved/callback`.

### Identity, claims and migration

- Only the **signed ID-token payload** is read for `email`, `email_verified`, `name`, `shelf` and
  `cde`. `userinfo` is not their source. A missing or non-boolean `shelf`/`cde` is `false`;
  `cde=true` with `shelf=false` is stored as `shelf=true` and logged as a warning.
- `sub`, `email`, `email_verified`, `name`, `shelf`, `cde` and `nonce` must be present in the
  token. Only **RS256** is accepted for this provider. SiteKeep's own two-factor step is never
  skipped for `normoved`, whatever the provider settings say.
- A user has `users.external_provider = "normoved"`, `users.external_subject = sub`,
  `normoved_shelf` and `normoved_cde`. Migration `0091_normoved_identity.sql` adds these columns
  and a partial unique index on `(external_provider, external_subject)`. The internal user id
  remains unchanged.
- The lookup key is `(external_provider, external_subject)`, not email. A changed verified email
  updates the contact email only when no other account owns it; otherwise the old email remains
  and sign-in still works.

| Situation | Result |
|---|---|
| Bound active user, any `cde` | Signs in. `cde=false` is saved; block 3 normalizes that user's project memberships to the Observer role (system-admin access is left alone) |
| Bound `disabled=true` and not pending | `normoved_account_disabled`, no session |
| Bound `pending=true` with an open invitation | Invitation is accepted as **Observer**, then sign-in; the verified email must match the invited address |
| Bound or unbound pending without an open invitation | `normoved_no_access` |
| Not bound, email belongs to an active local admin and owner bootstrap matches | That local admin is linked once to `(normoved, sub)`; audit `user.updated` with `externalIdentityLinked` |
| Not bound, email belongs to another account | `normoved_identity_conflict`; no automatic email linking |
| Not bound, no email owner, `cde=true` | JIT shadow user: random password, no company/project roles, `isAdmin=false` unless bootstrap |
| Not bound, pending user with matching verified email and open invitation | Existing invitation is accepted as **Observer**, `provider/sub` are linked; a new invitee is explicitly `cde=false` |
| Not bound, no invitation, `cde=false` | `normoved_no_access`, no user and no session (a matching owner bootstrap is the narrow exception) |
| Missing/unverified email | `normoved_no_email` / `normoved_email_not_verified` |
| Invalid state, token exchange, signature, issuer, audience or RS256 | `normoved_oidc_failed` |

The generic `sso_required` domain rule still applies. `adminGroup` and `defaultCompanyId` do not
apply to this provider path. Email is never used to take over an account with another `sub` or
another provider.

### Bootstrap

- `SITEKEEP_ADMIN_SUB=<Normoved sub>` is the preferred bootstrap and is scoped to provider id
  `normoved` only. A matching new user is created as administrator; a matching existing user can
  be promoted and the link is audited.
- `SITEKEEP_ADMIN_EMAIL=<verified email>` is a **one-time fallback**. When a matching bootstrap
  creates or links the administrator account, SiteKeep saves
  `auth.normoved_admin_bootstrap_used=true`; the email variable is ignored afterwards, even if the
  later privacy-notice or 2FA step has not been completed yet. If the email already belongs to a
  local administrator, that account can be linked once; if it belongs to a non-admin, it is an
  `normoved_identity_conflict` and is not linked. A missing sub or a rejected attempt does not
  consume the fallback.
- `SITEKEEP_ADMIN_SUB` and `SITEKEEP_ADMIN_EMAIL` are read only by the `normoved` path; another
  OIDC provider's identical `sub` gets no administrator right. `ADMIN_EMAIL`/`ADMIN_PASSWORD` of
  an existing installation remain for the local `/login?local=1` break-glass until OIDC is
  verified.

### Return path, privacy notice and the sign-in page

- `returnTo` is accepted only as a relative in-app path (no scheme, `//host`, backslashes or
  control characters). It is kept in the encrypted `cde_oidc` flow cookie and, when 2FA is needed,
  in the signed `cde_2fa` challenge cookie. The successful `verify`/`enrol` response carries it
  back; the web page navigates there instead of `/`.
- If the privacy notice is required, SiteKeep keeps `returnTo` in a short-lived encrypted cookie
  and redirects to the notice. After acceptance it starts OIDC again (the old code is already
  spent) and then returns to the original path. The notice is never bypassed.
- In block 1 there is no auto-start of OIDC. `/login` shows an explicit Normoved button;
  `/login?local=1` shows the local break-glass password + 2FA form while the Normoved provider is
  active. A successful sign-out shows the signed-out page and does not start the provider again.

### Scope boundary and tests

Block 1 stores and returns `shelf`/`cde`. Block 2 enforces `normoved_cde` for paid project
actions on the SiteKeep side: see [Normoved CDE: серверный гейт](NORMOVED_CDE_GATE.md). Block 3
adds the free Observer invitation flow and demotes a non-paying member to Observer:
[Normoved Observer](NORMOVED_OBSERVER.md). The shelf gate itself and the new invitation/Viewer
scenarios on the Normoved side belong to the surrounding Normoved blocks.

Code: `apps/server/src/auth/normoved.ts` (account path), `auth/oidc-routes.ts` and `auth/oidc.ts`
(raw-ID-token claims, returnTo, RS256), `auth/session.ts` + `auth/security-routes.ts` (2FA return),
`apps/web/src/features/auth/pages/Login.tsx`. Tests:
`apps/server/test/auth/normoved-oidc.test.ts`; the generic provider suite remains in
`apps/server/test/auth/oidc.test.ts`. Production procedure:
[Normoved production runbook](../onprem/NORMOVED_PRODUCTION_RUNBOOK.md).

---

## Example: Microsoft Entra ID

1. Entra admin centre → **App registrations → New registration**. Supported account types: this
   organisational directory only. Redirect URI (Web): the one SiteKeep shows,
   e.g. `https://cde.contoso.com/api/v1/auth/oidc/entra/callback`.
2. **Certificates & secrets → New client secret**; copy the value.
3. **Token configuration → Add optional claim → ID → `email`** (and `upn` if wanted). For the admin
   group: **Add groups claim** (security groups; the claim carries group object ids).
4. In SiteKeep:

| Field | Value |
|---|---|
| Short Id | `entra` |
| Issuer URL | `https://login.microsoftonline.com/<tenant-id>/v2.0` |
| Client Id | Application (client) ID |
| Client Secret | the secret value |
| Scopes | `openid email profile` |
| E-mail Claim | `email`, or `preferred_username` when every user's UPN is their e-mail address |
| Allowed E-mail Domains | the tenant's verified domains, e.g. `contoso.com` |
| Trust Unverified E-mail Addresses | **on** — Entra ID does not send `email_verified`. Keep the domain list to the tenant's own verified domains so that an address cannot be claimed from outside |
| System Administrator Group | the group's object id (optional) |
| Trust the Provider's Multi-factor Sign-in | on if Conditional Access requires MFA (Entra sends `amr: ["pwd", "mfa"]`) |

Multi-tenant (`/common`, `/organizations`) issuers are not supported: the discovery document's
issuer contains `{tenantid}` and does not match.

## Example: Keycloak

1. Realm → **Clients → Create client**: OpenID Connect, client id `sitekeep`, **Client authentication
   on** (confidential), **Standard flow** on, everything else off. Valid redirect URIs: the one SiteKeep
   shows. Advanced → **Proof Key for Code Exchange Code Challenge Method: S256**.
2. **Credentials** tab: copy the client secret.
3. Optional admin group: **Client scopes → sitekeep-dedicated → Add mapper → Group Membership**, token
   claim name `groups`, *Full group path* off, *Add to ID token* on.
4. In SiteKeep:

| Field | Value |
|---|---|
| Short Id | `keycloak` |
| Issuer URL | `https://sso.contoso.com/realms/<realm>` |
| Client Id / Secret | `sitekeep` / the secret |
| Scopes | `openid email profile` |
| E-mail / Name / Groups Claim | `email` / `name` / `groups` |
| Trust Unverified E-mail Addresses | off — Keycloak sends `email_verified` (set users' e-mail as verified, or turn on "Verify email" in the realm) |
| System Administrator Group | e.g. `sitekeep-admins` (optional) |

Keycloak sends `amr` only with an authentication flow that sets it; without it the SiteKeep
two-factor step applies as usual.

## Other providers

- **Okta:** issuer `https://<org>.okta.com` (or a custom authorization server
  `https://<org>.okta.com/oauth2/default`); add the `groups` scope and a groups claim for the admin group.
- **Google Workspace:** issuer `https://accounts.google.com`, scopes `openid email profile`, allowed
  domain = the Workspace domain. (Google's own button from the environment keeps working too.)
- **Authentik:** issuer `https://auth.contoso.com/application/o/<slug>` (the trailing slash is removed).

---

## Notes

- The flow cookie is encrypted and authenticated with a key derived from the installation key; it is
  bound to the provider id and expires after 10 minutes. A state mismatch never reaches the provider.
- Requests to the provider have a 10-second timeout and do not follow redirects.
- Changing or deleting a provider clears its cached discovery document and keys. Deleting a provider
  keeps its accounts; its connection disappears from the Privacy Centre.
- Accounts created at sign-in get a random password: they sign in through the provider (an
  administrator can set a password under Administration → Users). An OIDC sign-in never changes an
  existing password.
- The administrator's two-factor rule (Administration → Sign-in Security) counts for OIDC sign-ins:
  "all" makes a person without two-factor enrol after the provider, unless the provider's MFA is trusted
  and asserted.
