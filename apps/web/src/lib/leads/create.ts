import "server-only";
import { getDb, leads } from "@axion/db";
import { escapeHtml, sendEmail } from "@/lib/email/send";

export interface NewLead {
  name: string;
  email: string;
  company?: string;
  phone?: string;
  smsConsent?: boolean;
  service: string;
  budget?: string;
  details?: string;
  source: "contact_form" | "ai_chat" | "quote_modal";
}

/** Saves a lead, emails the team (LEADS_NOTIFY_EMAIL) and sends the visitor a receipt. */
export async function createLead(data: NewLead) {
  const referenceId = `AX-${Math.floor(100000 + Math.random() * 900000)}`;

  const db = getDb();
  if (db) {
    await db.insert(leads).values({
      referenceId,
      name: data.name,
      email: data.email.toLowerCase(),
      company: data.company || null,
      phone: data.phone || null,
      // Proof of SMS opt-in (CASL / carrier rules): only when a phone was given and the box was checked.
      smsConsentAt: data.smsConsent && data.phone ? new Date() : null,
      service: data.service,
      budget: data.budget || null,
      details: data.details || null,
      source: data.source === "ai_chat" ? "ai_chat" : "contact_form",
    });
  }

  const notifyTo = process.env.LEADS_NOTIFY_EMAIL;
  await Promise.all([
    notifyTo
      ? sendEmail({
          to: notifyTo,
          footer: false, // internal alert to the team
          replyTo: data.email,
          subject: `New lead ${referenceId}: ${data.name} — ${data.service}${data.source === "ai_chat" ? " (website chat)" : ""}`,
          html: `<p><b>${escapeHtml(data.name)}</b> (${escapeHtml(data.email)})${data.company ? ` · ${escapeHtml(data.company)}` : ""}${data.phone ? ` · ${escapeHtml(data.phone)}${data.smsConsent ? " (SMS opt-in ✓)" : " (no SMS consent)"}` : ""}</p>
<p>Service: ${escapeHtml(data.service)}<br/>Budget: ${escapeHtml(data.budget ?? "")}</p><p>${escapeHtml(data.details ?? "").replace(/\n/g, "<br/>")}</p>`,
        })
      : null,
    sendEmail({
      to: data.email,
      subject: `We received your message (${referenceId})`,
      html: `<p>Hi ${escapeHtml(data.name.split(" ")[0])},</p><p>Thanks for reaching out to Oculon Studio. We’ll reply within one business day.</p><p>Your reference: <b>${referenceId}</b></p><p>— Oculon Studio</p>`,
    }),
  ]);

  return referenceId;
}
