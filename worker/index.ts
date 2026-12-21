// Wedding Speech Pro Worker: /api/* routes. Everything else is the static Astro site (env.ASSETS).
//
// Flow: /new-wizard POSTs answers -> we write draft 1 and return only its opening + a Stripe
// Checkout link ($29). After payment Stripe sends the buyer to /speech?id=..&session_id=..; we check
// the session with Stripe, mark the order paid, write drafts 2 and 3, and allow revisions.
// The full text of any draft never leaves the server until the order is paid.
import { DRAFT_STYLES, reviewSpeech, reviseDraft, writeDraft, type DraftStyle, type SpeechAnswers } from "./ai";

interface Env {
  ASSETS: Fetcher;
  DB: D1Database;
  RL_SPEECH: RateLimit;
  ANTHROPIC_API_KEY: string;
  ANTHROPIC_BASE_URL?: string; // tests only
  STRIPE_API_BASE?: string; // tests only
  STRIPE_SECRET_KEY: string;
  TURNSTILE_SITE_KEY?: string;
  TURNSTILE_SECRET_KEY?: string;
  PRICE_CENTS?: string; // default 2900
  DAILY_CAP?: string; // max new previews per 24h, default 300
  CHECKER_EMAIL?: string; // "on" shows the free checker's "email me my score" field (nothing sends email yet)
  CHECKER_AI?: string; // "on" (plus ANTHROPIC_API_KEY) enables the checker's paid-call deeper review
}

interface Draft {
  style: DraftStyle;
  label: string;
  versions: string[];
}

interface Row {
  id: string;
  email: string;
  answers: string;
  drafts: string;
  status: "preview" | "paid" | "generating" | "ready";
  stripe_session: string | null;
  revisions_used: number;
  gen_started: number | null;
}

const MAX_REVISIONS = 15;
const GEN_STALE_MS = 4 * 60 * 1000;

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store", "X-Robots-Tag": "noindex" },
  });
const fail = (status: number, error: string) => json({ error }, status);

export default {
  async fetch(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(req.url);
    // The bare domain 301s to www (as the Plasmic site did), path and query kept.
    if (url.hostname === "weddingspeechpro.io") {
      url.hostname = "www.weddingspeechpro.io";
      return Response.redirect(url.toString(), 301);
    }
    if (!url.pathname.startsWith("/api/")) return env.ASSETS.fetch(req);
    try {
      return await route(req, url, env, ctx);
    } catch (err) {
      console.error("api error", url.pathname, err);
      return fail(500, "Something went wrong on our side. Nothing has been charged.");
    }
  },
} satisfies ExportedHandler<Env>;

async function route(req: Request, url: URL, env: Env, ctx: ExecutionContext): Promise<Response> {
  const p = url.pathname;
  const ip = req.headers.get("CF-Connecting-IP") ?? "local";

  if (p === "/api/config" && req.method === "GET") {
    return json({
      turnstileSiteKey: env.TURNSTILE_SITE_KEY ?? null,
      price: priceCents(env) / 100,
      checkerEmail: env.CHECKER_EMAIL === "on",
      checkerAI: checkerAI(env),
    });
  }

  if (p === "/api/checker/report" && req.method === "POST") return checkerReport(req, env, ip);
  if (p === "/api/checker/deep-review" && req.method === "POST") return deepReview(req, env, ip);

  if (p === "/api/speech-request" && req.method === "POST") return createSpeech(req, url, env, ip);

  const m = p.match(/^\/api\/speech\/([0-9a-f-]{36})(\/finish|\/revise)?$/);
  if (m) {
    const row = await env.DB.prepare("SELECT * FROM speeches WHERE id = ?").bind(m[1]).first<Row>();
    if (!row) return fail(404, "We couldn't find that speech.");
    if (!m[2] && req.method === "GET") return getSpeech(row, url, env);
    if (m[2] === "/finish" && req.method === "POST") return finish(row, env, ctx);
    if (m[2] === "/revise" && req.method === "POST") return revise(row, req, env);
  }
  return fail(404, "Not found");
}

// ---------- create: answers -> draft 1 -> preview + checkout ----------

async function createSpeech(req: Request, url: URL, env: Env, ip: string): Promise<Response> {
  // Launched before the AI and payment keys are set: say so plainly, nothing is sent or charged.
  if (!env.ANTHROPIC_API_KEY || !env.STRIPE_SECRET_KEY) {
    return fail(503, "Our speech writer opens very soon. Your answers are saved on this device, so you can come back and finish later.");
  }
  if (!(await env.RL_SPEECH.limit({ key: ip })).success) return fail(429, "Please wait a minute before trying again.");
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return fail(400, "Bad request");

  const email = clean(body.email, 200);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return fail(400, "Please check your email address.");
  const a = parseAnswers(body.answers);
  if (typeof a === "string") return fail(400, a);

  if (env.TURNSTILE_SECRET_KEY && !(await turnstileOk(env.TURNSTILE_SECRET_KEY, String(body.turnstile ?? ""), ip))) {
    return fail(403, "We couldn't confirm you're human. Please refresh and try again.");
  }
  const dayAgo = Date.now() - 86_400_000;
  const recent = await env.DB.prepare("SELECT COUNT(*) AS n FROM speeches WHERE created_at > ?").bind(dayAgo).first<{ n: number }>();
  if ((recent?.n ?? 0) >= Number(env.DAILY_CAP ?? 300)) return fail(503, "We're very busy right now. Please try again in an hour.");

  const text = await writeDraft(ai(env), a, "yours");
  const id = crypto.randomUUID();
  const drafts: Draft[] = [{ style: "yours", label: DRAFT_STYLES.yours.label, versions: [text] }];
  await env.DB.prepare("INSERT INTO speeches (id, created_at, email, answers, drafts) VALUES (?, ?, ?, ?, ?)")
    .bind(id, Date.now(), email, JSON.stringify(a), JSON.stringify(drafts))
    .run();

  const checkoutURL = await checkout(env, url.origin, id, email);
  return json({ id, preview: preview(text), checkoutURL, ...names(a) });
}

// ---------- read: preview until paid, everything after ----------

async function getSpeech(row: Row, url: URL, env: Env): Promise<Response> {
  const a = JSON.parse(row.answers) as SpeechAnswers;
  const sessionId = url.searchParams.get("session_id");
  if (row.status === "preview" && sessionId && (await paidSession(env, sessionId, row.id))) {
    await env.DB.prepare("UPDATE speeches SET status = 'paid', paid_at = ?, stripe_session = ? WHERE id = ? AND status = 'preview'")
      .bind(Date.now(), sessionId, row.id)
      .run();
    row.status = "paid";
  }
  const drafts = JSON.parse(row.drafts) as Draft[];
  if (row.status === "preview") {
    return json({
      paid: false,
      preview: preview(drafts[0].versions[0]),
      checkoutURL: await checkout(env, url.origin, row.id, row.email),
      ...names(a),
    });
  }
  return json({
    paid: true,
    status: row.status,
    generating: row.status === "generating" && !stale(row),
    drafts,
    revisionsLeft: Math.max(0, MAX_REVISIONS - row.revisions_used),
    length: a.length,
    ...names(a),
  });
}

// ---------- finish: write drafts 2 and 3 after payment ----------

async function finish(row: Row, env: Env, ctx: ExecutionContext): Promise<Response> {
  if (row.status === "preview") return fail(402, "This speech hasn't been paid for yet.");
  if (row.status === "ready") return json({ ok: true });
  if (row.status === "generating" && !stale(row)) return json({ ok: true, generating: true });

  // Claim the job so two tabs don't both pay for it.
  const claim = await env.DB.prepare(
    "UPDATE speeches SET status = 'generating', gen_started = ? WHERE id = ? AND (status = 'paid' OR (status = 'generating' AND gen_started < ?))",
  )
    .bind(Date.now(), row.id, Date.now() - GEN_STALE_MS)
    .run();
  if (!claim.meta.changes) return json({ ok: true, generating: true });

  const job = (async () => {
    const a = JSON.parse(row.answers) as SpeechAnswers;
    const drafts = JSON.parse(row.drafts) as Draft[];
    const first = drafts[0].versions[0];
    try {
      const [lighter, shorter] = await Promise.all([
        writeDraft(ai(env), a, "lighter", [first]),
        writeDraft(ai(env), a, "shorter", [first]),
      ]);
      drafts.push({ style: "lighter", label: DRAFT_STYLES.lighter.label, versions: [lighter] });
      drafts.push({ style: "shorter", label: DRAFT_STYLES.shorter.label, versions: [shorter] });
      await env.DB.prepare("UPDATE speeches SET drafts = ?, status = 'ready' WHERE id = ?").bind(JSON.stringify(drafts), row.id).run();
    } catch (err) {
      console.error("finish failed", row.id, err);
      await env.DB.prepare("UPDATE speeches SET status = 'paid' WHERE id = ?").bind(row.id).run();
      throw err;
    }
  })();
  ctx.waitUntil(job.catch(() => {}));
  await job;
  return json({ ok: true });
}

// ---------- revise: one draft, one instruction ----------

async function revise(row: Row, req: Request, env: Env): Promise<Response> {
  if (row.status === "preview") return fail(402, "This speech hasn't been paid for yet.");
  if (row.revisions_used >= MAX_REVISIONS) return fail(429, "You've used all your revisions on this order. Email us if you need more.");
  const body = (await req.json().catch(() => null)) as { draft?: number; instruction?: string } | null;
  const instruction = clean(body?.instruction, 600);
  const drafts = JSON.parse(row.drafts) as Draft[];
  const d = drafts[Number(body?.draft)];
  if (!d || !instruction) return fail(400, "Tell us what to change.");

  // Count the revision before the call so parallel requests can't exceed the limit.
  const claim = await env.DB.prepare("UPDATE speeches SET revisions_used = revisions_used + 1 WHERE id = ? AND revisions_used < ?")
    .bind(row.id, MAX_REVISIONS)
    .run();
  if (!claim.meta.changes) return fail(429, "You've used all your revisions on this order.");

  const a = JSON.parse(row.answers) as SpeechAnswers;
  let text: string;
  try {
    text = await reviseDraft(ai(env), a, d.versions[d.versions.length - 1], instruction);
  } catch (err) {
    await env.DB.prepare("UPDATE speeches SET revisions_used = revisions_used - 1 WHERE id = ?").bind(row.id).run();
    throw err;
  }
  // Re-read so a revision of another draft saved meanwhile isn't overwritten.
  const fresh = await env.DB.prepare("SELECT drafts, revisions_used FROM speeches WHERE id = ?").bind(row.id).first<Row>();
  const latest = JSON.parse(fresh!.drafts) as Draft[];
  latest[Number(body!.draft)].versions.push(text);
  await env.DB.prepare("UPDATE speeches SET drafts = ? WHERE id = ?").bind(JSON.stringify(latest), row.id).run();
  return json({ text, revisionsLeft: Math.max(0, MAX_REVISIONS - fresh!.revisions_used) });
}

// ---------- free speech checker (/wedding-speech-checker) ----------
// The check itself runs in the browser (src/lib/speech-check.ts). The server only ever sees:
// - an optional email + the score (never the speech), when CHECKER_EMAIL is "on";
// - the speech, for the optional AI review, which is off unless CHECKER_AI is "on" and a key is set.

function checkerAI(env: Env): boolean {
  return env.CHECKER_AI === "on" && !!env.ANTHROPIC_API_KEY;
}

async function checkerReport(req: Request, env: Env, ip: string): Promise<Response> {
  if (env.CHECKER_EMAIL !== "on") return fail(503, "Email reports aren't available yet.");
  if (!(await env.RL_SPEECH.limit({ key: `chk:${ip}` })).success) return fail(429, "Please wait a minute before trying again.");
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  const email = clean(body?.email, 200);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return fail(400, "Please check your email address.");
  const score = Math.round(Number(body?.score));
  if (!Number.isFinite(score) || score < 0 || score > 100) return fail(400, "Bad request");
  const source = clean(body?.source, 60).replace(/[^a-z0-9-]/g, "") || "checker";
  await env.DB.prepare("INSERT INTO checker_reports (id, created_at, email, score, source) VALUES (?, ?, ?, ?, ?)")
    .bind(crypto.randomUUID(), Date.now(), email, score, source)
    .run();
  return json({ ok: true });
}

async function deepReview(req: Request, env: Env, ip: string): Promise<Response> {
  // Switched off by default: no key or no flag means no AI call, ever.
  if (!checkerAI(env)) return json({ available: false, error: "The deeper review isn't available yet." }, 503);
  if (!(await env.RL_SPEECH.limit({ key: `review:${ip}` })).success) return fail(429, "Please wait a minute before trying again.");
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  const draft = cleanBlock(body?.text, 9000);
  if (draft.split(/\s+/).length < 25) return fail(400, "Paste a bit more of your draft first.");
  const review = await reviewSpeech(ai(env), clean(body?.role, 60), clean(body?.names, 120), draft);
  return json({ available: true, review });
}

// ---------- helpers ----------

function ai(env: Env) {
  return { apiKey: env.ANTHROPIC_API_KEY, baseURL: env.ANTHROPIC_BASE_URL };
}

function clean(v: unknown, max: number): string {
  return typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "";
}

function cleanBlock(v: unknown, max: number): string {
  return typeof v === "string" ? v.replace(/\r/g, "").trim().slice(0, max) : "";
}

function parseAnswers(raw: unknown): SpeechAnswers | string {
  const r = (raw ?? {}) as Record<string, unknown>;
  const a: SpeechAnswers = {
    firstName: clean(r.firstName, 60),
    role: clean(r.role, 60),
    recipientName: clean(r.recipientName, 60),
    relationship: clean(r.relationship, 120),
    partnerName: clean(r.partnerName, 60),
    recipientWords: clean(r.recipientWords, 120),
    partnerWords: clean(r.partnerWords, 120),
    history: cleanBlock(r.history, 800),
    partnerStory: cleanBlock(r.partnerStory, 1500),
    stories: (Array.isArray(r.stories) ? r.stories : []).map((s) => cleanBlock(s, 2000)).filter(Boolean).slice(0, 3),
    tone: (["heartfelt", "balanced", "funny"] as const).find((t) => t === r.tone) ?? "balanced",
    length: (["short", "medium", "long"] as const).find((t) => t === r.length) ?? "medium",
    avoid: cleanBlock(r.avoid, 500),
  };
  const required: [keyof SpeechAnswers, string][] = [
    ["firstName", "your first name"],
    ["role", "which speech you're giving"],
    ["recipientName", "who you're speaking about"],
    ["partnerName", "their partner's name"],
  ];
  const missing = required.find(([k]) => !a[k]);
  if (missing) return `Please add ${missing[1]}.`;
  if (!a.stories.length) return "Please share at least one story.";
  return a;
}

function names(a: SpeechAnswers) {
  return { firstName: a.firstName, recipientName: a.recipientName, partnerName: a.partnerName, role: a.role };
}

// The opening of a draft: about a third of it, at least the first paragraph, never the whole thing.
function preview(text: string): string {
  const paras = text.split(/\n\s*\n/);
  const out: string[] = [];
  let words = 0;
  const total = text.split(/\s+/).length;
  for (const p of paras) {
    if (out.length && words > total * 0.3) break;
    out.push(p);
    words += p.split(/\s+/).length;
  }
  if (out.length === paras.length && paras.length > 1) out.pop();
  if (out.length === paras.length) return text.split(/\s+/).slice(0, Math.ceil(total * 0.3)).join(" ") + "...";
  return out.join("\n\n");
}

function stale(row: Row): boolean {
  return !row.gen_started || Date.now() - row.gen_started > GEN_STALE_MS;
}

function priceCents(env: Env): number {
  return Number(env.PRICE_CENTS ?? 2900);
}

async function turnstileOk(secret: string, token: string, ip: string): Promise<boolean> {
  if (!token) return false;
  const form = new FormData();
  form.append("secret", secret);
  form.append("response", token);
  form.append("remoteip", ip);
  const r = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", { method: "POST", body: form });
  return ((await r.json()) as { success?: boolean }).success === true;
}

async function stripe(env: Env, path: string, form?: Record<string, string>): Promise<Record<string, unknown>> {
  const r = await fetch(`${env.STRIPE_API_BASE || "https://api.stripe.com"}/v1/${path}`, {
    method: form ? "POST" : "GET",
    headers: {
      Authorization: `Bearer ${env.STRIPE_SECRET_KEY}`,
      ...(form ? { "Content-Type": "application/x-www-form-urlencoded" } : {}),
    },
    body: form ? new URLSearchParams(form) : undefined,
  });
  const data = (await r.json()) as Record<string, unknown>;
  if (!r.ok) throw new Error(`stripe ${path}: ${r.status} ${JSON.stringify(data).slice(0, 300)}`);
  return data;
}

async function checkout(env: Env, origin: string, id: string, email: string): Promise<string> {
  const s = await stripe(env, "checkout/sessions", {
    mode: "payment",
    client_reference_id: id,
    customer_email: email,
    "line_items[0][quantity]": "1",
    "line_items[0][price_data][currency]": "usd",
    "line_items[0][price_data][unit_amount]": String(priceCents(env)),
    "line_items[0][price_data][product_data][name]": "3 custom wedding speeches",
    "line_items[0][price_data][product_data][description]": "Three drafts written from your stories, with revisions. One-time payment.",
    "metadata[speech_id]": id,
    success_url: `${origin}/speech?id=${id}&session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${origin}/speech?id=${id}`,
  });
  return String(s.url);
}

async function paidSession(env: Env, sessionId: string, id: string): Promise<boolean> {
  if (!/^cs_[A-Za-z0-9_]+$/.test(sessionId)) return false;
  const s = await stripe(env, `checkout/sessions/${sessionId}`);
  return s.payment_status === "paid" && s.client_reference_id === id;
}
