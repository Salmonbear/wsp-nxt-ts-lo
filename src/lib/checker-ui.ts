// Free speech checker UI. Loaded lazily (dynamic import) the first time someone touches the
// checker form, so quote pages don't pay for it on load. Builds the results with textContent only:
// the speech is user text and is never put into innerHTML, and never sent anywhere.
import { assessSpeech, formatMinutes, type Report, type Role } from "./speech-check";

declare global {
  interface Window { plausible?: (event: string, opts?: { props?: Record<string, string> }) => void }
}

const STORE = "wsp-checker-draft";
let config: Promise<{ checkerEmail?: boolean; checkerAI?: boolean }> | null = null;
function getConfig() {
  config ??= fetch("/api/config").then((r) => (r.ok ? r.json() : {})).catch(() => ({}));
  return config;
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

function ring(score: number): SVGSVGElement {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "0 0 120 120");
  svg.setAttribute("aria-hidden", "true");
  svg.classList.add("sc-ring");
  const r = 52;
  const len = 2 * Math.PI * r;
  for (const [cls, dash] of [["sc-ring-bg", `${len} ${len}`], ["sc-ring-fg", `${(len * score) / 100} ${len}`]]) {
    const c = document.createElementNS(ns, "circle");
    c.setAttribute("cx", "60");
    c.setAttribute("cy", "60");
    c.setAttribute("r", String(r));
    c.setAttribute("class", cls);
    c.setAttribute("stroke-dasharray", dash);
    svg.appendChild(c);
  }
  return svg;
}

const tone = (s: number) => (s >= 80 ? "good" : s >= 60 ? "ok" : "fix");
const STATUS_LABEL = { good: "Good", ok: "Could be better", fix: "Fix this", na: "Not checked" } as const;

/** Called by the component's tiny inline script on submit. */
export function runCheck(root: HTMLElement): void {
  const form = root.querySelector<HTMLFormElement>("[data-sc-form]")!;
  const out = root.querySelector<HTMLElement>("[data-sc-results]")!;
  const err = root.querySelector<HTMLElement>("[data-sc-err]")!;
  const data = new FormData(form);
  const role = (String(data.get("role") || "best-man")) as Role;
  const names = String(data.get("names") || "");
  const text = String(data.get("draft") || "");
  const theme = root.dataset.theme || undefined;
  let knownQuotes: string[] = [];
  try { knownQuotes = JSON.parse(root.dataset.quotes || "[]"); } catch {}

  const report = assessSpeech({ role, names, text, theme, knownQuotes });
  if ("error" in report) {
    err.textContent = report.error;
    err.hidden = false;
    out.hidden = true;
    return;
  }
  err.hidden = true;
  // Keep the draft for this tab only (it never leaves the device), so "open the full checker" keeps it.
  try { sessionStorage.setItem(STORE, JSON.stringify({ role, names, text })); } catch {}
  render(out, report, { role, names, text, theme });
  out.hidden = false;
  out.scrollIntoView({ behavior: "smooth", block: "start" });
  const bucket = String(Math.floor(report.score / 10) * 10);
  window.plausible?.("Speech check", { props: { score: bucket, role, page: theme ?? "checker" } });
}

function render(out: HTMLElement, r: Report, ctx: { role: Role; names: string; text: string; theme?: string }): void {
  out.replaceChildren();
  const wrap = el("div", "sc-res");

  // Score
  const top = el("div", "sc-top");
  const dial = el("div", `sc-dial sc-${tone(r.score)}`);
  dial.append(ring(r.score));
  const num = el("div", "sc-num");
  num.append(el("strong", "", String(r.score)), el("span", "", "/100"));
  dial.append(num);
  const sum = el("div", "sc-sum");
  sum.append(el("p", "sc-kicker", "Your speech score"), el("h2", "sc-verdict", r.verdict), el("p", "sc-meta", `${r.words} words, ${formatMinutes(r.minutes)} out loud.`));
  top.append(dial, sum);
  wrap.append(top);

  // The one fix
  const fix = el("div", "sc-one");
  fix.append(el("p", "sc-kicker", "The one fix that will help most"), el("h3", "", r.headline.title), el("p", "", r.headline.text));
  if (r.headline.link) {
    const a = el("a", "sc-link", r.headline.link.label);
    a.href = r.headline.link.href;
    fix.append(a);
  }
  wrap.append(fix);

  const working = el("p", "sc-working");
  working.append(el("strong", "", "What's working: "), document.createTextNode(r.working));
  wrap.append(working);

  // Quick scores
  const bars = el("ul", "sc-bars");
  bars.setAttribute("aria-label", "Quick scores");
  for (const g of r.groups) {
    const li = el("li", `sc-${tone(g.score)}`);
    const bar = el("span", "sc-bar");
    const fill = el("span");
    fill.style.width = `${Math.max(4, g.score)}%`;
    bar.append(fill);
    li.append(el("span", "sc-bar-label", g.label), bar, el("span", "sc-bar-num", String(g.score)));
    bars.append(li);
  }
  wrap.append(bars);

  // Every check, collapsed
  const all = el("details", "sc-all");
  all.append(el("summary", "", `See all ${r.checks.length} checks`));
  const list = el("ul");
  for (const c of r.checks) {
    const li = el("li");
    const head = el("p", "sc-check-head");
    head.append(el("strong", "", c.label), el("span", `sc-pill sc-${c.status}`, c.score === null ? STATUS_LABEL.na : `${STATUS_LABEL[c.status]} · ${c.score}`));
    li.append(head, el("p", "", c.reason));
    if (c.link && c.id === "quotes") {
      const a = el("a", "sc-link", c.link.label);
      a.href = c.link.href;
      li.append(a);
    }
    list.append(li);
  }
  all.append(list);
  wrap.append(all);

  // Upsell
  const cta = el("div", "sc-cta");
  cta.append(
    el("h3", "", r.score >= 85 ? "Want a few more versions to compare?" : "Want a hand with the rest?"),
    el("p", "", "Tell us your stories and we'll write three complete drafts around them: your tone, a lighter take and a short-and-sweet version, with up to 15 rewrites. $29, one-time, with a money-back guarantee."),
  );
  const go = el("a", "btn btn-yellow", "Write my speech drafts");
  go.href = "/new-wizard";
  go.addEventListener("click", () => window.plausible?.("Checker upsell", { props: { page: ctx.theme ?? "checker" } }));
  cta.append(go);
  wrap.append(cta);

  const extras = el("div", "sc-extras");
  wrap.append(extras);
  out.append(wrap);
  void addExtras(extras, r, ctx);
}

async function addExtras(box: HTMLElement, r: Report, ctx: { role: Role; names: string; text: string; theme?: string }) {
  const cfg = await getConfig();
  if (cfg.checkerEmail) {
    const f = el("form", "sc-email");
    const input = el("input");
    Object.assign(input, { type: "email", name: "email", required: true, autocomplete: "email", placeholder: "you@example.com" });
    input.setAttribute("aria-label", "Your email");
    const btn = el("button", "btn btn-grey", "Send it");
    btn.type = "submit";
    const row = el("div", "sc-email-row");
    row.append(input, btn);
    const note = el("p", "sc-note", "We save your email and your score. Never your speech.");
    const msg = el("p", "sc-note");
    msg.setAttribute("role", "status");
    f.append(el("span", "", "Email me my score and our speech checklist"), row, note, msg);
    f.addEventListener("submit", async (e) => {
      e.preventDefault();
      btn.disabled = true;
      const res = await fetch("/api/checker/report", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: input.value, score: r.score, source: ctx.theme ?? "checker" }),
      }).catch(() => null);
      const body = res ? await res.json().catch(() => ({})) : {};
      if (res?.ok) {
        msg.textContent = "Thanks, it's on its way.";
        window.plausible?.("Checker email", { props: { page: ctx.theme ?? "checker" } });
      } else {
        msg.textContent = body.error || "That didn't go through. Please try again.";
        btn.disabled = false;
      }
    });
    box.append(f);
  }
  if (cfg.checkerAI) {
    const d = el("div", "sc-ai");
    d.append(el("h3", "", "Want a deeper review?"), el("p", "sc-note", "This one sends your draft to our server so our AI can read it. We don't store it."));
    const b = el("button", "btn btn-grey", "Get a deeper review");
    const res = el("div", "sc-ai-out");
    b.addEventListener("click", async () => {
      b.disabled = true;
      res.textContent = "Reading your speech...";
      const r2 = await fetch("/api/checker/deep-review", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ role: ctx.role, names: ctx.names, text: ctx.text }),
      }).catch(() => null);
      const body = r2 ? await r2.json().catch(() => ({})) : {};
      res.textContent = r2?.ok ? body.review : body.error || "That didn't work. Please try again.";
      b.disabled = false;
    });
    d.append(b, res);
    box.append(d);
  }
}
