/**
 * Built-in website chat agent: answers visitors with no outside AI service and no API key.
 *
 * It recognises what the visitor is asking about (keywords in English and French), answers from
 * the same data the pages use (src/data/marketing.ts), so prices always match the site, and
 * books free calls by collecting a name and email and saving them as a lead.
 *
 * Replies are written in English below. French versions live in src/i18n/fr.json, keyed by
 * the English text, like the rest of the site. {placeholders} are filled in after translating.
 */
import frDict from "@/i18n/fr.json";
import { LAUNCH_OFFER, PRICING_FAQS, WEB_EXTRAS, WEB_TIERS, getService, type ServiceSlug, type WebTier } from "@/data/marketing";
import { toUsd } from "@/lib/currency";

export type Lang = "en" | "fr";
export interface ChatTurn {
  role: "user" | "assistant";
  content: string;
}
export interface LeadDraft {
  name: string;
  email: string;
  phone: string;
  service: string;
  details: string;
}
export interface BuiltinAgentOptions {
  /** Saves the lead and returns its reference (e.g. "AX-123456"). */
  saveLead?: (lead: LeadDraft) => Promise<string>;
}

/* ------------------------------------------------------------------ */
/* Text helpers                                                        */
/* ------------------------------------------------------------------ */

const FR = (frDict as { t: Record<string, string> }).t;

/** Translate an English string (fr.json key) and fill in {placeholders}. */
function tr(en: string, lang: Lang, vars: Record<string, string | number> = {}) {
  const text = lang === "fr" ? (FR[en] ?? en) : en;
  return text.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m));
}

/** $1,500 in English, 1 500 $ in French. USD gets a "US" marker. */
function money(n: number, lang: Lang, usd = false) {
  const v = usd ? toUsd(n) : n;
  const digits = v.toLocaleString("en-US").replace(/,/g, lang === "fr" ? " " : ",");
  if (lang === "fr") return `${digits} $${usd ? " US" : ""}`;
  return `${usd ? "US" : ""}$${digits}`;
}
/** French puts a space before a colon. */
const colon = (lang: Lang) => (lang === "fr" ? "\u00a0:" : ":");
const range = (min: number, max: number, lang: Lang, usd = false) => `${money(min, lang, usd)}–${money(max, lang, usd)}`;

/** Lowercase, no accents, punctuation turned into spaces: "Combien ça coûte?" → "combien ca coute". */
export function normalize(s: string) {
  return ` ${s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[’']/g, " ")
    .replace(/[^a-z0-9$@.+]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()} `;
}

/**
 * A keyword matches at the start of a word, so "price" matches "prices" and "pricing".
 * Short keywords (3 letters or fewer, like "hi" or "bot") must be the whole word.
 */
const has = (text: string, kw: string) => text.includes(kw.length <= 3 ? ` ${kw} ` : ` ${kw}`);

/* ------------------------------------------------------------------ */
/* What the visitor is asking about                                    */
/* ------------------------------------------------------------------ */

type Topic =
  | "website"
  | "interactive"
  | "care"
  | "chatbot"
  | "phone"
  | "reviews"
  | "social"
  | "followup"
  | "seo"
  | "price"
  | "offer"
  | "contract"
  | "currency"
  | "location"
  | "data"
  | "timeline"
  | "existing"
  | "ownership"
  | "process"
  | "services"
  | "identity"
  | "book"
  | "greet"
  | "thanks"
  | "bye";

/** Keywords per topic, already normalized (no accents). The number is how strongly it counts. */
const KEYWORDS: Record<Topic, [string, number][]> = {
  website: [["website", 3], ["web site", 3], ["site", 2], ["web", 1], ["page", 1], ["landing", 2], ["portfolio", 3], ["redesign", 2], ["wordpress", 2], ["squarespace", 2], ["wix", 2], ["shopify", 2], ["e commerce", 2], ["ecommerce", 2], ["online store", 2], ["refonte", 2], ["vitrine", 2]],
  interactive: [["3d", 4], ["three js", 4], ["threejs", 4], ["spline", 4], ["parallax", 3], ["motion", 2], ["animation", 2], ["anime", 2], ["interactive", 2], ["interacti", 2], ["parallaxe", 3]],
  care: [["hosting", 4], ["host", 2], ["maintenance", 3], ["maintain", 3], ["care plan", 4], ["care", 1], ["ssl", 3], ["backup", 2], ["domain", 2], ["update my", 2], ["hebergement", 4], ["heberg", 3], ["entretien", 3], ["mise a jour", 2], ["mises a jour", 2], ["domaine", 2]],
  chatbot: [["chatbot", 5], ["chat bot", 5], ["chat", 3], ["bot", 3], ["bots", 3], ["live chat", 4], ["faq", 2], ["lead capture", 4], ["clavard", 4], ["robot conversationnel", 5], ["agent conversationnel", 5], ["assistant", 1]],
  phone: [["phone", 4], ["receptionist", 5], ["answer my call", 5], ["answer call", 5], ["answering", 3], ["missed call", 5], ["sms", 3], ["text message", 3], ["texting", 3], ["voicemail", 4], ["voice", 2], ["telephon", 4], ["receptionn", 5], ["texto", 3], ["appels manques", 5], ["appel manque", 5], ["boite vocale", 4], ["repondre au", 2]],
  reviews: [["review", 5], ["reputation", 5], ["rating", 3], ["stars", 2], ["5 star", 3], ["five star", 3], ["avis", 5], ["etoile", 3], ["note google", 4]],
  social: [["social", 5], ["instagram", 5], ["facebook", 5], ["tiktok", 5], ["linkedin", 4], ["posts", 2], ["posting", 3], ["caption", 3], ["reseaux", 5], ["publication", 3], ["publier", 2]],
  followup: [["follow up", 5], ["followup", 5], ["nurtur", 5], ["email marketing", 5], ["newsletter", 3], ["re engage", 4], ["reengage", 4], ["past customers", 3], ["old leads", 4], ["drip", 3], ["suivi", 4], ["relance", 4], ["infolettre", 3], ["anciens clients", 3]],
  seo: [["seo", 5], ["rank", 4], ["google search", 4], ["google maps", 4], ["found on google", 4], ["show up on google", 4], ["local marketing", 4], ["referencement", 5], ["marketing local", 4]],
  price: [["price", 3], ["pricing", 3], ["cost", 3], ["how much", 4], ["budget", 2], ["rate", 1], ["fee", 2], ["cheap", 2], ["expensive", 2], ["afford", 2], ["quote", 1], ["package", 2], ["plan", 1], ["prix", 3], ["cout", 3], ["combien", 3], ["tarif", 3], ["forfait", 2], ["cher", 2], ["frais", 2]],
  offer: [["discount", 5], ["bundle", 5], ["deal", 4], ["offer", 3], ["promo", 5], ["special", 3], ["founding", 5], ["save", 2], ["rabais", 5], ["offre", 3], ["reduction", 5], ["aubaine", 4], ["economis", 3], ["ensemble", 1]],
  contract: [["contract", 5], ["commitment", 5], ["cancel", 5], ["month to month", 5], ["lock in", 4], ["locked in", 4], ["contrat", 5], ["engagement", 5], ["annuler", 5], ["resili", 5]],
  currency: [["usd", 5], ["us dollar", 5], ["american dollar", 5], ["cad", 3], ["canadian dollar", 4], ["gst", 4], ["tax", 3], ["taxes", 3], ["currency", 4], ["dollar", 1], ["taxe", 3], ["tps", 4], ["devise", 4], ["dollars americains", 5]],
  location: [["where are you", 5], ["located", 5], ["location", 4], ["based", 3], ["calgary", 2], ["remote", 4], ["outside calgary", 5], ["outside canada", 5], ["edmonton", 3], ["toronto", 3], ["vancouver", 3], ["ontario", 3], ["usa", 3], ["united states", 3], ["in person", 4], ["ou etes vous", 5], ["situe", 5], ["a distance", 5], ["en personne", 4], ["etats unis", 3]],
  data: [["data", 4], ["privacy", 5], ["secure", 3], ["security", 4], ["gdpr", 5], ["pipeda", 5], ["stored", 3], ["donnees", 4], ["confidentialite", 5], ["securi", 4]],
  timeline: [["how long", 5], ["timeline", 5], ["turnaround", 5], ["how fast", 5], ["how quickly", 5], ["how soon", 5], ["weeks", 2], ["deadline", 3], ["when can", 2], ["combien de temps", 5], ["delai", 5], ["semaines", 2], ["rapidement", 3]],
  existing: [["already have", 5], ["existing", 4], ["current site", 5], ["current website", 5], ["my site", 2], ["old site", 3], ["old website", 3], ["deja un site", 5], ["site actuel", 5], ["j ai deja", 4], ["ancien site", 3]],
  ownership: [["own the", 4], ["ownership", 5], ["do i own", 5], ["who owns", 5], ["proprietaire", 5], ["appartient", 5]],
  process: [["how does it work", 4], ["how do you work", 4], ["process", 4], ["steps", 2], ["get started", 3], ["start", 1], ["what do i need", 4], ["what do you need", 4], ["comment ca marche", 4], ["comment ca fonctionne", 4], ["processus", 4], ["etapes", 3], ["commencer", 2]],
  services: [["what do you do", 5], ["what do you offer", 5], ["services", 3], ["service", 1], ["what can you", 3], ["who are you", 3], ["oculon", 1], ["que faites vous", 5], ["qu offrez vous", 5], ["vos services", 4]],
  identity: [["are you a bot", 6], ["are you human", 6], ["are you real", 6], ["are you ai", 6], ["are you an ai", 6], ["real person", 3], ["make things up", 6], ["make stuff up", 6], ["etes vous un robot", 6], ["etes vous humain", 6], ["vraie personne", 3], ["etes vous une ia", 6]],
  book: [["book", 4], ["call", 2], ["meeting", 4], ["appointment", 4], ["consult", 4], ["talk to", 4], ["speak to", 4], ["speak with", 4], ["contact", 3], ["reach you", 4], ["get in touch", 5], ["human", 3], ["someone", 2], ["person", 2], ["free quote", 5], ["reserv", 4], ["appel", 3], ["rendez vous", 4], ["rencontre", 4], ["soumission", 4], ["parler", 4], ["joindre", 4], ["devis", 4], ["humain", 3], ["quelqu un", 2]],
  greet: [["hi", 3], ["hello", 3], ["hey", 3], ["good morning", 3], ["good afternoon", 3], ["good evening", 3], ["bonjour", 3], ["salut", 3], ["allo", 3], ["bonsoir", 3]],
  thanks: [["thank", 4], ["thx", 4], ["appreciate", 3], ["merci", 4], ["perfect", 2], ["great", 1], ["parfait", 2]],
  bye: [["bye", 4], ["goodbye", 4], ["see you", 3], ["have a good", 3], ["au revoir", 4], ["bonne journee", 3], ["a plus", 2]],
};

/** Business types we hear about, mapped to what we'd usually suggest first. */
const INDUSTRY_HINTS: { words: string[]; group: string; tier: WebTier["id"]; agent: ServiceSlug }[] = [
  { words: ["plumb", "hvac", "furnace", "electric", "roof", "landscap", "clean", "contractor", "handyman", "renovat", "construction", "painter", "plomb", "electricien", "toiture", "paysag", "nettoyage", "entrepreneur"], group: "Trades & home services", tier: "business", agent: "ai-receptionist" },
  { words: ["dent", "clinic", "physio", "chiro", "massage", "therap", "doctor", "medical", "wellness", "optom", "vet", "clinique", "medecin", "sante"], group: "Clinics & wellness", tier: "business", agent: "ai-chatbots" },
  { words: ["restaurant", "cafe", "bakery", "catering", "food", "bistro", "boulangerie", "traiteur"], group: "Restaurants & cafés", tier: "business", agent: "google-reviews" },
  { words: ["salon", "hair", "barber", "nail", "spa", "fitness", "gym", "yoga", "coiff", "barbier", "ongle", "esthetique"], group: "Salons & studios", tier: "business", agent: "ai-chatbots" },
  { words: ["auto", "car ", "mechanic", "detailing", "tire", "garage", "mecani", "pneu"], group: "Auto services", tier: "business", agent: "ai-receptionist" },
  { words: ["retail", "boutique", "shop", "store", "magasin", "commerce"], group: "Retail & local shops", tier: "business", agent: "social-media" },
];
const LAUNCHPAD_WORDS = ["research", "academic", "professor", "lab ", "phd", "university", "scientist", "artist", "photograph", "designer", "consultant", "creative", "personal site", "chercheur", "universit", "professeur", "laboratoire", "artiste", "photograph", "createur"];
const INTERACTIVE_WORDS = ["real estate", "product launch", "startup", "start up", "tech company", "immobilier", "jeune pousse"];

function scoreTopics(text: string) {
  const scores = new Map<Topic, number>();
  for (const [topic, kws] of Object.entries(KEYWORDS) as [Topic, [string, number][]][]) {
    let s = 0;
    for (const [kw, w] of kws) if (has(text, kw)) s += w;
    if (s > 0) scores.set(topic, s);
  }
  return scores;
}

const SERVICE_TOPICS: Topic[] = ["website", "interactive", "care", "chatbot", "phone", "reviews", "social", "followup", "seo"];
const TOPIC_SLUG: Partial<Record<Topic, ServiceSlug>> = {
  website: "websites",
  interactive: "websites",
  care: "websites",
  chatbot: "ai-chatbots",
  phone: "ai-receptionist",
  reviews: "google-reviews",
  social: "social-media",
  followup: "ai-follow-up",
  seo: "local-marketing",
};

/** The service topics a message mentions, strongest first. */
function servicesIn(scores: Map<Topic, number>) {
  return SERVICE_TOPICS.filter((t) => (scores.get(t) ?? 0) >= 2).sort((a, b) => (scores.get(b) ?? 0) - (scores.get(a) ?? 0));
}

/* ------------------------------------------------------------------ */
/* Contact details                                                     */
/* ------------------------------------------------------------------ */

const EMAIL_RE = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i;
const PHONE_RE = /(?:\+?1[\s.-]?)?\(?\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}/;
const NAME_RE =
  /\b(?:my name is|my name's|name is|i am|i'm|i’m|im|this is|call me|je m'appelle|je m’appelle|mon nom est|moi c'est|moi c’est)\s+([A-Za-zÀ-ÖØ-öø-ÿ][A-Za-zÀ-ÖØ-öø-ÿ'’-]+(?:\s+[A-Za-zÀ-ÖØ-öø-ÿ][A-Za-zÀ-ÖØ-öø-ÿ'’-]+)?)/i;
/** Words after "I'm …" that aren't names. */
const NOT_NAMES = new Set(
  "a an the interested looking just not wondering curious trying planning thinking here new from in at on with ok okay fine good great sure ready available free busy calling asking hoping still also only very so really owner starting opening running for about what how why where when that this it too regarding wanting going having getting doing calling writing reaching intéressé interesse interessee intéressée en un une le la pas tres très ici pret prête prete disponible libre content contente propriétaire proprietaire à a".split(" "),
);

function cleanName(raw: string) {
  const words = raw.trim().split(/\s+/).filter(Boolean);
  if (!words.length || NOT_NAMES.has(words[0].toLowerCase())) return null;
  const kept: string[] = [];
  for (const w of words) {
    if (NOT_NAMES.has(w.toLowerCase()) || /^(and|et|my|mon|ma|email|phone|courriel)$/i.test(w)) break;
    kept.push(w.charAt(0).toUpperCase() + w.slice(1));
  }
  const name = kept.join(" ");
  return name.length >= 2 ? name : null;
}

/** A name given on its own ("Sarah Chen", "Sarah, sarah@x.com, mornings") after we asked for one. */
function bareName(message: string) {
  const parts = message
    .replace(EMAIL_RE, "\n")
    .replace(PHONE_RE, "\n")
    .split(/[,;\n]/)
    .map((p) =>
      p
        .replace(/\b(email|e-mail|phone|cell|courriel|téléphone|telephone|name|nom|is|est|and|et|my|mon|it's|c'est)\b/gi, " ")
        .replace(/[:.!()\-–—]/g, " ")
        .trim(),
    )
    .filter(Boolean);
  const words = (parts[0] ?? "").split(/\s+/).filter(Boolean);
  if (words.length < 1 || words.length > 3) return null;
  if (!words.every((w) => /^[A-Za-zÀ-ÖØ-öø-ÿ'’-]{2,}$/.test(w))) return null;
  // "Website", "yes please", "merci": words we understand as a topic aren't a name.
  if ([...scoreTopics(normalize(words.join(" "))).values()].some((v) => v >= 3) || /^(yes|no|ok|okay|sure|oui|non|please|svp|maybe|peut)/i.test(words[0])) return null;
  return cleanName(words.join(" "));
}

/* ------------------------------------------------------------------ */
/* Replies (English; French in fr.json)                                */
/* ------------------------------------------------------------------ */

/** Sentence we use when asking for contact details; also tells us later that we asked. */
const ASK_DETAILS =
  "Happy to set up a free 15-minute call. What’s your name and the best email to reach you? A phone number and a good time to call help too (optional).";
const ASK_NAME = "Thanks! And what name should we put on the booking?";
const ASK_EMAIL = "Thanks{name}! What’s the best email to send the confirmation to?";
const BOOKED =
  "You’re booked in, {name}! Your reference is {ref}. Someone from the Oculon Studio team will contact you within one business day to set a time. Anything else I can answer meanwhile?";
const BOOKED_NO_SAVE =
  "Thanks, {name}! I couldn’t save your request just now. Please email hello@oculonstudio.com and we’ll get back to you within one business day.";

const FOLLOW_UP_Q = "What kind of business is it for?";
const BOOK_NUDGE = "Want me to book a free 15-minute call to get you an exact quote?";

function websiteAnswer(lang: Lang, usd: boolean) {
  const lines = WEB_TIERS.map(
    (t) =>
      `• ${tr(t.name, lang)}${colon(lang)} ${range(t.min, t.max, lang, usd)} — ${tr(t.bestFor, lang)}`,
  );
  return [
    tr("Our custom websites are a one-time price ({currency}):", lang, { currency: usd ? "USD" : tr("CAD plus GST", lang) }),
    ...lines,
    tr("Optional care & hosting plan: {care}/month. Most sites go live in 1–3 weeks.", lang, {
      care: range(WEB_EXTRAS[1].min, WEB_EXTRAS[1].max ?? WEB_EXTRAS[1].min, lang, usd),
    }),
    "",
    tr(FOLLOW_UP_Q, lang),
  ].join("\n");
}

function tierAnswer(id: WebTier["id"], lang: Lang, usd: boolean) {
  const t = WEB_TIERS.find((x) => x.id === id)!;
  return [
    tr("The {name} is {price} — best for {bestFor}", lang, {
      name: tr(t.name, lang),
      price: range(t.min, t.max, lang, usd),
      bestFor: lowerFirst(tr(t.bestFor, lang)),
    }),
    tr("It includes:", lang),
    ...t.includes.map((i) => `• ${tr(i, lang)}`),
  ].join("\n");
}

function interactiveAnswer(lang: Lang, usd: boolean) {
  return [
    tierAnswer("interactive", lang, usd),
    "",
    tr("Already have a site, or want a lighter package? The Interactive 3D / Motion Upgrade adds a 3D hero or product viewer to any site from {price}.", lang, {
      price: money(WEB_EXTRAS[0].min, lang, usd),
    }),
  ].join("\n");
}

function careAnswer(lang: Lang, usd: boolean) {
  return tr(
    "Our Monthly Care & Hosting Plan is {price}/month: managed hosting, SSL, backups and up to 1 hour of updates each month. You own your site and domain either way.",
    lang,
    { price: range(WEB_EXTRAS[1].min, WEB_EXTRAS[1].max ?? WEB_EXTRAS[1].min, lang, usd) },
  );
}

function agentAnswer(slug: ServiceSlug, lang: Lang, usd: boolean) {
  const s = getService(slug)!;
  const price =
    s.monthlyCad && s.fromCad
      ? tr("{setup} setup + {monthly}/month", lang, { setup: money(s.fromCad, lang, usd), monthly: money(s.monthlyCad, lang, usd) })
      : s.fromCad
        ? tr("from {price}", lang, { price: money(s.fromCad, lang, usd) })
        : tr(s.priceFrom, lang) + " " + tr(s.priceNote, lang);
  const lines = [`${tr(s.name, lang)} — ${price}.`, tr(s.short, lang)];
  if (s.capabilities?.length) lines.push(...s.capabilities.map((c) => `• ${tr(c, lang)}`));
  lines.push("", tr(FOLLOW_UP_Q, lang));
  return lines.join("\n");
}

function serviceAnswer(topic: Topic, lang: Lang, usd: boolean) {
  switch (topic) {
    case "website":
      return websiteAnswer(lang, usd);
    case "interactive":
      return interactiveAnswer(lang, usd);
    case "care":
      return careAnswer(lang, usd);
    default:
      return agentAnswer(TOPIC_SLUG[topic]!, lang, usd);
  }
}

/** One line per service, for "what do you offer / how much is everything". */
function overview(lang: Lang, usd: boolean) {
  const web = WEB_TIERS;
  const agents: ServiceSlug[] = ["ai-chatbots", "ai-receptionist", "google-reviews", "social-media", "ai-follow-up"];
  return [
    tr("We build websites and set up AI agents for small businesses. Starting prices ({currency}):", lang, {
      currency: usd ? "USD" : tr("CAD plus GST", lang),
    }),
    `• ${tr("Custom websites", lang)}${colon(lang)} ${range(web[0].min, web[web.length - 1].max, lang, usd)} ${tr("one-time", lang)}`,
    ...agents.map((slug) => {
      const s = getService(slug)!;
      return `• ${tr(s.name, lang)}${colon(lang)} ${tr("{setup} setup + {monthly}/month", lang, {
        setup: money(s.fromCad!, lang, usd),
        monthly: money(s.monthlyCad!, lang, usd),
      })}`;
    }),
    "",
    tr("Which one are you most interested in?", lang),
  ].join("\n");
}

function bundleAnswer(topics: Topic[], lang: Lang, usd: boolean) {
  const parts: string[] = [tr("Here’s what that would look like:", lang)];
  let low = 0;
  let monthly = 0;
  const webFirst = [...topics].sort((a, b) => Number(SERVICE_TOPICS.indexOf(a) > 2) - Number(SERVICE_TOPICS.indexOf(b) > 2));
  for (const t of webFirst.slice(0, 3)) {
    if (t === "website" || t === "interactive") {
      const tier = WEB_TIERS.find((x) => x.id === (t === "interactive" ? "interactive" : "business"))!;
      parts.push(`• ${tr(tier.name, lang)}${colon(lang)} ${range(tier.min, tier.max, lang, usd)}`);
      low += tier.min;
    } else if (t === "care") {
      parts.push(`• ${tr(WEB_EXTRAS[1].name, lang)}${colon(lang)} ${range(WEB_EXTRAS[1].min, WEB_EXTRAS[1].max!, lang, usd)}${tr("/month", lang)}`);
      monthly += WEB_EXTRAS[1].min;
    } else {
      const s = getService(TOPIC_SLUG[t]!)!;
      if (!s.fromCad) continue;
      parts.push(`• ${tr(s.name, lang)}${colon(lang)} ${tr("{setup} setup + {monthly}/month", lang, { setup: money(s.fromCad, lang, usd), monthly: money(s.monthlyCad ?? 0, lang, usd) })}`);
      low += s.fromCad;
      monthly += s.monthlyCad ?? 0;
    }
  }
  if (topics.some((t) => t === "website" || t === "interactive") && topics.some((t) => t === "chatbot" || t === "reviews")) {
    parts.push("", tr("Good news: a website + AI chatbot or review agent qualifies for our Founding Client Launch Offer — 15% off.", lang));
  } else if (low > 0) {
    parts.push("", tr("That starts around {low} up front{monthlyPart}.", lang, {
      low: money(low, lang, usd),
      monthlyPart: monthly ? tr(" plus {monthly}/month", lang, { monthly: money(monthly, lang, usd) }) : "",
    }));
  }
  parts.push(tr(BOOK_NUDGE, lang));
  return parts.join("\n");
}

function industryAnswer(text: string, lang: Lang, usd: boolean) {
  if (LAUNCHPAD_WORDS.some((w) => has(text, w))) {
    return [tr("Yes! Researchers, academics and creatives are a great fit for our Portfolio & Academic Launchpad.", lang), "", tierAnswer("launchpad", lang, usd), "", tr(BOOK_NUDGE, lang)].join("\n");
  }
  if (INTERACTIVE_WORDS.some((w) => has(text, w))) {
    return [tr("Yes! Product brands, startups and real estate often go for an interactive 3D site that stands out.", lang), "", tierAnswer("interactive", lang, usd), "", tr(BOOK_NUDGE, lang)].join("\n");
  }
  const hint = INDUSTRY_HINTS.find((h) => h.words.some((w) => has(text, w)));
  if (!hint) return null;
  const tier = WEB_TIERS.find((t) => t.id === hint.tier)!;
  const agent = getService(hint.agent)!;
  return tr(
    "Yes, we work with {group}. Most start with our {tier} ({tierPrice}) and add the {agent} ({setup} setup + {monthly}/month), so no customer slips through the cracks. What’s the biggest headache right now: missed calls, your website, or reviews?",
    lang,
    {
      group: lowerFirst(tr(hint.group, lang)),
      tier: tr(tier.name, lang),
      tierPrice: range(tier.min, tier.max, lang, usd),
      agent: tr(agent.name, lang),
      setup: money(agent.fromCad!, lang, usd),
      monthly: money(agent.monthlyCad!, lang, usd),
    },
  );
}

const faq = (q: string, lang: Lang) => tr(PRICING_FAQS.find((f) => f.q === q)!.a, lang);
const webFaq = (q: string, lang: Lang) => tr(getService("websites")!.faqs.find((f) => f.q === q)!.a, lang);
const lowerFirst = (s: string) => (s ? s.charAt(0).toLowerCase() + s.slice(1) : s);

function simpleAnswer(topic: Topic, lang: Lang, usd: boolean): string | null {
  switch (topic) {
    case "offer":
      return [tr(LAUNCH_OFFER.text, lang), tr("It’s limited to a few founding clients.", lang), tr(BOOK_NUDGE, lang)].join(" ");
    case "contract":
      return faq("Are there contracts?", lang) + " " + tr("Websites are a one-time price, and you own the site.", lang);
    case "currency":
      return usd
        ? tr("Sure — in US dollars: websites run {web}, and the AI chatbot is {setup} setup + {monthly}/month. Ask me about any other service and I’ll give you the USD price.", lang, {
            web: range(WEB_TIERS[0].min, WEB_TIERS[WEB_TIERS.length - 1].max, lang, true),
            setup: money(getService("ai-chatbots")!.fromCad!, lang, true),
            monthly: money(getService("ai-chatbots")!.monthlyCad!, lang, true),
          })
        : faq("Are prices in Canadian dollars?", lang);
    case "location":
      return faq("Do you work with clients outside Calgary?", lang);
    case "data":
      return faq("Where is my data stored?", lang);
    case "timeline":
      return tr("Portfolio sites take 1–2 weeks, and most business sites go live in 2–3 weeks once we have your content. AI agents are usually set up in 1–2 weeks.", lang);
    case "existing":
      return faq("What if I already have a website?", lang) + " " + webFaq("Can you redo my existing site?", lang);
    case "ownership":
      return webFaq("Do I own the website?", lang);
    case "process":
      return [
        tr("It’s simple:", lang),
        tr("1. Free 15-minute call about your business and goals.", lang),
        tr("2. A clear proposal with a fixed price and timeline.", lang),
        tr("3. We build and set everything up (1–3 weeks).", lang),
        tr("4. Launch, plus training on your dashboard.", lang),
        "",
        tr("From you we just need your logo, a few photos and a list of services — we can write the text.", lang),
        tr(BOOK_NUDGE, lang),
      ].join("\n");
    case "identity":
      return tr(
        "I’m Oculon Studio’s automated website assistant. I only answer from information the team has approved, so I won’t make things up — when I don’t know, I’ll pass your question to a real person.",
        lang,
      );
    case "greet":
      return tr("Hi there! I can help with websites, AI chat, phone and text answering, Google reviews and prices. What kind of business do you have?", lang);
    case "thanks":
      return tr("You’re welcome! Anything else I can help with?", lang);
    case "bye":
      return tr("Thanks for stopping by! If you have more questions later, I’m here 24/7.", lang);
    default:
      return null;
  }
}

const FALLBACK =
  "I’m not sure about that one — I only answer from Oculon Studio’s approved info. I can tell you about:\n• Websites (including 3D & motion)\n• AI chat, phone & text answering\n• Google reviews, social media and follow-up agents\n• Prices, timelines and how we work\n\nOr share your name and email and someone from the team will get back to you within one business day.";

/* ------------------------------------------------------------------ */
/* The agent                                                           */
/* ------------------------------------------------------------------ */

/** Was a previous assistant message the given (translated) sentence, in either language? */
const askedFor = (assistantText: string, en: string) => {
  const head = (s: string) => s.slice(0, 40);
  return assistantText.includes(head(en)) || (FR[en] ? assistantText.includes(head(FR[en])) : false);
};

export async function runBuiltinAgent(history: ChatTurn[], lang: Lang, opts: BuiltinAgentOptions = {}): Promise<string> {
  const last = history[history.length - 1];
  if (!last || last.role !== "user") return tr("Hi there! I can help with websites, AI chat, phone and text answering, Google reviews and prices. What kind of business do you have?", lang);

  const userTurns = history.filter((m) => m.role === "user");
  const assistantTurns = history.filter((m) => m.role === "assistant");
  const prevAssistant = assistantTurns[assistantTurns.length - 1]?.content ?? "";
  const text = normalize(last.content);
  const scores = scoreTopics(text);
  const usd = userTurns.some((m) => /\b(usd|us dollars?|american dollars?|dollars? am[eé]ricains?|\$ ?us)\b/i.test(m.content));

  /* --- Booking: collect name + email, then save the lead --------------------------------- */
  const alreadyBooked = assistantTurns.some((m) => /\bAX-\d{6}\b/.test(m.content));
  const bookingStarted = assistantTurns.some(
    (m) => askedFor(m.content, ASK_DETAILS) || askedFor(m.content, ASK_NAME) || askedFor(m.content, ASK_EMAIL) || askedFor(m.content, FALLBACK),
  );
  const email = [...userTurns].reverse().map((m) => m.content.match(EMAIL_RE)?.[0]).find(Boolean);
  const phone = [...userTurns].reverse().map((m) => m.content.match(PHONE_RE)?.[0]).find(Boolean) ?? "";
  const lastHasContact = EMAIL_RE.test(last.content) || PHONE_RE.test(last.content);
  let name: string | null = null;
  for (let i = 0; i < history.length; i++) {
    const m = history[i];
    if (m.role !== "user") continue;
    const explicit = m.content.match(NAME_RE)?.[1];
    const prev = history[i - 1];
    const afterAsk = prev?.role === "assistant" && (askedFor(prev.content, ASK_DETAILS) || askedFor(prev.content, ASK_NAME) || askedFor(prev.content, FALLBACK));
    const found = (explicit && cleanName(explicit)) || (afterAsk || EMAIL_RE.test(m.content) ? bareName(m.content) : null);
    if (found) name = found;
  }

  if (!alreadyBooked && (lastHasContact || (bookingStarted && (askedFor(prevAssistant, ASK_NAME) || askedFor(prevAssistant, ASK_EMAIL) || askedFor(prevAssistant, ASK_DETAILS))))) {
    if (email && name) {
      const topics = userTurns.flatMap((m) => servicesIn(scoreTopics(normalize(m.content))));
      const slug = topics.length ? TOPIC_SLUG[topics[0]] : undefined;
      const lead: LeadDraft = {
        name,
        email,
        phone,
        service: slug ? getService(slug)!.name : "Not sure yet",
        details: ["Booked through the website chat (built-in assistant).", "", ...history.map((m) => `${m.role === "user" ? "Visitor" : "Assistant"}: ${m.content}`)]
          .join("\n")
          .slice(0, 2900),
      };
      try {
        const ref = opts.saveLead ? await opts.saveLead(lead) : null;
        if (ref) return tr(BOOKED, lang, { name: name.split(" ")[0], ref });
      } catch (err) {
        console.error("[builtin-agent] saving lead failed", err);
      }
      return tr(BOOKED_NO_SAVE, lang, { name: name.split(" ")[0] });
    }
    if (email && !name) return tr(ASK_NAME, lang);
    if (!email && (name || phone)) return tr(ASK_EMAIL, lang, { name: name ? `, ${name.split(" ")[0]}` : "" });
  }

  // "Yes" to "Want me to book a call?" (or a "yes" while we wait for their details).
  const affirmative = /^\s*(yes|yeah|yep|sure|ok|okay|please|absolutely|definitely|sounds good|let'?s do it|oui|d'?accord|bien s[uû]r|avec plaisir|parfait|svp|s'il vous pla[iî]t)\b/i.test(last.content);
  if (!alreadyBooked && affirmative && last.content.length < 60 && (askedFor(prevAssistant, BOOK_NUDGE) || askedFor(prevAssistant, ASK_DETAILS))) {
    return tr(ASK_DETAILS, lang);
  }

  /* --- Questions ------------------------------------------------------------------------- */
  const services = servicesIn(scores);
  const score = (t: Topic) => scores.get(t) ?? 0;
  const priceAsked = score("price") >= 3;

  // Booking request ("book a call", "talk to someone") wins unless they're clearly asking about the phone agent.
  const wantsBooking = score("book") >= 4 && score("book") > score("phone") && !(priceAsked && services.length);
  if (wantsBooking && !alreadyBooked) return tr(ASK_DETAILS, lang);

  // Specific questions that aren't about one service.
  const specific: Topic[] = ["identity", "offer", "contract", "currency", "data", "timeline", "existing", "ownership", "location", "process"];
  const bestSpecific = specific.filter((t) => score(t) >= 4).sort((a, b) => score(b) - score(a))[0];
  const topService = services[0];
  if (bestSpecific && !(topService && score(topService) > score(bestSpecific) + 1)) {
    return simpleAnswer(bestSpecific, lang, usd)!;
  }

  // Two or more services in one question: a combined quote. A 3D site replaces a plain one.
  const bundle = services.filter(
    (t) => !(t === "website" && services.includes("interactive")) && (t !== "care" || score("care") >= 3),
  );
  if (bundle.length >= 2 && (priceAsked || score("offer") > 0 || / (and|et|plus|with|avec) |\+/.test(text))) {
    return bundleAnswer(bundle, lang, usd);
  }

  // Business types ("do you build websites for plumbers?").
  const industry = industryAnswer(text, lang, usd);
  if (industry && (!topService || topService === "website")) return industry;

  if (topService) return serviceAnswer(topService, lang, usd);

  // "How much?" with no service named: use the last service they mentioned, or show everything.
  if (priceAsked || score("services") >= 3) {
    const earlier = [...userTurns].reverse().slice(1).map((m) => servicesIn(scoreTopics(normalize(m.content)))[0]).find(Boolean);
    if (earlier && priceAsked) return serviceAnswer(earlier, lang, usd);
    if (has(text, "website") || has(text, "site")) return websiteAnswer(lang, usd);
    return overview(lang, usd);
  }

  const small = (["greet", "thanks", "bye"] as Topic[]).filter((t) => score(t) >= 3).sort((a, b) => score(b) - score(a))[0];
  if (small && text.trim().split(" ").length <= 8) return simpleAnswer(small, lang, usd)!;

  // Weak signals: anything we half-recognised.
  const weak = specific.filter((t) => score(t) >= 3).sort((a, b) => score(b) - score(a))[0];
  if (weak) return simpleAnswer(weak, lang, usd)!;
  if (score("book") >= 2 && !alreadyBooked) return tr(ASK_DETAILS, lang);
  if (usd) return simpleAnswer("currency", lang, usd)!;

  return tr(FALLBACK, lang);
}

/** Every English sentence this agent can say (for checking fr.json coverage in tests). */
export const BUILTIN_AGENT_STRINGS = [ASK_DETAILS, ASK_NAME, ASK_EMAIL, BOOKED, BOOKED_NO_SAVE, FOLLOW_UP_Q, BOOK_NUDGE, FALLBACK];
