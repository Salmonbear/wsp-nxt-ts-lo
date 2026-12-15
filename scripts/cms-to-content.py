"""Turns the Plasmic CMS export (archive/2026-12-15-cms/*.json) into src/data/content.json,
the data the quote, vow, tradition and example pages are built from. Also prints the 308
redirects from the old Plasmic URLs. Re-run after editing the mapping below:
    python3 scripts/cms-to-content.py
"""
import html, json, pathlib, re

ROOT = pathlib.Path(__file__).resolve().parent.parent
SRC = ROOT / "archive/2026-12-15-cms"
load = lambda t: {r["data"]["slug"]: r["data"] for r in json.load(open(SRC / f"{t}.json"))}

QUOTES = {  # old slug -> new slug, under /quotes/
    "star-wars-wedding-quotes": "star-wars", "harry-potter-wedding-quotes": "harry-potter",
    "disney-wedding-quotes": "disney", "taylor-swift-love-quotes-for-weddings": "taylor-swift",
    "shakespeare-wedding-quotes": "shakespeare", "best-friend-wedding-speech-quotes": "best-friend",
    "little-sister-wedding-speech-quotes": "little-sister", "thank-you-wedding-quotes": "thank-you",
    "love-quotes-for-wedding-invitations": "wedding-invitations", "wedding-countdown-quotes": "wedding-countdown",
}
VOWS = {"celtic-wedding-vows": "celtic", "irish-wedding-vows": "irish", "catholic-wedding-vows": "catholic",
        "biblical-wedding-vows": "biblical", "wedding-vows-in-spanish": "spanish", "I-do-wedding-vows": "i-do-vs-repeat-after-me"}
TRADITIONS = {"celtic-wedding-traditions": "celtic", "celtic-knot-wedding-symbols": "celtic-knot-symbols",
              "celtic-wedding-blessings": "celtic-blessings", "celtic-handfasting-ceremony": "handfasting"}
EXAMPLES = {"best-man": "best-man-speech", "maid-of-honor": "maid-of-honor-speech", "father-of-the-bride": "father-of-the-bride-speech"}

LINKS = [  # old in-content links -> new
    (r"https?://(?:www\.)?weddingspeechpro\.io/examples/celtic-wedding-vows", "/vows/celtic"),
    (r"https?://(?:www\.)?weddingspeechpro\.io/examples/celtic-handfasting(?:-ceremony)?", "/traditions/handfasting"),
    (r"https?://(?:www\.)?weddingspeechpro\.io/examples/celtic-wedding-blessings", "/traditions/celtic-blessings"),
    (r"https?://(?:www\.)?weddingspeechpro\.io/wedding-vows", "/vows"),
    (r"https?://(?:www\.)?weddingspeechpro\.io/speech-wizard[^\"]*", "/speech-wizard"),
    (r"^https?://(?:www\.)?weddingspeechpro\.io(?=/)", ""),
    (r"^#$", "/guides"), (r"^(?:\.\./)+guides$", "/guides"),
]

def clean_html(h: str) -> str:
    h = re.sub(r"<img[^>]*>", "", h)  # images were hotlinked or scraped from other sites; dropped
    def tag(m):
        name, attrs = m.group(1), m.group(2) or ""
        keep = ""
        if name == "a":
            href = re.search(r'href="([^"]*)"', attrs)
            if href:
                url = html.unescape(href.group(1))
                for pat, new in LINKS:
                    url = re.sub(pat, new, url)
                ext = url.startswith("http")
                keep = f' href="{html.escape(url, quote=True)}"' + (' rel="noopener" target="_blank"' if ext else "")
        return f"<{name}{keep}>"
    h = re.sub(r"<([a-z0-9]+)(\s[^>]*)?>", tag, h)
    h = re.sub(r"<(div|span)>|</(div|span)>", "", h)
    h = re.sub(r"<p>\s*(<br>)?\s*</p>", "", h)
    return h.strip()

def text(s: str) -> str:
    return re.sub(r"<[^>]+>", "", html.unescape(s or "")).strip()

out = {"quotes": [], "vows": [], "traditions": [], "examples": []}
redirects = []

q = load("quotes")
for old, new in QUOTES.items():
    d = q[old]
    j = json.loads(d["jsonResults"])
    cards = [{
        "title": c.get("title", ""), "subtitle": c.get("subtitle", ""),
        "text": c["quote"]["text"].strip(),
        "source": (c["quote"].get("source") or c["quote"].get("author") or "").replace("*", "").strip(),
        "advice": c["usage"].get("mainAdvice", "").strip(), "example": c["usage"].get("example", "").strip(),
    } for c in j["cards"]]
    topic = re.sub(r"^The Best ", "", d["heroTitle"].strip())  # "Star Wars Wedding Quotes"
    intro = j.get("searchInfo", {}).get("preamble") or ""
    if old == "thank-you-wedding-quotes":
        intro = ""  # the CMS intro for this page is about grief, pasted from another page
    out["quotes"].append({
        "slug": new, "old": old, "h1": d["heroTitle"].strip(), "topic": topic, "intro": intro, "cards": cards,
        "title": f"{len(cards)} {topic} (and How to Use Them) | Wedding Speech Pro",
        "description": f"The best {topic.lower()}, each with advice on where it fits in your speech or vows and an example line you can adapt.",
    })
    redirects.append((f"/tools/quote-finder/{old}", f"/quotes/{new}"))

for table, mapping, key in [("vows", VOWS, "vows"), ("traditions", TRADITIONS, "traditions")]:
    e = load("examples")
    for old, new in mapping.items():
        d = e[old]
        out[key].append({"slug": new, "old": old, "h1": d["pageTitle"].strip(), "title": text(d.get("metaTitle")) or d["pageTitle"].strip(),
                         "description": text(d.get("metaDescription")), "html": clean_html(d["pageContent"])})
        redirects.append((f"/examples/{old}", f"/{key}/{new}"))
        redirects.append((f"/l/examples/{old}", f"/{key}/{new}"))

qc = load("quickContent")
for old, new in EXAMPLES.items():
    d = qc[old]
    out["examples"].append({"slug": new, "old": old, "h1": d["contentTitle"].strip(), "title": d["contentTitle"].strip() + " | Wedding Speech Pro",
                            "description": f"{d['contentTitle'].split(':')[0].strip()}: real examples, structures and lines to borrow, funny and heartfelt.",
                            "html": clean_html(d["coreContent"])})
    redirects.append((f"/l/examples/{old}", f"/examples/{new}"))

(ROOT / "src/data/content.json").write_text(json.dumps(out, ensure_ascii=False, indent=1))
print({k: len(v) for k, v in out.items()})
print("\n".join(f"{a} {b} 308" for a, b in redirects))
