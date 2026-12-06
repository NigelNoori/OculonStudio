import { z } from "zod";
import { createLead } from "@/lib/leads/create";
import { clientIp, rateLimit } from "@/lib/rate-limit";

const Body = z.object({
  name: z.string().trim().min(2, "Please enter your name.").max(120),
  email: z.string().trim().email("Please enter a valid work email address.").max(200),
  company: z.string().trim().max(160).optional().default(""),
  phone: z.string().trim().max(40).optional().default(""),
  smsConsent: z.boolean().optional().default(false),
  service: z.string().trim().max(120).optional().default("Not sure yet"),
  budget: z.string().trim().max(60).optional().default(""),
  details: z.string().trim().max(3000).optional().default(""),
  source: z.enum(["contact_form", "ai_chat", "quote_modal"]).optional().default("quote_modal"),
});

/** Project inquiry / contact form → saved as a Lead + email notification. */
export async function POST(req: Request) {
  if (!rateLimit(`inquiry:${clientIp(req)}`, 5, 10 * 60_000).ok) {
    return Response.json({ error: "Too many submissions. Please try again later." }, { status: 429 });
  }
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return Response.json({ error: parsed.error.issues[0]?.message ?? "Invalid form." }, { status: 400 });
  }
  const data = parsed.data;
  const referenceId = await createLead(data);

  return Response.json({ success: true, referenceId, receivedAt: new Date().toISOString() });
}
