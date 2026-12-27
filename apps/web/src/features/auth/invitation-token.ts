/**
 * The token of an invitation link (/invite#<token>): everything after "#". The fragment never
 * reaches the server, so the token is not in request logs or referrers.
 */
export function invitationToken(hash: string): string {
  try {
    return decodeURIComponent(hash.replace(/^#/, "").replace(/^token=/, "")).trim();
  } catch {
    return "";
  }
}

const TOKEN_KEY = "sitekeep.inviteToken";
const OIDC_RETURN_KEY = "sitekeep.inviteOidc";

/** Reads the token from #fragment, saving it for the full-page OIDC round trip; falls back to sessionStorage. */
export function readInvitationToken(hash = typeof window === "undefined" ? "" : window.location.hash): string {
  const fromHash = invitationToken(hash);
  try {
    if (fromHash) sessionStorage.setItem(TOKEN_KEY, fromHash);
    return fromHash || sessionStorage.getItem(TOKEN_KEY) || "";
  } catch {
    return fromHash;
  }
}

export function clearInvitationToken(): void {
  try {
    sessionStorage.removeItem(TOKEN_KEY);
  } catch {
    /* storage blocked */
  }
}

/** The page returns from the Normoved flow; the next invitation page visit sends the signed-in user home. */
export function markInviteOidc(): void {
  try {
    sessionStorage.setItem(OIDC_RETURN_KEY, "1");
  } catch {
    /* storage blocked */
  }
}

export function takeInviteOidcReturn(): boolean {
  try {
    const returned = sessionStorage.getItem(OIDC_RETURN_KEY) === "1";
    sessionStorage.removeItem(OIDC_RETURN_KEY);
    return returned;
  } catch {
    return false;
  }
}
