/** Meeting minutes PDF (A4): attendees, agenda, decisions, actions and notes. */
import { PDFDocument, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import type { MeetingData } from "@sitekeep/shared";
import { intlLocale, tFor } from "../i18n/index.js";
import { pdfFonts } from "./pdf.js";

export interface MeetingMinutesPdfInput {
  project: { code?: string | null; name: string };
  work: { number: string; title: string; fields: Record<string, unknown> };
  meeting: MeetingData;
  userNames: Map<string, string>;
  companyNames: Map<string, string>;
  lang: string;
}

const isoDate = (v: unknown): string | null =>
  typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null;

export async function buildMeetingMinutesPdf(input: MeetingMinutesPdfInput): Promise<Uint8Array> {
  const { project, work, meeting, userNames, companyNames, lang } = input;
  const t = tFor(lang);
  const doc = await PDFDocument.create();
  const title = t("works:meeting.minutesTitle", { title: work.title });
  doc.setTitle(title);
  doc.setSubject(title);
  doc.setProducer("Нормовед.Среда");
  const { regular, bold, clean } = await pdfFonts(doc);

  const W = 595.28;
  const H = 841.89;
  const M = 48;
  const ink = rgb(0.11, 0.15, 0.2);
  const muted = rgb(0.37, 0.44, 0.5);
  const line = rgb(0.8, 0.84, 0.88);
  let page: PDFPage = doc.addPage([W, H]);
  let y = H - M;

  const newPage = () => {
    page = doc.addPage([W, H]);
    y = H - M;
  };
  const ensure = (need: number) => {
    if (y - need < M + 34) newPage();
  };
  const wrap = (s: string, width: number, size: number, font: PDFFont = regular): string[] => {
    const out: string[] = [];
    for (const para of clean(s).split(/\r?\n/)) {
      let cur = "";
      for (const word of para.split(/\s+/).filter(Boolean)) {
        const next = cur ? `${cur} ${word}` : word;
        if (font.widthOfTextAtSize(next, size) > width && cur) {
          out.push(cur);
          cur = word;
        } else cur = next;
      }
      out.push(cur);
    }
    return out;
  };
  const text = (s: string, size: number, font: PDFFont = regular, color = ink) => {
    for (const l of wrap(s, W - 2 * M, size, font)) {
      ensure(size + 5);
      page.drawText(l, { x: M, y, size, font, color });
      y -= size + 5;
    }
  };
  const heading = (s: string) => {
    y -= 6;
    ensure(24);
    page.drawText(clean(s), { x: M, y, size: 12, font: bold, color: ink });
    y -= 16;
  };

  for (const l of wrap(title, W - 2 * M, 18, bold)) {
    page.drawText(l, { x: M, y, size: 18, font: bold, color: ink });
    y -= 22;
  }
  page.drawText(clean(`${project.code ? `${project.code} · ` : ""}${project.name} · ${work.number}`), {
    x: M,
    y,
    size: 9,
    font: regular,
    color: muted,
  });
  y -= 14;
  page.drawLine({ start: { x: M, y }, end: { x: W - M, y }, thickness: 1, color: line });
  y -= 16;

  const fields = work.fields;
  const date = isoDate(fields.tarih);
  const info: string[] = [];
  if (date) info.push(new Date(`${date}T12:00:00`).toLocaleDateString(intlLocale(lang)));
  if (typeof fields.saat === "string" && fields.saat.trim()) info.push(fields.saat);
  if (typeof fields.yer === "string" && fields.yer.trim()) info.push(fields.yer);
  if (info.length) text(info.join(" · "), 10, regular, muted);

  heading(t("works:meeting.pdfAttendees"));
  if (!meeting.attendees.length) {
    text("—", 10, regular, muted);
  } else {
    for (const a of meeting.attendees) {
      const name = (a.userId && userNames.get(a.userId)) || a.name || "—";
      const company = (a.companyId && companyNames.get(a.companyId)) || a.companyText || "";
      const mark = a.present ? "✓" : "·";
      text(`${mark} ${name}${company ? ` — ${company}` : ""}`, 10);
    }
  }

  heading(t("works:meeting.pdfAgenda"));
  if (!meeting.agenda.length) {
    text("—", 10, regular, muted);
  } else {
    meeting.agenda.forEach((a, i) => text(`${i + 1}. ${a.text}${a.note ? ` — ${a.note}` : ""}`, 10));
  }

  heading(t("works:meeting.pdfMinutes"));
  const items = meeting.minutes.items;
  if (!items.length) {
    text(t("works:meeting.pdfNoItems"), 10, regular, muted);
  } else {
    items.forEach((item, i) => {
      ensure(44);
      for (const l of wrap(`${i + 1}. ${item.konu}`, W - 2 * M, 11, bold)) {
        page.drawText(l, { x: M, y, size: 11, font: bold, color: ink });
        y -= 16;
      }
      if (item.karar) text(`${t("works:meeting.pdfDecision")}: ${item.karar}`, 10);
      const owner = [item.sorumluUserId ? userNames.get(item.sorumluUserId) : null, item.sorumluCompanyId ? companyNames.get(item.sorumluCompanyId) : null]
        .filter(Boolean)
        .join(" / ");
      const due = item.termin ? new Date(`${item.termin}T12:00:00`).toLocaleDateString(intlLocale(lang)) : null;
      if (owner || due) {
        text(
          `${owner ? `${t("works:meeting.pdfOwner")}: ${owner}` : ""}${owner && due ? " · " : ""}${due ? `${t("works:meeting.pdfDue")}: ${due}` : ""}`,
          9,
          regular,
          muted,
        );
      }
      y -= 4;
    });
  }

  if (meeting.minutes.notes) {
    heading(t("works:meeting.pdfNotes"));
    text(meeting.minutes.notes, 10);
  }

  // Footer on every page.
  const pages = doc.getPages();
  pages.forEach((p, i) => {
    p.drawText(clean(`${work.number} · ${i + 1}/${pages.length}`), { x: M, y: 28, size: 8, font: regular, color: muted });
  });
  return doc.save();
}
