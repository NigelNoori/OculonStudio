import { generateText } from "ai";
import { z } from "zod";
import { getLanguageModel } from "@/lib/ai/provider";
import { SALES_AGENT_SYSTEM } from "@/lib/ai/prompts";
import { runBuiltinAgent } from "@/lib/ai/builtin-agent";
import { createLead } from "@/lib/leads/create";
import { clientIp, rateLimit } from "@/lib/rate-limit";

const Body = z.object({
  messages: z
    .array(z.object({ role: z.enum(["user", "assistant"]), content: z.string().trim().min(1).max(2000) }))
    .min(1)
    .max(40),
  lang: z.enum(["en", "fr"]).optional(),
});

const LANG_NOTE = {
  en: "",
  fr: "\n\nThe visitor is using the French version of the site. Always reply in Canadian French, unless they write to you in another language.",
} as const;

/** The built-in assistant: no AI provider or API key needed. Chat bookings are saved as leads. */
function builtinReply(req: Request, messages: z.infer<typeof Body>["messages"], lang: "en" | "fr") {
  return runBuiltinAgent(messages, lang, {
    saveLead: async (lead) => {
      // Same limit as the contact form, so the chat can't be used to flood the leads list.
      if (!rateLimit(`chat-lead:${clientIp(req)}`, 5, 10 * 60_000).ok) throw new Error("Too many chat bookings from this address");
      return createLead({ ...lead, source: "ai_chat" });
    },
  });
}

/**
 * Public website chatbot (marketing pages). Non-streaming for the drawer widget.
 *
 * SITE_CHAT_MODE picks who answers:
 *  - "builtin": always the built-in assistant (no API key, no cost).
 *  - "ai" or unset: an AI model when a provider key is set, otherwise the built-in assistant.
 */
export async function POST(req: Request) {
  const limit = rateLimit(`ai-agent:${clientIp(req)}`, 20, 60_000);
  if (!limit.ok) return Response.json({ error: "You're sending messages too quickly. Try again in a minute." }, { status: 429 });

  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Please provide at least one message." }, { status: 400 });

  // Website chat defaults to the fast, low-cost Claude model; override with AXION_SITE_CHAT_MODEL.
  // Falls back to whichever provider has a key if Anthropic isn't set up.
  const lang = parsed.data.lang ?? "en";
  const resolved =
    process.env.SITE_CHAT_MODE === "builtin"
      ? null
      : getLanguageModel(process.env.AXION_SITE_CHAT_MODEL || process.env.AXION_MODEL_CLAUDE_FAST || "claude-haiku-5-5");
  if (!resolved) {
    try {
      return Response.json({ reply: await builtinReply(req, parsed.data.messages, lang) });
    } catch (err) {
      console.error("[ai-agent] built-in assistant", err);
      return Response.json(
        { error: "Our assistant is taking a short break. Book a free call or send us a message and we'll reply within one business day." },
        { status: 500 },
      );
    }
  }

  try {
    const { text } = await generateText({
      model: resolved.model,
      system: SALES_AGENT_SYSTEM + LANG_NOTE[lang],
      messages: parsed.data.messages.slice(-12),
      maxOutputTokens: 600,
    });
    const reply = text.trim();
    if (!reply) return Response.json({ error: "Oculon AI returned an empty response. Please try again." }, { status: 502 });
    return Response.json({ reply });
  } catch (err) {
    // AI provider down, out of credit or key revoked: the built-in assistant answers instead.
    console.error("[ai-agent] AI provider failed, using the built-in assistant", err);
    try {
      return Response.json({ reply: await builtinReply(req, parsed.data.messages, lang) });
    } catch {
      return Response.json({ error: "Oculon AI is temporarily unavailable. Please try again." }, { status: 500 });
    }
  }
}
