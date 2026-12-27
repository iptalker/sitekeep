/**
 * Normoved sign-in: the provider's immutable subject is the account key, its ID-token claims carry
 * the Shelf/Environment entitlements, and block 1 deliberately changes no project rights.
 *
 * The generic OIDC/saml federation in federated.ts keeps its email-based behaviour. Only the
 * provider id "normoved" uses this stricter path: cde=true may JIT-create a shadow account,
 * cde=false does not create a new account and needs an existing invitation, and the verified email
 * of a local bootstrap administrator is the single narrow exception for linking an existing account.
 */
import type { FastifyReply } from "fastify";
import { and, eq, ne, sql } from "drizzle-orm";
import type { ResolvedDeps } from "../app/deps.js";
import { audit } from "../core/platform/audit.js";
import { hashPassword, newToken } from "../core/security/auth.js";
import { normalizeCdeFalseRoles } from "../core/security/cde-roles.js";
import { getSetting, putSetting } from "../ai/settings.js";
import type { Db } from "../db/index.js";
import { users } from "../db/schema.js";
import { refreshSeats } from "../license/state.js";
import { checkPrivacyNotice, recordPrivacyNotice } from "../privacy/notice.js";
import type { FederatedResult } from "./federated.js";
import { googleDisplayName } from "./google-settings.js";
import { acceptInvitationOfUser } from "./invitations.js";
import { afterFirstFactor } from "./session.js";
import { ssoBlocks } from "./sso-domains.js";

const PROVIDER_ID = "normoved";
const IDP = `oidc:${PROVIDER_ID}`;
const BOOTSTRAP_USED_KEY = "auth.normoved_admin_bootstrap_used";

export interface NormovedIdentity {
  email: string;
  sub: string;
  name: string;
  shelf: boolean;
  cde: boolean;
  returnTo?: string | null;
}

type BootstrapMode = "sub" | "email";
type UserRow = typeof users.$inferSelect;

function refused(code: string, reason: string): FederatedResult {
  return { refused: { code, reason } };
}

function privacyRequired(): FederatedResult {
  return { redirect: "/login?authError=privacy_notice_required" };
}

async function bySubject(db: Db, sub: string): Promise<UserRow | null> {
  const [row] = await db
    .select()
    .from(users)
    .where(and(eq(users.externalProvider, PROVIDER_ID), eq(users.externalSubject, sub)))
    .limit(1);
  return row ?? null;
}

async function byEmail(db: Db, email: string): Promise<UserRow | null> {
  const [row] = await db
    .select()
    .from(users)
    .where(sql`lower(${users.email}) = ${email}`)
    .limit(1);
  return row ?? null;
}

/**
 * The only email-based bootstrap fallback: it works until an administrator was linked by a
 * successful bootstrap sign-in, and never for another OIDC provider. The subject variable remains
 * valid after that; it always belongs to the normoved provider only.
 */
async function bootstrapMode(db: Db, id: NormovedIdentity): Promise<BootstrapMode | null> {
  const envSub = process.env.SITEKEEP_ADMIN_SUB?.trim() ?? "";
  if (envSub && envSub === id.sub) return "sub";
  const envEmail = process.env.SITEKEEP_ADMIN_EMAIL?.trim().toLowerCase() ?? "";
  const used = await getSetting<boolean>(db, BOOTSTRAP_USED_KEY, false);
  if (envEmail && !used && envEmail === id.email) return "email";
  return null;
}

async function rememberBootstrapUsed(db: Db, userId: string): Promise<void> {
  await putSetting(db, BOOTSTRAP_USED_KEY, true, userId);
}

/** A verified new email is updated only when another SiteKeep account does not own it. */
async function updateEmailIfFree(db: Db, user: UserRow, email: string): Promise<UserRow> {
  if (user.email === email) return user;
  const lower = email.toLowerCase();
  const [taken] = await db
    .select({ id: users.id })
    .from(users)
    .where(and(sql`lower(${users.email}) = ${lower}`, ne(users.id, user.id)))
    .limit(1);
  if (taken) return user;
  try {
    const [updated] = await db.update(users).set({ email: lower }).where(eq(users.id, user.id)).returning();
    return updated ?? user;
  } catch {
    // A parallel request claimed the address; the old contact email remains and sign-in continues.
    return user;
  }
}

async function createNormovedAccount(
  db: Db,
  id: NormovedIdentity,
  isAdmin: boolean,
): Promise<UserRow> {
  const [created] = await db
    .insert(users)
    .values({
      email: id.email,
      name: googleDisplayName(id.email, id.name),
      passwordHash: await hashPassword(newToken("secret")),
      isAdmin,
      externalProvider: PROVIDER_ID,
      externalSubject: id.sub,
      normovedShelf: id.shelf,
      normovedCde: id.cde,
    })
    .returning();
  await refreshSeats(db);
  await audit(db, {
    userId: created!.id,
    action: "user.created",
    targetType: "user",
    targetId: created!.id,
    details: { provider: IDP, domain: id.email.slice(id.email.lastIndexOf("@") + 1), ...(isAdmin && { isAdmin: true }) },
  });
  return created!;
}

export async function normovedSignIn(
  deps: ResolvedDeps,
  reply: FastifyReply,
  id: NormovedIdentity,
  noticeAck: number | null | undefined,
): Promise<FederatedResult> {
  const { db } = deps;
  if (await ssoBlocks(db, id.email, IDP)) return refused("sso_required", "sso_required_other_provider");

  const bootstrap = await bootstrapMode(db, id);
  let user = await bySubject(db, id.sub);
  if (user?.disabled && !user.pending) return refused("normoved_account_disabled", "account_disabled");
  let created = false;
  let invitation = false;
  let linkedAudited = false;
  let notice = user ? await checkPrivacyNotice(db, user.id, noticeAck) : null;
  if (notice && !notice.ok) return privacyRequired();

  if (user) {
    if (user.pending) {
      if (user.email.toLowerCase() !== id.email.trim().toLowerCase()) return refused("invitation_email_mismatch", "email_mismatch");
      user = await acceptInvitationOfUser(db, user.id, { name: id.name || null, provider: IDP });
      if (!user) return refused("normoved_no_access", "no_open_invitation");
      invitation = true;
    }
    user = await updateEmailIfFree(db, user, id.email);
  } else {
    const emailOwner = await byEmail(db, id.email);
    if (emailOwner) {
      if (emailOwner.disabled && !emailOwner.pending) return refused("normoved_account_disabled", "account_disabled");
      notice = await checkPrivacyNotice(db, emailOwner.id, noticeAck);
      if (!notice.ok) return privacyRequired();
      const otherIdentity =
        (emailOwner.externalProvider !== null && emailOwner.externalProvider !== PROVIDER_ID) ||
        (emailOwner.externalSubject !== null && emailOwner.externalSubject !== id.sub);
      if (otherIdentity) return refused("normoved_identity_conflict", "identity_mismatch_email");
      if (emailOwner.pending) {
        // The existing invitation path is kept unchanged: no role/cde filter, then link the subject.
        user = await acceptInvitationOfUser(db, emailOwner.id, { name: id.name || null, provider: IDP });
        if (!user) return refused("normoved_no_access", "no_open_invitation");
        invitation = true;
      } else if (bootstrap && emailOwner.isAdmin && !emailOwner.externalProvider && !emailOwner.externalSubject) {
        // The sole exception for linking an existing local administrator.
        user = emailOwner;
        await audit(db, {
          userId: user.id,
          action: "user.updated",
          targetType: "user",
          targetId: user.id,
          details: { provider: IDP, externalIdentityLinked: true, bootstrap },
        });
        linkedAudited = true;
      } else {
        return refused("normoved_identity_conflict", "identity_mismatch_email");
      }
    } else if (id.cde || bootstrap) {
      try {
        user = await createNormovedAccount(db, id, bootstrap !== null);
        created = true;
      } catch {
        const raced = await bySubject(db, id.sub);
        if (!raced || raced.disabled) return refused("normoved_identity_conflict", "identity_conflict");
        user = raced;
      }
    } else {
      return refused("normoved_no_access", "no_access");
    }
  }

  if (!user) return refused("normoved_no_access", "no_account");

  const linkedIdentity = user.externalProvider !== PROVIDER_ID || user.externalSubject !== id.sub;
  let promoted = false;
  if (bootstrap && !user.isAdmin) {
    // The bootstrap env is the only source of system administrator rights for an OIDC account.
    const [promotedUser] = await db.update(users).set({ isAdmin: true }).where(eq(users.id, user.id)).returning();
    if (promotedUser) user = promotedUser;
    promoted = true;
    await audit(db, {
      userId: user.id,
      action: "user.updated",
      targetType: "user",
      targetId: user.id,
      details: { isAdmin: true, provider: IDP, bootstrap, ...(linkedIdentity && { externalIdentityLinked: true }) },
    });
  } else if (linkedIdentity && !linkedAudited) {
    await audit(db, {
      userId: user.id,
      action: "user.updated",
      targetType: "user",
      targetId: user.id,
      details: { provider: IDP, externalIdentityLinked: true },
    });
  }

  const [updated] = await db
    .update(users)
    .set({
      externalProvider: PROVIDER_ID,
      externalSubject: id.sub,
      normovedShelf: id.shelf,
      normovedCde: id.cde,
    })
    .where(eq(users.id, user.id))
    .returning();
  if (updated) user = updated;

  // A successful bootstrap sign-in consumes the email fallback. The subject env remains scoped to normoved.
  if (bootstrap) await rememberBootstrapUsed(db, user.id);

  notice ??= await checkPrivacyNotice(db, user.id, noticeAck);
  if (!notice.ok) return privacyRequired();
  await recordPrivacyNotice(db, user.id, notice.accept, invitation ? "invitation_oidc" : "oidc");
  if (!id.cde && !user.isAdmin) await normalizeCdeFalseRoles(db, user.id);

  const challenge = await afterFirstFactor(
    deps,
    user,
    reply,
    { provider: "oidc", idp: PROVIDER_ID, ...(invitation && { invitation: true }) },
    { providerMfa: false, returnTo: id.returnTo ?? null },
  );
  if (challenge) return { redirect: "/login?twoFactor=1" };
  deps.signInSecurity.succeed(id.email);
  await audit(db, {
    userId: user.id,
    action: "auth.oidc_login",
    details: {
      provider: PROVIDER_ID,
      ...(created && { provisioned: true }),
      ...(invitation && { invitation: true }),
      ...(promoted && { bootstrap }),
    },
  });
  return { redirect: id.returnTo ?? "/" };
}
