import { generateText } from "ai";
import { z } from "zod";
import { getLanguageModel } from "@/lib/ai/provider";
import { SALES_AGENT_SYSTEM } from "@/lib/ai/prompts";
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

/** Public website chatbot (marketing pages). Non-streaming for the drawer widget. */
export async function POST(req: Request) {
  const limit = rateLimit(`ai-agent:${clientIp(req)}`, 20, 60_000);
  if (!limit.ok) return Response.json({ error: "You're sending messages too quickly. Try again in a minute." }, { status: 429 });

  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Please provide at least one message." }, { status: 400 });

  // Website chat defaults to the fast, low-cost Claude model; override with AXION_SITE_CHAT_MODEL.
  // Falls back to whichever provider has a key if Anthropic isn't set up.
  const resolved = getLanguageModel(process.env.AXION_SITE_CHAT_MODEL || process.env.AXION_MODEL_CLAUDE_FAST || "claude-haiku-5-5");
  if (!resolved) {
    // Server setup issue: log it for us, show visitors a friendly way forward.
    console.error("[ai-agent] No AI provider key set (ANTHROPIC_API_KEY, GOOGLE_GENERATIVE_AI_API_KEY or OPENAI_API_KEY).");
    return Response.json(
      { error: "Our assistant is taking a short break. Book a free call or send us a message and we'll reply within one business day." },
      { status: 503 },
    );
  }

  try {
    const { text } = await generateText({
      model: resolved.model,
      system: SALES_AGENT_SYSTEM + LANG_NOTE[parsed.data.lang ?? "en"],
      messages: parsed.data.messages.slice(-12),
      maxOutputTokens: 600,
    });
    const reply = text.trim();
    if (!reply) return Response.json({ error: "Oculon AI returned an empty response. Please try again." }, { status: 502 });
    return Response.json({ reply });
  } catch (err) {
    console.error("[ai-agent]", err);
    return Response.json({ error: "Oculon AI is temporarily unavailable. Please try again." }, { status: 500 });
  }
}
