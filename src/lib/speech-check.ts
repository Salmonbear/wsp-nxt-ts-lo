// Free wedding speech checker: rules only, runs in the visitor's browser. The speech text never
// leaves their device; nothing here touches the network. Tested by tests/speech-check.test.ts.
//
// assessSpeech() runs ten checks, each scored 0 to 100 (or null when it doesn't apply), weights
// them by role, and picks ONE headline fix: the failing check with the biggest weighted gap.
// Keep this file free of imports so the tests can load it with plain Node.

export type Role = "best-man" | "maid-of-honor" | "father-of-the-bride" | "mother-of-the-bride" | "groom" | "bride" | "other";

export const ROLES: { id: Role; label: string }[] = [
  { id: "best-man", label: "Best man" },
  { id: "maid-of-honor", label: "Maid of honor or bridesmaid" },
  { id: "father-of-the-bride", label: "Father of the bride" },
  { id: "mother-of-the-bride", label: "Mother of the bride" },
  { id: "groom", label: "Groom" },
  { id: "bride", label: "Bride" },
  { id: "other", label: "Someone else" },
];

export type CheckId = "length" | "opening" | "names" | "specifics" | "risky" | "thanks" | "balance" | "toast" | "sayability" | "quotes";
export type GroupId = "timing" | "stories" | "couple" | "safe" | "shape";

export interface Check {
  id: CheckId;
  group: GroupId;
  label: string;
  /** 0 to 100, or null when the check doesn't apply (left out of the overall score). */
  score: number | null;
  weight: number;
  status: "good" | "ok" | "fix" | "na";
  /** What we found, in plain English. */
  reason: string;
  /** Headline-ready title and advice, set when there's something worth fixing. */
  fixTitle?: string;
  fix?: string;
  /** A specific compliment, set when the check went well. */
  praise?: string;
  /** Link that helps with this check, e.g. a quotes page. */
  link?: { href: string; label: string };
}

export interface Report {
  score: number;
  verdict: string;
  words: number;
  minutes: number;
  checks: Check[];
  groups: { id: GroupId; label: string; score: number }[];
  headline: { checkId: CheckId | "practice"; title: string; text: string; link?: { href: string; label: string } };
  working: string;
  /** Machine-readable issue codes (used by the tests and analytics). */
  flags: string[];
}

export interface CheckInput {
  role: Role;
  /** The couple's names, free text: "Sam and Alex", "Sam & Alex", "Sam, Alex". Optional. */
  names?: string;
  text: string;
  /** Quote page slug the visitor came from, e.g. "star-wars". */
  theme?: string;
  /** Quotes we know (e.g. from our quote pages), so we can spot one used without an introduction. */
  knownQuotes?: string[];
}

export const WORDS_PER_MINUTE = 130;
export const MIN_WORDS = 25;

interface RoleCfg { ideal: [number, number]; thanks: boolean; speaksToPartner: boolean; storyWeight: number }
const ROLE_CFG: Record<Role, RoleCfg> = {
  "best-man": { ideal: [3, 5], thanks: false, speaksToPartner: false, storyWeight: 1.4 },
  "maid-of-honor": { ideal: [3, 5], thanks: false, speaksToPartner: false, storyWeight: 1.4 },
  "father-of-the-bride": { ideal: [3, 6], thanks: true, speaksToPartner: false, storyWeight: 1.2 },
  "mother-of-the-bride": { ideal: [3, 5], thanks: true, speaksToPartner: false, storyWeight: 1.2 },
  groom: { ideal: [3, 6], thanks: true, speaksToPartner: true, storyWeight: 1.1 },
  bride: { ideal: [3, 6], thanks: true, speaksToPartner: true, storyWeight: 1.1 },
  other: { ideal: [2, 5], thanks: false, speaksToPartner: false, storyWeight: 1.3 },
};

const GROUPS: { id: GroupId; label: string }[] = [
  { id: "timing", label: "Length and flow" },
  { id: "stories", label: "Stories and detail" },
  { id: "couple", label: "About the couple" },
  { id: "safe", label: "Room-safe" },
  { id: "shape", label: "Opening and toast" },
];

// ---------------------------------------------------------------- text helpers

function normalise(text: string): string {
  return text
    .replace(/\r/g, "")
    .replace(/[‘’‛]/g, "'")
    .replace(/[“”„]/g, '"')
    .replace(/[\u2013\u2014]/g, " - ")
    .replace(/[ \t]+/g, " ")
    .trim();
}

function words(text: string): string[] {
  return text.match(/[A-Za-z0-9À-ɏ']+/g) ?? [];
}

function sentences(text: string): string[] {
  return text
    .split(/\n+|(?<=[.!?]["')]?)\s+(?=["'(]?[A-Z0-9])/)
    .map((s) => s.trim())
    .filter((s) => words(s).length > 0);
}

function paragraphs(text: string): string[] {
  return text.split(/\n\s*\n|\n/).map((p) => p.trim()).filter((p) => words(p).length > 0);
}

/** The first n words of a string, with "..." if cut. */
function opening(s: string, n = 8): string {
  const w = s.trim().split(/\s+/);
  return w.length <= n ? s.trim().replace(/[.,;:!?]+$/, "") : w.slice(0, n).join(" ").replace(/[.,;:!?]+$/, "") + "...";
}

/** Their own words around a match: the whole sentence if it's short, else a window with "...". */
function around(text: string, index: number, length: number, pad = 7): string {
  const start = Math.max(text.lastIndexOf(". ", index), text.lastIndexOf("! ", index), text.lastIndexOf("? ", index), text.lastIndexOf("\n", index));
  const ends = [". ", "! ", "? ", "\n"].map((d) => text.indexOf(d, index + length)).filter((i) => i >= 0);
  const end = ends.length ? Math.min(...ends) + 1 : text.length;
  const sentence = text.slice(start < 0 ? 0 : start + 1, end).trim();
  const tidy = (x: string) => x.replace(/^["'\s]+|["'\s]+$/g, "").replace(/[.,;:!?]+$/, "").replace(/"/g, "'");
  if (words(sentence).length <= 22) return tidy(sentence);
  const before = text.slice(start < 0 ? 0 : start + 1, index).split(/\s+/).slice(-pad).join(" ");
  const after = text.slice(index + length).split(/[\n.!?]/)[0].split(/\s+/).slice(0, pad + 1).join(" ");
  const lead = text.slice(start < 0 ? 0 : start + 1, index).trim().split(/\s+/).length > pad ? "..." : "";
  return lead + tidy((before + text.slice(index, index + length) + after).replace(/\s+/g, " ").trim()) + "...";
}

function countMatches(text: string, re: RegExp): number {
  return (text.match(re) ?? []).length;
}

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

const clamp = (n: number, lo = 0, hi = 100) => Math.max(lo, Math.min(hi, n));

function status(score: number | null): Check["status"] {
  if (score === null) return "na";
  return score >= 80 ? "good" : score >= 60 ? "ok" : "fix";
}

export function formatMinutes(m: number): string {
  if (m < 1) return "under a minute";
  const half = Math.round(m * 2) / 2;
  const whole = Math.floor(half);
  const unit = half === 1 ? "minute" : "minutes";
  return half % 1 ? `about ${whole} and a half minutes` : `about ${whole} ${unit}`;
}

export function parseNames(names: string | undefined): string[] {
  if (!names) return [];
  return names
    .split(/\s*(?:,|&|\+|\/|\band\b)\s*/i)
    .map((n) => n.trim().split(/\s+/)[0] ?? "")
    .map((n) => n.replace(/[^A-Za-zÀ-ɏ'-]/g, ""))
    .filter((n) => n.length >= 2)
    .map((n) => n[0].toUpperCase() + n.slice(1))
    .slice(0, 2);
}

function nameCount(text: string, name: string): number {
  // Case-sensitive on the capital so "Will" doesn't match "will".
  return countMatches(text, new RegExp(`\\b${escapeRe(name)}(?:'s)?\\b`, "g"));
}

// ---------------------------------------------------------------- the checks

interface Ctx {
  role: Role;
  cfg: RoleCfg;
  text: string;
  lower: string;
  sents: string[];
  paras: string[];
  wordCount: number;
  minutes: number;
  names: string[];
  /** "Sam", "Sam and Alex" or "the couple", for advice text. */
  them: string;
  theme?: string;
  knownQuotes: string[];
}

function checkLength(c: Ctx): Check {
  const [lo, hi] = c.cfg.ideal;
  const m = c.minutes;
  let score: number;
  if (m < 1) score = 15;
  else if (m < 2) score = 15 + (m - 1) * 40;
  else if (m < lo) score = 55 + ((m - 2) / (lo - 2)) * 45;
  else if (m <= hi) score = 100;
  else if (m <= 7) score = 100 - ((m - hi) / (7 - hi)) * 30;
  else score = Math.max(10, 70 - (m - 7) * 15);
  score = Math.round(clamp(score));

  const reason = `${c.wordCount} words, which is ${formatMinutes(m)} out loud at a relaxed pace. For your speech, ${lo} to ${hi} minutes is the sweet spot.`;
  const check: Check = { id: "length", group: "timing", label: "Length and speaking time", score, weight: 1.2, status: status(score), reason };
  if (m > hi) {
    const cut = c.wordCount - hi * WORDS_PER_MINUTE;
    const longest = [...c.paras].sort((a, b) => words(b).length - words(a).length)[0];
    check.fixTitle = `Trim it to about ${hi} minutes`;
    check.fix =
      `At ${formatMinutes(m)}, you'll start losing the room around the ${hi}-minute mark. Aim to cut roughly ${Math.round(cut / 10) * 10} words.` +
      (c.paras.length > 2 && longest ? ` Start with your longest section, the one that begins "${opening(longest)}". Does it do a job another story already does?` : " Keep your best story and cut the one that makes the same point.");
  } else if (m < 2) {
    check.fixTitle = "Give it one more story";
    check.fix = `At ${formatMinutes(m)}, it's over before the room has settled. Add one specific story about ${c.them}: where you were, what happened, and what it showed you about them. That alone will take you to about ${lo} minutes.`;
  } else if (m >= lo && m <= hi) {
    check.praise = `The length is spot on: ${formatMinutes(m)} is long enough to say something real and short enough to keep everyone with you.`;
  }
  return check;
}

function checkOpening(c: Ctx): Check {
  const first = c.sents.slice(0, 2).join(" ");
  const firstLower = first.toLowerCase();
  let score = 100;
  let fixTitle = "";
  let fix = "";
  const dontKnow = firstLower.match(/\bfor (those|anyone|any) (of you )?(who|that) (don'?t|do not) know me\b/);
  const apology = firstLower.match(
    /\b(sorry|apologi[sz]e|bear with me|not (a|much of a|the best|a great) (public )?speaker|i'?m (so |really |very |a bit |a little )?nervous|unaccustomed to public speaking|i'?ll keep (this|it) (short|brief|quick)|i'?m not (good|great) at (this|speeches|speaking))\b/,
  );
  const dictionary = firstLower.match(/\b(dictionary|webster'?s?|oxford english) (defines|definition)|\bdefines (love|marriage)\b|\bi (googled|looked up)\b/);
  const hook = /\b(19|20)\d{2}\b|\d|"|\?/.test(c.sents[0] ?? "");

  if (apology) {
    score -= 45;
    fixTitle = "Open with confidence, not an apology";
    fix = `You start with "${around(first, apology.index!, apology[0].length)}". The room is on your side from the first word, so don't talk yourself down. Cut it and open with a moment instead: the first time you met ${c.them}, or one line that sums them up.`;
  }
  if (dontKnow) {
    score -= 40;
    if (!fixTitle) {
      fixTitle = "Swap the introduction for a moment";
      fix = `"For those who don't know me" is how half the speeches at every wedding begin. Open with a moment instead, then say who you are: "${c.names[0] ? `Twenty years ago, ${c.names[0]}` : "Twenty years ago, the groom"} stole my seat on the first day of school. I'm still waiting for it back."`;
    }
  }
  if (dictionary) {
    score -= 25;
    if (!fixTitle) {
      fixTitle = "Skip the dictionary opener";
      fix = `Opening with a definition ("${around(first, dictionary.index!, dictionary[0].length)}") is one of the most-used openings there is. A real moment with ${c.them} will always beat what the dictionary says.`;
    }
  }
  if ((c.sents[0] ?? "").split(/\s+/).length > 35) score -= 10;
  score = clamp(score);
  const check: Check = {
    id: "opening",
    group: "shape",
    label: "Opening line",
    score,
    weight: 0.8,
    status: status(score),
    reason: score === 100 ? `You open with "${opening(c.sents[0] ?? "", 10)}", with no apology and no throat-clearing.` : `Your first lines: "${opening(first, 12)}"`,
  };
  if (fixTitle) Object.assign(check, { fixTitle, fix });
  else if (hook) check.praise = `Your opening, "${opening(c.sents[0] ?? "", 9)}", gets straight into it. Rooms love that.`;
  return check;
}

function checkNames(c: Ctx): Check {
  const base = { id: "names" as const, group: "couple" as const, label: "Both names", weight: c.cfg.speaksToPartner ? 0.4 : 1.0 };
  if (!c.names.length) {
    return { ...base, score: null, status: "na", reason: "Add the couple's names above and we'll check you mention both of them." };
  }
  const counts = c.names.map((n) => nameCount(c.text, n));
  const [a, b] = c.names;
  const [ca, cb = 0] = counts;
  let score: number;
  let reason = c.names.map((n, i) => `${n}: ${counts[i] === 0 ? "not mentioned" : counts[i] === 1 ? "once" : `${counts[i]} times`}`).join(". ") + ".";
  const check: Check = { ...base, score: 0, status: "fix", reason };
  if (c.cfg.speaksToPartner) {
    // Bride and groom talk TO their partner ("you"), so one mention by name is plenty.
    score = Math.max(...counts) >= 1 ? 100 : 60;
    if (score < 100) {
      check.fixTitle = "Say their name";
      check.fix = `You never say ${c.names.join(" or ")} by name. Saying your partner's name once, slowly, before the line that matters most, is a lovely moment for the room.`;
    } else check.praise = "You speak to your partner directly, which is exactly right for your speech.";
  } else if (c.names.length === 1) {
    score = ca >= 2 ? 100 : ca === 1 ? 75 : 30;
    reason += " Add the other name above to check you mention them both.";
  } else if (ca === 0 && cb === 0) {
    score = 20;
    check.fixTitle = "Use their names";
    check.fix = `We couldn't find ${a} or ${b} by name. Use their names, especially in the stories and the toast; it makes every line land as being about them.`;
  } else if (ca === 0 || cb === 0) {
    const [has, missing, n] = ca === 0 ? [b, a, cb] : [a, b, ca];
    score = 35;
    check.fixTitle = `Give ${missing} a moment of their own`;
    check.fix = `You mention ${has} ${n === 1 ? "once" : `${n} times`} but ${missing} doesn't appear at all. Half the room is there for ${missing}. Add a few lines about them by name: the first time you met them, or the moment you knew they were right for ${has}.`;
  } else if (Math.min(ca, cb) === 1) {
    const [more, less, n] = ca >= cb ? [a, b, ca] : [b, a, cb];
    score = 70;
    check.fixTitle = `Give ${less} more than one mention`;
    check.fix = `${more} gets ${n} mentions and ${less} gets one. You don't need to balance it exactly, but add one line that's only about ${less}: something they do that you love, or what changed in ${more} when they met.`;
  } else {
    score = Math.max(ca, cb) / Math.min(ca, cb) > 6 ? 85 : 100;
    check.praise = `You bring in both ${a} and ${b} by name, so it feels like a speech for the two of them.`;
  }
  check.reason = reason;
  check.score = score;
  check.status = status(score);
  return check;
}

const CLICHES: [RegExp, string][] = [
  [/\bperfect (couple|match|pair)\b/gi, "perfect couple"],
  [/\bsoul ?mates?\b/gi, "soulmate"],
  [/\bmade for each other\b/gi, "made for each other"],
  [/\bmeant to be\b/gi, "meant to be"],
  [/\bmatch made in heaven\b/gi, "match made in heaven"],
  [/\bhappily ever after\b/gi, "happily ever after"],
  [/\blove of (his|her|their|my) life\b/gi, "love of their life"],
  [/\bwords (cannot|can'?t) (express|describe)\b/gi, "words can't express"],
  [/\bcan'?t put (it )?into words\b/gi, "can't put into words"],
  [/\bwithout further ado\b/gi, "without further ado"],
  [/\blast but not least\b/gi, "last but not least"],
  [/\btie the knot\b/gi, "tie the knot"],
  [/\bpartner in crime\b/gi, "partner in crime"],
  [/\b(complete|completes) (each other|him|her)\b/gi, "complete each other"],
  [/\bbetter half\b/gi, "better half"],
  [/\bfound (the one|their person|his person|her person)\b/gi, "found the one"],
  [/\bbring out the best in each other\b/gi, "bring out the best in each other"],
  [/\bfairy ?tale\b/gi, "fairytale"],
];
const PRAISE_WORDS = /\b(amazing|incredible|awesome|perfect|wonderful|beautiful|special|lovely|fantastic|great|best)\b/gi;
const MONTHS = "january|february|march|april|may|june|july|august|september|october|november|december";
const DAYS = "monday|tuesday|wednesday|thursday|friday|saturday|sunday";

function checkSpecifics(c: Ctx): Check {
  const kinds: Record<"place" | "said" | "year" | "time" | "number", Set<string>> = { place: new Set(), said: new Set(), year: new Set(), time: new Set(), number: new Set() };
  const t = c.text;
  for (const m of t.matchAll(/\b(19[5-9]\d|20[0-4]\d)\b/g)) kinds.year.add(m[0]);
  for (const m of t.matchAll(/\b\d+(?:[.,:]\d+)?(?:am|pm|st|nd|rd|th|%)?\b/gi)) if (!kinds.year.has(m[0])) kinds.number.add(m[0]);
  for (const m of t.matchAll(/\b(two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|twenty|thirty|forty|fifty|hundred|thousand)\b/gi)) kinds.number.add(m[0].toLowerCase());
  for (const m of t.matchAll(/"([^"\n]{3,240})"/g)) if (words(m[1]).length >= 2) kinds.said.add(`"${opening(m[1], 4)}"`);
  const skip = new Set(["I", "God", "Mr", "Mrs", "Ms", "Mx", ...c.names]);
  for (const m of t.matchAll(/\b(?:in|at|to|from|on|near|outside|above)\s+(?:the\s+)?((?:[A-Z][a-zA-Z'\u00C0-\u024F]+)(?:\s+[A-Z][a-zA-Z'\u00C0-\u024F]+)*)/g)) {
    if (!skip.has(m[1]) && !new RegExp(`^(${MONTHS}|${DAYS})$`, "i").test(m[1])) kinds.place.add(m[1]);
  }
  const timeRe = new RegExp(
    `\\b(the (night|day|morning|summer|winter|spring|autumn|fall|weekend|week|year) (of|we|when|before|after|that|they|he|she|i)|first (day|date|time|night|week|flat|apartment|house|car)|last (summer|year|christmas)|${MONTHS}|${DAYS}|christmas|new year'?s?)\\b`,
    "gi",
  );
  for (const m of t.matchAll(timeRe)) kinds.time.add(m[0].toLowerCase());
  const found = new Set(Object.values(kinds).flatMap((k) => [...k]));
  // Show a mix of kinds back to them: a place, a quoted line, a year, then anything else.
  const examples = [kinds.place, kinds.said, kinds.year, kinds.time, kinds.number].flatMap((k) => [...k].slice(0, 1)).slice(0, 3);
  const show = (e: string) => (e.startsWith('"') ? e : `"${e}"`);

  const per100 = (n: number) => (n / Math.max(c.wordCount, 1)) * 100;
  const density = per100(found.size);

  const cliches: { phrase: string; index: number; length: number; label: string }[] = [];
  for (const [re, label] of CLICHES) for (const m of t.matchAll(re)) cliches.push({ phrase: m[0], index: m.index!, length: m[0].length, label });
  const bf = [...t.matchAll(/\bbest friends?\b/gi)];
  if (bf.length > 2) for (const m of bf.slice(2)) cliches.push({ phrase: m[0], index: m.index!, length: m[0].length, label: "best friend" });
  cliches.sort((x, y) => x.index - y.index);
  const praiseWords = countMatches(t, PRAISE_WORDS);
  const praiseExcess = Math.max(0, per100(praiseWords) - 1.5);

  let score = 30 + Math.min(1, density / 4) * 70;
  score -= Math.min(40, cliches.length * 7);
  score -= Math.min(20, praiseExcess * 10);
  score = Math.round(clamp(score));

  const reason =
    `${found.size} concrete detail${found.size === 1 ? "" : "s"} (places, years, numbers, things people said)` +
    (examples.length ? `, like ${examples.map(show).join(", ")}` : "") +
    `. ${cliches.length ? `${cliches.length} well-worn phrase${cliches.length === 1 ? "" : "s"}` : "No well-worn phrases"}${cliches.length ? ` ("${[...new Set(cliches.map((x) => x.label))].slice(0, 3).join('", "')}")` : ""}.`;
  const check: Check = { id: "specifics", group: "stories", label: "Real stories, not generic praise", score, weight: c.cfg.storyWeight, status: status(score), reason };
  if (score < 80) {
    if (cliches.length) {
      const x = cliches[0];
      check.fixTitle = "Swap a cliche for something only you saw";
      check.fix = `You say "${around(t, x.index, x.length)}". It's lovely, but it's what every couple hears. Replace it with one moment that proves it: where you were, what ${c.names[0] ?? "they"} said or did, and what happened next. The room will remember the moment, not the adjective.`;
    } else {
      check.fixTitle = "Add the details the room can picture";
      check.fix = `There's real warmth here, but ${found.size ? `only ${found.size} detail${found.size === 1 ? "" : "s"} people can see` : "no details yet that people can picture"} (places, dates, things someone said) in ${c.wordCount} words. Take your best story and add where you were, when it was, and one thing someone actually said, word for word.`;
    }
  } else {
    check.praise = `You've got real detail in here (${examples.map(show).join(", ")}). That's what people remember and repeat at the bar afterwards.`;
  }
  return check;
}

interface RiskCat { id: string; penalty: number; cap: number; severe: boolean; re: RegExp; title: string; advice: (snip: string, c: Ctx, n: number) => string }
const RISKS: RiskCat[] = [
  {
    id: "ex",
    penalty: 30,
    cap: 45,
    severe: true,
    re: /\b(?:(?:his|her|their|my|your) ex\b|ex[- ]?(?:girlfriend|boyfriend|wife|husband|partner|fianc[eé]e?)s?\b|exes\b|previous (?:girlfriends|boyfriends)\b|former (?:girlfriend|boyfriend|wife|husband)\b|first wife\b)/gi,
    title: "Lose the line about the ex",
    advice: (s) => `Cut the line "${s}". Exes are the one subject every guide, every grandparent and every partner agrees on: leave them out entirely, even as a joke.`,
  },
  {
    id: "crude",
    penalty: 30,
    cap: 45,
    severe: true,
    re: /\b(?:sex(?:ual|y)?|shag(?:ged|ging)?|bonk(?:ed|ing)?|hook(?:ed)? up|one[- ]night stands?|strip ?club|strippers?|naked|condoms?|threesome|porn\w*|horny|knickers|lost (?:his|her|their) virginity|virgin)\b/gi,
    title: "Cut the line that will make grandparents wince",
    advice: (s) => `"${s}" will land very differently with grandparents and kids in the room. Keep the story if you love it, but lose that detail. The laugh usually survives without it.`,
  },
  {
    id: "swearing",
    penalty: 25,
    cap: 40,
    severe: true,
    re: /\b(?:fuck\w*|shit\w*|cunt|twat|wank\w*|bollocks|bastard|bitch\w*|dickhead|prick|arsehole|asshole)\b/gi,
    title: "Swap out the swearing",
    advice: (s) => `Swap the swearing in "${s}" for a clean word. Even friendly rooms flinch when grandparents are listening, and it's often the line people quote back.`,
  },
  {
    id: "drinking",
    penalty: 12,
    cap: 30,
    severe: false,
    re: /\b(?:drunk(?:en)?|wasted|hammered|smashed|plastered|legless|blacked out|blackout|hangover|hungover|threw up|throwing up|vomit\w*|puk(?:e|ed|ing)|pissed|tequila|shots|bender|on the lash)\b/gi,
    title: "Fewer drinking stories",
    advice: (s, c, n) =>
      `${n > 1 ? `There are ${n} drinking references in here. ` : ""}The line "${s}" makes the story about the night out rather than about ${c.them}. One drinking story is fine; keep the part that shows who they are and trim the rest.`,
  },
  {
    id: "in-joke",
    penalty: 12,
    cap: 24,
    severe: false,
    re: /\b(?:you had to be there|inside joke|in-joke|you know who you are|if you know,? you know|iykyk|we all know what happened|what happens in \w+,? stays|(?:won'?t|can'?t|not going to|shan'?t|better not) (?:go into|mention|talk about|say) (?:what|the details|exactly|it|that)|those (?:of you )?who were there|(?:he|she|they)'?ll know what i mean|ask (?:him|her|them) about)\b/gi,
    title: "Let the whole room in on the joke",
    advice: (s) => `"${s}" is a nod to the people who were there, and most of the room wasn't. Either tell the story so everyone gets it, or cut it. A joke half the room can't follow feels like a closed door.`,
  },
  {
    id: "marriage-joke",
    penalty: 10,
    cap: 20,
    severe: false,
    re: /\b(?:ball and chain|old ball|life sentence|divorce|prenup|trouble and strife|under the thumb|last night of freedom|game over|happy wife,? happy life)\b/gi,
    title: "Tease the person, not the marriage",
    advice: (s) => `Lines like "${s}" are old and a bit sour on the day itself. Tease the person all you like; keep the marriage itself off-limits.`,
  },
  {
    id: "mild-swearing",
    penalty: 6,
    cap: 12,
    severe: false,
    re: /\b(?:damn|crap|arse|bloody hell|bugger|sod)\b/gi,
    title: "Think twice about the mild swearing",
    advice: (s) => `"${s}" is mild, but think about who's in the front row. A clean swap rarely costs the laugh.`,
  },
];

function checkRisky(c: Ctx): Check & { severe: boolean; hits: string[] } {
  let penalty = 0;
  let worst: { cat: RiskCat; snip: string; n: number; cost: number } | null = null;
  const hits: string[] = [];
  for (const cat of RISKS) {
    const ms = [...c.text.matchAll(cat.re)];
    if (!ms.length) continue;
    hits.push(cat.id);
    const cost = Math.min(cat.cap, ms.length * cat.penalty);
    penalty += cost;
    const snip = around(c.text, ms[0].index!, ms[0][0].length);
    if (!worst || cost > worst.cost) worst = { cat, snip, n: ms.length, cost };
  }
  const score = clamp(100 - penalty);
  const severe = hits.some((h) => RISKS.find((r) => r.id === h)!.severe);
  const check: Check & { severe: boolean; hits: string[] } = {
    id: "risky",
    group: "safe",
    label: "Room-safe content",
    score,
    weight: 1.4,
    status: status(score),
    reason: hits.length
      ? `We spotted: ${hits.map((h) => ({ ex: "an ex", crude: "crude content", swearing: "swearing", drinking: "drinking stories", "in-joke": "an in-joke", "marriage-joke": "a marriage joke", "mild-swearing": "mild swearing" })[h]).join(", ")}.`
      : "No exes, crude lines, swearing or in-jokes.",
    severe,
    hits,
  };
  if (worst) {
    check.fixTitle = worst.cat.title;
    check.fix = worst.cat.advice(worst.snip, c, worst.n);
  } else check.praise = "Nothing in here would make a grandparent wince. The room is safe in your hands.";
  return check;
}

function checkThanks(c: Ctx): Check {
  const base = { id: "thanks" as const, group: "shape" as const, label: "Thank-yous" };
  const thanksRe = /\b(thank(?:s| you)|grateful|appreciate|welcome)\b/gi;
  const n = countMatches(c.text, thanksRe);
  if (!c.cfg.thanks) {
    return { ...base, weight: 0, score: null, status: "na", reason: n ? `You include ${n} thank-you${n === 1 ? "" : "s"}. Optional for your speech, and a nice touch.` : "Thank-yous are optional for your speech. A quick one for the hosts is a nice touch, not a must." };
  }
  const thankSents = c.sents.filter((s) => /\b(thank|grateful|appreciate|welcome)/i.test(s)).join(" ");
  const family = /\b(parents|mum|mom|dad|mother|father|family|in-laws)\b/i.test(thankSents);
  const guests = /\b(everyone|everybody|guests|all of you|for coming|being here|made it|travelled|traveled)\b/i.test(thankSents);
  let score = n === 0 ? 25 : n === 1 ? 70 : 90;
  if (family && guests) score = 100;
  const who: Record<Role, string> = {
    groom: "everyone for coming, both sets of parents, and anyone who helped make the day happen",
    bride: "everyone for coming, both families, and anyone who helped make the day happen",
    "father-of-the-bride": `everyone for coming, and a proper welcome for ${c.names[1] ?? "your new son- or daughter-in-law"} into the family`,
    "mother-of-the-bride": `everyone for coming, and a warm welcome for ${c.names[1] ?? "your new son- or daughter-in-law"} into the family`,
    "best-man": "",
    "maid-of-honor": "",
    other: "",
  };
  const check: Check = {
    ...base,
    weight: 0.9,
    score,
    status: status(score),
    reason: n ? `${n} thank-you${n === 1 ? "" : "s"} or welcome${n === 1 ? "" : "s"}${family ? ", including family" : ""}${guests ? ", including the guests" : ""}.` : "No thank-yous yet.",
  };
  if (score < 100) {
    check.fixTitle = n ? "Round out your thank-yous" : "Add your thank-yous";
    check.fix = `For your speech, the room expects a few thank-yous: ${who[c.role]}. Put them near the start, before the stories, and keep each to one line so they don't drag.`;
  } else check.praise = "Your thank-yous cover the people who matter, which is exactly what your speech needs to do.";
  return check;
}

function checkBalance(c: Ctx): Check {
  const firstRe = /\b(i|me|my|mine|myself|i'm|i've|i'd|i'll)\b/gi;
  const iCount = countMatches(c.text, firstRe);
  const named = c.names.reduce((n, name) => n + nameCount(c.text, name), 0);
  const coupleWords = countMatches(c.text, /\b(you two|the two of (you|them)|both of you|the couple|newlyweds|bride|groom|husband|wife|together|the happy couple)\b/gi);
  const third = countMatches(c.text, /\b(he|him|his|she|her|hers|they|them|their)\b/gi);
  const you = c.cfg.speaksToPartner ? countMatches(c.text, /\b(you|your|yours|we|us|our)\b/gi) : 0;
  const coupleRefs = named + coupleWords + third * 0.5 + you;
  const share = iCount / Math.max(1, iCount + coupleRefs);
  const [good, bad] = c.cfg.speaksToPartner ? [0.65, 0.88] : [0.5, 0.8];
  const score = Math.round(clamp(share <= good ? 100 : 100 - ((share - good) / (bad - good)) * 70, 30));
  const check: Check = {
    id: "balance",
    group: "couple",
    label: "About them, not you",
    score,
    weight: 0.8,
    status: status(score),
    reason: `You say "I", "me" or "my" ${iCount} times, against about ${Math.round(coupleRefs)} mentions of the couple.`,
  };
  if (score < 80) {
    const heavy = [...c.paras].sort((a, b) => countMatches(b, firstRe) / words(b).length - countMatches(a, firstRe) / words(a).length)[0] ?? "";
    check.fixTitle = "Turn the spotlight back on them";
    check.fix = `A lot of this is about you: "I", "me" or "my" come up ${iCount} times. The part starting "${opening(heavy)}" is mostly your side of things. Keep the story, but end it on what it showed you about ${c.them}.`;
  } else if (iCount > 0) check.praise = `The spotlight stays on ${c.them}, not on you. That's harder than it looks.`;
  return check;
}

function checkToast(c: Ctx): Check {
  const all = words(c.text);
  const endText = c.text.split(/\s+/).slice(-60).join(" ");
  const raiseRe = /\b(raise|lift|charge|grab|fill|pick up) (your|their|a|those|up your) (glass|glasses|drinks?|flutes?)|\b(be upstanding|on your feet|please (stand|rise)|stand (up )?(and|with me)|join me in (a toast|raising|toasting|wishing))\b/i;
  const nameToast = c.names.length === 2 ? new RegExp(`\\bto ${escapeRe(c.names[0])} (and|&) ${escapeRe(c.names[1])}\\b|\\bto ${escapeRe(c.names[1])} (and|&) ${escapeRe(c.names[0])}\\b`, "i") : /$^/;
  const toRe = /\b(to the (happy couple|bride and groom|newlyweds|couple|new mr|new mrs|bride|groom|two of you)|here'?s to|cheers|a toast to|to (mr|mrs|mx)\.? and (mr|mrs|mx)|to [A-Z][a-z]+ (and|&) [A-Z][a-z]+)\b/;
  const endRaise = raiseRe.test(endText);
  const endTo = toRe.test(endText) || nameToast.test(endText) || /\bcheers\b/i.test(endText);
  const anyToast = raiseRe.test(c.text) || toRe.test(c.text) || nameToast.test(c.text);
  let score: number;
  if (endRaise && endTo) score = 100;
  else if (endRaise || endTo) score = 75;
  else if (anyToast) score = 45;
  else score = 15;
  const toastLine = c.names.length === 2 ? `To ${c.names[0]} and ${c.names[1]}!` : "To the happy couple!";
  const check: Check = {
    id: "toast",
    group: "shape",
    label: "A clear toast to finish",
    score,
    weight: 1.0,
    status: status(score),
    reason:
      score === 100 ? "You finish with a proper raise-your-glasses toast." : score === 75 ? "There's a toast at the end, but it's missing either the glasses line or who it's to." : score === 45 ? "There's a toast in there, but not at the very end." : "No toast at the end yet.",
  };
  if (score < 100) {
    check.fixTitle = score === 15 ? "Finish with a toast" : "Make the toast unmissable";
    check.fix =
      score === 75
        ? `Make your last two lines do both jobs: "So please, everyone, raise your glasses. ${toastLine}" It tells the room exactly what to do, and it tells the DJ and the photographer you're done.`
        : `End with a clear toast so the room knows it's their moment: "So please, everyone, raise your glasses. ${toastLine}" Make it the very last thing you say${score === 45 ? "; nothing after it" : ""}.`;
  } else check.praise = `You land it with a proper toast, so the room knows exactly when to cheer.`;
  void all;
  return check;
}

function checkSayability(c: Ctx): Check {
  const lens = c.sents.map((s) => words(s).length);
  const avg = lens.reduce((a, b) => a + b, 0) / Math.max(1, lens.length);
  const long = lens.filter((n) => n > 30).length;
  const veryLong = lens.filter((n) => n > 45).length;
  const wall = c.paras.length <= 1 && c.wordCount > 250;
  let score = 100 - long * 10 - veryLong * 10 - Math.max(0, avg - 20) * 4 - (wall ? 10 : 0);
  score = Math.round(clamp(score, 20));
  const longestIdx = lens.indexOf(Math.max(...lens));
  const check: Check = {
    id: "sayability",
    group: "timing",
    label: "Easy to say out loud",
    score,
    weight: 0.7,
    status: status(score),
    reason: `Sentences average ${Math.round(avg)} words${long ? `; ${long} run past 30 words` : ""}${wall ? ". It's one long block of text" : ""}.`,
  };
  if (score < 80) {
    if (long) {
      check.fixTitle = "Break up your longest sentence";
      check.fix = `Your sentence starting "${opening(c.sents[longestIdx])}" runs to ${lens[longestIdx]} words. Out loud, you'll run out of breath halfway through. Split it into two or three short lines; short sentences are where the laughs land.`;
    } else if (wall) {
      check.fixTitle = "Break it into paragraphs";
      check.fix = "It's one long block, which is hard to find your place in when you look up. Give each story its own paragraph and leave a blank line between them. Those gaps are your natural pauses too.";
    } else {
      check.fixTitle = "Shorten your sentences";
      check.fix = `Your sentences average ${Math.round(avg)} words. Aim for 12 to 18. Read it out loud once and put a full stop wherever you naturally breathe.`;
    }
  } else check.praise = "Your sentences are a comfortable length to say out loud, with room to breathe.";
  return check;
}

const ATTRIBUTION = /\b(once said|famously said|said it best|put it best|in the words of|to quote|as the (saying|song|poem|quote|old saying) goes|(the bible|the poet|the song|the film|the movie) (says|said)|(?:as|like) [A-Z][\w.' ]{1,30} (once )?(said|says|put it|wrote|sang|told us)|there'?s a (quote|line|saying))\b|\b[A-Z][\w.']+ (?:once (?:said|wrote|put it|sang)|wrote|sang|put it)( that)?,? "/;
const TIE = /\b(you two|the two of you|both of you|that'?s (exactly|what|you|them|why|how|so)|which is (exactly|why|what|how)|and that'?s|just like|reminds me|i think of|i thought of|says it all|sums (up|them up|you up)|could have been written (for|about))\b/i;
const FAMOUS = [
  "do or do not there is no try", "may the force be with you", "i love you i know", "the force will be with you always",
  "after all this time always", "to infinity and beyond", "love is patient love is kind", "the course of true love never did run smooth",
  "love all trust a few", "doubt thou the stars are fire", "you belong with me", "i'd marry you with paper rings",
  "whatever our souls are made of", "you had me at hello", "as you wish", "i love you three thousand",
  "some people are worth melting for", "if you live to be a hundred", "two souls with but a single thought",
];

function normQ(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9' ]+/g, " ").replace(/'/g, "").replace(/\s+/g, " ").trim();
}

function checkQuotes(c: Ctx): Check {
  const themeHref = c.theme ? `/quotes/${c.theme}` : "/quotes";
  const link = { href: themeHref, label: c.theme ? "See how to tie these quotes to the couple" : "Browse wedding speech quotes" };
  const known = [...FAMOUS, ...c.knownQuotes].map(normQ).map((q) => q.split(" ").slice(0, 6).join(" ")).filter((q) => q.split(" ").length >= 3);
  const used: { idx: number; snip: string; attributed: boolean }[] = [];
  c.sents.forEach((s, i) => {
    const ns = normQ(s);
    const attributed = ATTRIBUTION.test(s);
    const knownHit = known.find((q) => ns.includes(q));
    if (attributed || knownHit) {
      const q = s.match(/"([^"]{6,})"/)?.[1] ?? s;
      used.push({ idx: i, snip: opening(q, 7), attributed: attributed || (i > 0 && ATTRIBUTION.test(c.sents[i - 1])) });
    }
  });
  // Merge consecutive sentences that belong to one quote.
  const quotes = used.filter((u, i) => i === 0 || u.idx !== used[i - 1].idx + 1);
  if (!quotes.length) {
    return { id: "quotes", group: "stories", label: "Quotes", score: null, weight: 0, status: "na", reason: "No quote used. That's fine: a speech doesn't need one. If you'd like one, tie it back to the couple straight after.", link };
  }
  let score = 100;
  const flags: string[] = [];
  const untied = quotes.find((q) => {
    const after = c.sents.slice(q.idx, q.idx + 2).join(" ");
    return !(TIE.test(after) || c.names.some((n) => nameCount(c.sents[q.idx + 1] ?? "", n) > 0) || c.names.some((n) => nameCount(c.sents[q.idx], n) > 0 && !/^"/.test(c.sents[q.idx])));
  });
  const unintro = quotes.find((q) => !q.attributed);
  if (untied) { score -= 35; flags.push("untied"); }
  if (unintro) { score -= 20; flags.push("unintro"); }
  if (quotes.length > 2) { score -= 20; flags.push("many"); }
  score = clamp(score);
  const check: Check = {
    id: "quotes",
    group: "stories",
    label: "Quotes, introduced and tied back",
    score,
    weight: 0.6,
    status: status(score),
    reason: `${quotes.length} quote${quotes.length === 1 ? "" : "s"}${untied ? `; "${untied.snip}" isn't tied back to the couple` : ", tied back to the couple"}${unintro ? "; one isn't introduced" : ""}.`,
    link,
  };
  if (untied) {
    check.fixTitle = "Tie your quote back to the couple";
    check.fix = `You use "${untied.snip}", then move on. Add one line straight after that connects it to ${c.them}: "And honestly, that's ${c.names.length === 2 ? `${c.names[0]} and ${c.names[1]}` : "the two of them"} exactly..." That's what turns a borrowed line into yours.`;
  } else if (quotes.length > 2) {
    check.fixTitle = "Pick your one best quote";
    check.fix = `You use ${quotes.length} quotes. One, used well, beats three. Keep the one that sounds most like ${c.them} and let your own stories do the rest.`;
  } else if (unintro) {
    check.fixTitle = "Introduce your quote";
    check.fix = `"${unintro.snip}" arrives without an introduction, so some of the room won't know it's a quote. Lead in with who said it: "As Yoda put it..." or "There's a line from Shakespeare I keep coming back to."`;
  } else check.praise = `You introduce your quote and tie it back to ${c.them}, which is exactly how to use one.`;
  return check;
}

// ---------------------------------------------------------------- the report

export function verdictFor(score: number): string {
  if (score >= 85) return "Ready to raise a glass";
  if (score >= 70) return "Nearly there";
  if (score >= 55) return "Good bones, needs work";
  return "Let's fix the basics first";
}

export function assessSpeech(input: CheckInput): Report | { error: string } {
  const text = normalise(input.text ?? "");
  const wc = words(text).length;
  if (wc < MIN_WORDS) return { error: `Paste a bit more of your draft (at least ${MIN_WORDS} words) and we'll check it.` };
  const role = ROLE_CFG[input.role] ? input.role : "other";
  const cfg = ROLE_CFG[role];
  const names = parseNames(input.names);
  const c: Ctx = {
    role,
    cfg,
    text,
    lower: text.toLowerCase(),
    sents: sentences(text),
    paras: paragraphs(text),
    wordCount: wc,
    minutes: wc / WORDS_PER_MINUTE,
    names,
    them: names.length === 2 ? `${names[0]} and ${names[1]}` : names[0] ?? "the couple",
    theme: input.theme && /^[a-z0-9-]{1,60}$/.test(input.theme) ? input.theme : undefined,
    knownQuotes: input.knownQuotes ?? [],
  };

  const risky = checkRisky(c);
  const checks: Check[] = [
    checkLength(c),
    checkOpening(c),
    checkNames(c),
    checkSpecifics(c),
    risky,
    checkThanks(c),
    checkBalance(c),
    checkToast(c),
    checkSayability(c),
    checkQuotes(c),
  ];
  // Strip the internal fields from the risky check.
  delete (risky as Partial<typeof risky>).severe;
  delete (risky as Partial<typeof risky>).hits;

  const scored = checks.filter((k) => k.score !== null && k.weight > 0);
  const totalW = scored.reduce((a, k) => a + k.weight, 0);
  let score = Math.round(scored.reduce((a, k) => a + k.weight * (k.score as number), 0) / totalW);
  const severe = RISKS.some((r) => r.severe && new RegExp(r.re.source, "i").test(text));
  if (severe) score = Math.min(score, 65);
  if (c.minutes < 1) score = Math.min(score, 50);

  const groups = GROUPS.map((g) => {
    const ks = scored.filter((k) => k.group === g.id);
    if (!ks.length) return null;
    const w = ks.reduce((a, k) => a + k.weight, 0);
    return { ...g, score: Math.round(ks.reduce((a, k) => a + k.weight * (k.score as number), 0) / w) };
  }).filter((g): g is { id: GroupId; label: string; score: number } => g !== null);

  // The ONE fix: biggest weighted gap; anything that could upset the room jumps the queue.
  const candidates = checks
    .filter((k) => k.fix && k.score !== null)
    .map((k) => ({ k, impact: (k.weight || 0.5) * (100 - (k.score as number)) + (k.id === "risky" && severe ? 200 : 0) }))
    .sort((a, b) => b.impact - a.impact);
  const top = candidates[0];
  const headline =
    top && top.impact >= 8
      ? { checkId: top.k.id, title: top.k.fixTitle!, text: top.k.fix!, link: top.k.id === "quotes" ? top.k.link : undefined }
      : {
          checkId: "practice" as const,
          title: "Now practise it out loud",
          text: "This is in great shape. The one thing left: read it out loud three times, standing up, and time it. Mark where you'll pause for laughs, and look up at the couple for the last line.",
        };

  const praised = checks.filter((k) => k.praise && (k.score ?? 0) >= 80).sort((a, b) => b.weight * (b.score ?? 0) - a.weight * (a.score ?? 0));
  const working = praised[0]?.praise ?? "You've started, and that's the hardest part. Everything we've flagged is fixable in an evening.";

  const flags: string[] = [];
  if (c.minutes > 7) flags.push("too-long");
  if (c.minutes < 2) flags.push("too-short");
  const by = (id: CheckId) => checks.find((k) => k.id === id)!;
  if ((by("opening").score ?? 100) < 80) flags.push("weak-opening");
  const nm = by("names");
  if (nm.score !== null && nm.score < 60) flags.push("missing-name");
  if ((by("specifics").score ?? 100) < 60) flags.push("generic");
  for (const r of RISKS) if (new RegExp(r.re.source, "i").test(text)) flags.push(r.id);
  if ((by("thanks").score ?? 100) < 60) flags.push("no-thanks");
  if ((by("balance").score ?? 100) < 60) flags.push("me-heavy");
  if ((by("toast").score ?? 100) < 60) flags.push("no-toast");
  if ((by("sayability").score ?? 100) < 70) flags.push("hard-to-say");
  const q = by("quotes");
  if (q.score !== null && q.score < 80) flags.push("quote-needs-work");

  return { score, verdict: verdictFor(score), words: wc, minutes: c.minutes, checks, groups, headline, working, flags };
}
