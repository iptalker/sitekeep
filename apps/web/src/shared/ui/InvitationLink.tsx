/** An invitation link the inviter hands over when no e-mail was sent (docs/features/INVITATIONS.md). */
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { InvitationDeliveryDto } from "@sitekeep/shared";
import { copyText } from "../lib/clipboard";

export function InvitationLink({ email, delivery }: { email: string; delivery: InvitationDeliveryDto }) {
  const { t } = useTranslation("auth");
  const [copied, setCopied] = useState(false);
  const [copyFailed, setCopyFailed] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  if (delivery.mailed) return <span className="badge ok">{t("invite.link.mailed")}</span>;
  if (!delivery.url) return null;
  async function copy() {
    setCopyFailed(false);
    const ok = await copyText(delivery.url!, input.current);
    setCopied(ok);
    setCopyFailed(!ok);
  }
  return (
    <div className="stack" style={{ gap: 4 }} data-testid="invitation-link" data-email={email}>
      <div className="invite-link">
        <input
          ref={input}
          readOnly
          value={delivery.url}
          aria-label={t("invite.link.label", { email })}
          onFocus={(e) => e.currentTarget.select()}
        />
        <button type="button" className="small" onClick={() => void copy()}>
          {copied ? t("invite.link.copied") : t("invite.link.copy")}
        </button>
      </div>
      {copyFailed && (
        <span className="muted small" role="alert">
          {t("invite.link.copyFailed")}
        </span>
      )}
      <span className="muted small">{t(`invite.link.reasons.${delivery.mailSkipped ?? "smtp_not_configured"}`)}</span>
    </div>
  );
}
