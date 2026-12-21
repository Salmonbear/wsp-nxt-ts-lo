// npm test: node's built-in runner with type stripping (Node >= 22.18). No network, no AI.
import { test } from "node:test";
import assert from "node:assert/strict";
import { assessSpeech, parseNames, type Report } from "../src/lib/speech-check.ts";

const GOOD = `I met Tom in September 1998, on the first day of school in Leeds, when he walked straight up to me and said, "You're sitting in my seat." I wasn't. I moved anyway. Twenty-six years later he's still doing it.

Some of you know Tom as the man who once ate eleven Yorkshire puddings at his nan's 80th. I know him as the boy who taught me to ride a bike on Hyde Park Road, running behind me for an hour, shouting "pedal, you muppet" until I finally did. That's Tom: endlessly patient, very loud, and never once lets go too early.

Tom is the friend who drives four hours at two in the morning when your car breaks down outside Carlisle. He did that for me in 2011, and all he asked for was a bacon sandwich and the aux cable.

Then in March 2019 he came back from a pottery class in Hebden Bridge with a wonky mug and a look on his face I'd never seen. The mug was terrible. The teacher was Priya.

Priya, you are the only person who has ever got Tom to a dentist on time. You laugh at his jokes, even the bad ones, and you have made him braver, kinder and much better dressed. Within a month he was saying "we" about everything, and he meant it. When Tom's dad was ill in 2021, it was Priya who sat in the hospital car park in Harrogate every evening with a flask of tea, so Tom never had to walk out to an empty car. I don't think he's ever told her what that meant. So I will: it meant everything.

Last summer the three of us got lost hiking above Grasmere. Tom insisted he knew the way. Priya quietly turned the map the right way up, and he never even noticed. That's the two of them exactly: he leads with his heart, she makes sure he gets home.

Shakespeare wrote that "the course of true love never did run smooth". Tom and Priya, yours took a detour through a pottery class, and that's exactly why it works.

So please, everyone, raise your glasses. To Tom and Priya!`;

const RAMBLING_PARA = `I just want to say that I have known him for such a long time and I really think that he is an amazing person and I have always thought that he is one of the most amazing and incredible people that I have ever known in my whole life and I think that everyone here would agree with me when I say that he is truly a special and wonderful and beautiful person who deserves all the happiness in the world because he is my best friend and my partner in crime.`;
const RAMBLING = `For those who don't know me, I'm Dave, and I'm really nervous, so bear with me.\n\n` + Array(12).fill(RAMBLING_PARA).join("\n\n") + `\n\nThey are the perfect couple and they are soulmates and they were made for each other. Thanks.`;

const CRUDE = `Good evening everyone. Jake and Mia met at a party in Bristol in 2016. Before Mia, Jake's ex-girlfriend used to call him the fastest man in Bristol, and not because of his running. We all got absolutely hammered that night, and Jake threw up in a taxi. Then there was the strip club in Prague on the stag do, but what happens in Prague stays in Prague, you know who you are. Honestly, it was a shit show. Anyway, Mia is great and they are happy. Cheers.`;

const SHORT = `Hi everyone. I'm Sarah, the maid of honor. Emma is my best friend and she is amazing. I love her so much and I am so happy for her. Congratulations Emma, I love you.`;

function ok(r: ReturnType<typeof assessSpeech>): Report {
  assert.ok(!("error" in r), "expected a report, got an error");
  return r as Report;
}

test("a strong best man speech scores high with few flags", () => {
  const r = ok(assessSpeech({ role: "best-man", names: "Tom and Priya", text: GOOD }));
  assert.ok(r.score >= 85, `score ${r.score}`);
  assert.deepEqual(r.flags.filter((f) => !["quote-needs-work"].includes(f)), []);
  assert.equal(r.checks.find((c) => c.id === "toast")!.score, 100);
  assert.equal(r.checks.find((c) => c.id === "names")!.score, 100);
  assert.equal(r.checks.find((c) => c.id === "quotes")!.score, 100, "Shakespeare quote is introduced and tied back");
  assert.ok(r.groups.length <= 5 && r.groups.length >= 4);
  assert.ok(r.working.length > 20);
});

test("a rambling, generic speech is flagged long, generic, weak opening and no toast", () => {
  const r = ok(assessSpeech({ role: "best-man", names: "Dave's mate Mark and Lucy", text: RAMBLING }));
  for (const f of ["too-long", "generic", "weak-opening", "no-toast", "hard-to-say"]) assert.ok(r.flags.includes(f), `missing flag ${f}: ${r.flags}`);
  assert.ok(r.score < 55, `score ${r.score}`);
  assert.ok(r.minutes > 7);
});

test("crude content jumps the queue for the headline fix and caps the score", () => {
  const r = ok(assessSpeech({ role: "best-man", names: "Jake & Mia", text: CRUDE }));
  for (const f of ["ex", "crude", "swearing", "drinking", "in-joke"]) assert.ok(r.flags.includes(f), `missing flag ${f}: ${r.flags}`);
  assert.equal(r.headline.checkId, "risky");
  assert.match(r.headline.text, /ex-girlfriend/, "headline quotes their own words");
  assert.ok(r.score <= 65, `score ${r.score}`);
});

test("a too-short maid of honor speech is flagged short and generic, and capped", () => {
  const r = ok(assessSpeech({ role: "maid-of-honor", names: "Emma and Jack", text: SHORT }));
  for (const f of ["too-short", "missing-name", "no-toast", "generic"]) assert.ok(r.flags.includes(f), `missing flag ${f}: ${r.flags}`);
  assert.ok(r.score <= 50, `score ${r.score}`);
  assert.match(r.checks.find((c) => c.id === "names")!.fix!, /Jack/);
});

test("the groom is expected to thank people; the best man is not", () => {
  const groom = ok(assessSpeech({ role: "groom", names: "Tom and Priya", text: GOOD }));
  assert.ok(groom.flags.includes("no-thanks"));
  const bm = ok(assessSpeech({ role: "best-man", names: "Tom and Priya", text: GOOD }));
  assert.equal(bm.checks.find((c) => c.id === "thanks")!.score, null);
});

test("an untied quote is flagged and links to the quotes page", () => {
  const text = `Good evening everyone. I've known Ben since 2005, when we shared a flat in Glasgow above a chip shop. As Yoda once said, "Do or do not, there is no try." Anyway, the food tonight was great. Ben once cooked us a full roast in a kettle, and it was edible. Please raise your glasses. To Ben and Ana!`;
  const r = ok(assessSpeech({ role: "best-man", names: "Ben and Ana", text, theme: "star-wars" }));
  const q = r.checks.find((c) => c.id === "quotes")!;
  assert.ok(q.score! < 80, `quote score ${q.score}`);
  assert.equal(q.link!.href, "/quotes/star-wars");
  assert.ok(r.flags.includes("quote-needs-work"));
});

test("too little text returns a friendly error", () => {
  const r = assessSpeech({ role: "best-man", text: "Hello everyone, thanks for coming." });
  assert.ok("error" in r);
});

test("parseNames handles and, &, commas and full names", () => {
  assert.deepEqual(parseNames("sam and Alex"), ["Sam", "Alex"]);
  assert.deepEqual(parseNames("Sam Smith & Alex Jones"), ["Sam", "Alex"]);
  assert.deepEqual(parseNames("Sam, Alex"), ["Sam", "Alex"]);
  assert.deepEqual(parseNames(""), []);
});

test("no em dashes in any advice we generate", () => {
  for (const [role, text] of [["best-man", GOOD], ["best-man", RAMBLING], ["best-man", CRUDE], ["maid-of-honor", SHORT]] as const) {
    const r = ok(assessSpeech({ role, names: "Tom and Priya", text }));
    const all = JSON.stringify(r);
    assert.ok(!all.includes("\u2014"), "em dash found");
  }
});
