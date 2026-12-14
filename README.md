# Wedding Speech Pro: marketing site

Static Astro rebuild of www.weddingspeechpro.io, replacing the Plasmic-hosted site (December 2026).
The paid product lives elsewhere (app.weddingspeechpro.io, Tally forms); this repo is only the marketing site.

- **Astro 7, `output: "static"`**, no adapter, no server code. Every page is prerendered into `dist/`.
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
npm run preview    # serves dist/ through wrangler (same as production), http://127.0.0.1:8788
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

## Pages

| URL | Source |
| --- | --- |
| `/` | `src/pages/index.astro` |
| `/guides` | `src/pages/guides.astro` |
| `/guides/<slug>` (6 articles) | `src/pages/guides/[article].astro` + `src/content/articles/<slug>.html` |
| `/speech-wizard` | `src/pages/speech-wizard.astro` (CTA to `/new-wizard`) |
| `/new-wizard` | `src/pages/new-wizard.astro` (11-step questionnaire) |
| `/tools/quote-finder` | `src/pages/tools/quote-finder.astro` |
| `/privacy`, `/terms` | `src/pages/privacy.astro`, `src/pages/terms.astro` |
| `/confirmation` | `src/pages/confirmation.astro` (post-checkout thank-you, noindex) |

Redirects (`public/_redirects`, 308 as live): `/wedding-speech/best-man` to `/guides/best-man-speech`,
`/wedding-speech/maid-of-honor` to `/guides/maid-of-honor-speech`, plus two that point at targets that are empty on
the live site as well (see below).

## Backends not wired yet

Both interactive tools used Bubble workflows on app.weddingspeechpro.io with a bearer token embedded in the page.
Those endpoints return 401 and nothing here calls Bubble. Each tool now calls a same-origin endpoint that does not
exist yet, and shows an honest "being upgraded" message when it fails:

- Quote Finder: `fetchQuotes(topic, type)` in `src/lib/quotes.ts` calls `GET /api/quotes?topic=&type=`, expecting
  `{ quotes: [{ text, author, how_to_use }] }` (5 items). Results render as text, never HTML. The email box under
  the results calls `saveQuoteEmail()`, a no-op until an endpoint exists (no fake success message).
- Speech wizard: `submitSpeechRequest(data)` in `src/lib/speech.ts` POSTs JSON to `/api/speech-request`, expecting
  `{ truncatedSpeech, checkoutURL }`.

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
