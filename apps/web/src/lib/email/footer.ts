import frDict from "@/i18n/fr.json";
import { SITE } from "@/lib/site";

export type EmailLang = "en" | "fr";

const FR = (frDict as { t: Record<string, string> }).t;
const tr = (en: string, lang: EmailLang) => (lang === "fr" ? (FR[en] ?? en) : en);

/** Public site address for links and the logo. Falls back to the live domain if the env URL isn't https. */
const BASE = SITE.url.startsWith("https://") ? SITE.url.replace(/\/$/, "") : "https://oculonstudio.com";

/**
 * Branded footer added to every automatic email the website sends.
 * Inline styles and tables only, because many email apps ignore <style> blocks.
 */
export function emailFooter(lang: EmailLang = "en") {
  const site = BASE.replace(/^https:\/\//, "");
  return `
<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin-top:32px;border-top:1px solid #D5E1E3;padding-top:20px;width:100%;max-width:560px;font-family:Arial,Helvetica,sans-serif">
  <tr>
    <td style="width:52px;vertical-align:top;padding:20px 14px 0 0">
      <img src="${BASE}/brand/oculon-mark-512.png" width="44" height="44" alt="Oculon Studio" style="display:block;border:0">
    </td>
    <td style="vertical-align:top;padding-top:20px;color:#0B1215;font-size:13px;line-height:1.5">
      <div style="font-size:15px;font-weight:bold;color:#0B1215">${SITE.name}</div>
      <div style="color:#008A7E">${tr("Vision in Motion. Intelligence at Work.", lang)}</div>
      <div style="margin-top:6px;color:#4A5A5E">
        ${tr("Calgary, Alberta", lang)} ·
        <a href="${BASE}" style="color:#008A7E;text-decoration:none">${site}</a> ·
        <a href="mailto:${SITE.email}" style="color:#008A7E;text-decoration:none">${SITE.email}</a>
      </div>
      <div style="margin-top:10px;font-size:11px;color:#7A8A8E">${tr(
        "You’re receiving this email because you contacted Oculon Studio or have an account with us.",
        lang,
      )}</div>
    </td>
  </tr>
</table>`;
}

/** Wraps an email body in a simple readable column and adds the branded footer. */
export function withFooter(html: string, lang: EmailLang = "en") {
  return `<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.6;color:#0B1215;max-width:560px">${html}${emailFooter(lang)}</div>`;
}
