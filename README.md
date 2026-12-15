# Wedding Speech Pro

www.weddingspeechpro.io: the marketing site and the speech product, replacing Plasmic and Bubble (December 2026).

- **Astro 7, `output: "static"`**: every page is prerendered into `dist/`.
- **A small Worker (`worker/`) answers `/api/*` only**: speech generation (Claude Opus 5.5, the only AI call), Stripe Checkout ($29),
  and revisions. No other page calls the Worker. D1 database `weddingspeechpro` (`migrations/`) holds orders.
- **Cloudflare Workers static assets** serve `dist/` (`wrangler.jsonc`). `public/_redirects` holds the redirects,
  `src/pages/404.astro` becomes `dist/404.html` and is served with status 404 for unknown paths.
- Content is copied verbatim from the live site (snapshot in `archive/2026-12-14/`). Guide article bodies are in
  `src/content/articles/*.html`; the guide list is `src/data/guides.ts`.
- Images are local in `public/images/` (WebP where the source offered it).

## Run locally

Needs Node >= 22.23.4 (Astro 7 refuses older). On this server: `export PATH=/opt/node-v22.24.0-linux-x64/bin:$PATH`.

```
npm install
npm run dev        # Astro dev server, http://localhost:4321
npm run build      # writes dist/
npm run preview    # Worker + dist/ through wrangler (same as production), http://127.0.0.1:8788
npx wrangler d1 migrations apply weddingspeechpro --local   # once, before the first preview
```

Rebuild before `npm run preview` picks up changes (stop it first; it can cache a half-written dist/).

## Deploy (sitekit)

```
sitekit plan   /root/weddingspeechpro weddingspeechpro.io --www          # dry run, changes nothing
sitekit launch /root/weddingspeechpro weddingspeechpro.io --www --yes    # builds, wrangler deploy, attaches domains
```

Notes for launch day:
- `www` is currently a CNAME to `cname.plasmicdev.com`, so sitekit will stop at the domain step until that record
  is removed (`--replace-dns`, or delete it in the Cloudflare dashboard).
- Live, the apex `weddingspeechpro.io` 308-redirects to `www`. Static assets cannot redirect by hostname, so add a
  Cloudflare Redirect Rule (apex to `https://www.weddingspeechpro.io/$1`, 301/308) after launch. Every page also
  carries `<link rel="canonical">` to the www URL.

## Pages and URLs (restructured 2026-12-15)

| URL | Source |
| --- | --- |
| `/` | `src/pages/index.astro` |
| `/guides`, `/guides/<slug>` (6) | `src/pages/guides*`, bodies in `src/content/articles/` |
| `/quotes`, `/quotes/<slug>` (10: star-wars, harry-potter, disney, taylor-swift, shakespeare, best-friend, little-sister, thank-you, wedding-invitations, wedding-countdown) | `src/pages/quotes/` |
| `/vows`, `/vows/<slug>` (6: celtic, irish, catholic, biblical, spanish, i-do-vs-repeat-after-me) | `src/pages/vows/` |
| `/traditions`, `/traditions/<slug>` (4: celtic, celtic-knot-symbols, celtic-blessings, handfasting) | `src/pages/traditions/` |
| `/examples`, `/examples/<slug>` (3: best-man-speech, maid-of-honor-speech, father-of-the-bride-speech) | `src/pages/examples/` |
| `/speech-wizard`, `/new-wizard`, `/speech?id=` | speech product (below) |
| `/privacy`, `/terms`, `/confirmation` | legal, old thank-you page (noindex) |
| `/l/best-man`, `/l/maid-of-honor` | paid-ad landing pages: `src/pages/l/*.astro` + `src/components/LandingPage.astro` (not in sitemap) |

Quotes, vows, traditions and examples were Plasmic CMS entries. The export is in `archive/2026-12-15-cms/`;
`python3 scripts/cms-to-content.py` turns it into `src/data/content.json` (cleaned HTML, new slugs, links rewritten,
scraped images dropped) and prints the old-to-new redirects. Pages are prerendered from that file: no database or
AI call when a visitor loads them. Every old Plasmic URL 308s to its new home (`public/_redirects`).

## The speech product (rebuilt 2026-12-15)

1. `/new-wizard`: seven short steps (you, who it's for, three words each, how you know them, stories with
   prompts, tone and length, email). Answers autosave in the browser.
2. `POST /api/speech-request` writes draft 1 with Claude and stores it. The browser only ever gets its
   opening (about a third); the rest stays on the server until payment.
3. Stripe Checkout, $29 (`PRICE_CENTS`). Success returns to `/speech?id=…&session_id=…`; the Worker checks the
   session with Stripe (paid, and `client_reference_id` matches) before unlocking.
4. `/speech?id=…` (private link): draft 1 at once, drafts 2 and 3 ("A lighter take", "Short and sweet") written
   after payment, up to 15 rewrites ("funnier", "shorter", or free text) with version history, copy button,
   delivery tips.

Guards: rate limits (3 speech requests and 10 quote searches a minute per IP), Turnstile when keys are set,
a daily cap on new drafts (`DAILY_CAP`, 300), and revision count claimed before each call.

Secrets (set once, never commit): `npx wrangler secret put ANTHROPIC_API_KEY`, `… STRIPE_SECRET_KEY`.
sitekit sets the Turnstile pair. Tests can point `ANTHROPIC_BASE_URL` and `STRIPE_API_BASE` at mocks.

Not built yet: emailing the private link (Stripe's receipt is the only email today).

## Trackers removed 2026-12-14

Only Plausible is kept (`<script defer data-domain="weddingspeechpro.io" src="https://plausible.io/js/script.js">`,
in `src/layouts/Base.astro`). Removed, with the ids they used, so they can be re-added:

| Tracker | Id / config | Where it came from |
| --- | --- | --- |
| Google Tag Manager | `GTM-WJL7KBJT` (head script + `ns.html` noscript iframe) | Plasmic page head |
| PostHog | project key `phc_mtGpYb6LHX7UBMi7JLH06ka8ttKaBJ8vXtwSZA6Z490`, EU host (`eu-assets.i.posthog.com`, v1.459.1; session recorder, surveys, web vitals, dead-click autocapture) | Plasmic page head |
| Hotjar | `hjid: 3696670`, `hjsv: 6` | `pages/_app.js` |
| Heap | app id `902320288` | `pages/_app.js` |
| Crisp chat | `CRISP_WEBSITE_ID = "ad2ff61b-ed8d-49c9-bb5e-035c5a76f901"` | `pages/_app.js` |

## Needs a decision (kept as live for now)

- `/guides` has the page title "WSP | Confirmation Page" on the live site. Kept verbatim.
- `/speech-wizard` and `/new-wizard` have no `<title>` or description on the live site. Kept that way.
- `/terms` shows the Privacy Policy text under the title "WSP | Terms and Conditions". Kept; no terms text exists.
- Prices disagree across pages: home "For $39", guide panel "~~$39~~ $19.", wizard unlock panel "$29.99".
- Guide articles contain placeholder links copied verbatim: `href="#"` and links to private `notion.so` / `notion://` pages.
- Redirects to empty pages: `/maid-of-honor-speech/examples-for-sister` to `/guides/maid-of-honor-speech-examples-for-sister`
  and `/wedding-speech` to `/guide/wedding-speech` (both 404 here and soft-404 live).
- Not rebuilt: the old `/maid-of-honor-speech/*` example pages and `/wedding-speech/<slug>` (live, they render a
  heading and an empty body or "No matching published entries found."). They now 404.
- The hidden Tally embed on `/speech-wizard` (form `nP9b2V`, "Test  Form") never loaded on the live site and is omitted.
