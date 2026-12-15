"""Writes migrations/0002_quotes.sql from the list below. Edit here, then re-run:
    python3 scripts/quotes-seed.py
Only well-known, correctly attributed quotes. If the author is in doubt, leave the quote out."""
import pathlib

TOPICS = {
  "love": ("Love", [
    ("Whatever our souls are made of, his and mine are the same.", "Emily Brontë, Wuthering Heights", "Use it when you talk about the couple together, just before you turn to them directly."),
    ("Love does not consist in gazing at each other, but in looking outward together in the same direction.", "Antoine de Saint-Exupéry", "A good bridge from their love story to the life they're building: say it, then name something they're planning together."),
    ("I have found the one whom my soul loves.", "Song of Solomon 3:4", "Short and sincere. Works as the line just before the toast, or for a reading-style moment."),
    ("Love is patient, love is kind.", "1 Corinthians 13:4", "Everyone knows it, so don't read the whole passage. Quote the line, then give one real example of them being patient or kind with each other."),
    ("When you realize you want to spend the rest of your life with somebody, you want the rest of your life to start as soon as possible.", "Harry, When Harry Met Sally", "Perfect if they got engaged quickly or moved fast. Say it after the story of how they met."),
  ]),
  "marriage": ("Marriage", [
    ("A successful marriage requires falling in love many times, always with the same person.", "Mignon McLaughlin", "A warm closer. Say it, pause, then raise your glass."),
    ("A happy marriage is a long conversation which always seems too short.", "André Maurois", "Great if they're the couple who never stop talking. Follow it with a quick example."),
    ("Grow old along with me! The best is yet to be.", "Robert Browning", "Works well from a parent, or for a couple who've been together a long time already."),
    ("Keep your eyes wide open before marriage, half shut afterwards.", "Benjamin Franklin", "Gentle humour for the middle of the speech. Land it with a smile, then move on."),
    ("May you grow old on one pillow.", "Armenian proverb", "A simple blessing to finish on, right before 'please raise your glasses'."),
  ]),
  "friendship": ("Friendship", [
    ("Friendship is born at that moment when one person says to another: 'What! You too? I thought I was the only one.'", "C.S. Lewis, The Four Loves", "Ideal for a best man or maid of honor: use it to introduce the story of how you became friends."),
    ("A friend is someone who knows all about you and still loves you.", "Elbert Hubbard", "Set up a story about them at their worst, then use this line to turn it into a compliment."),
    ("A friend may well be reckoned the masterpiece of nature.", "Ralph Waldo Emerson", "A grand line, so use it once, near the sincere part, and say it slowly."),
    ("Friends are the family you choose.", "Unknown", "Good for welcoming the partner: they're the family your friend chose."),
  ]),
  "family": ("Family", [
    ("There are two lasting bequests we can hope to give our children. One is roots, the other is wings.", "Hodding Carter", "Made for a parent's speech. Say it as you look at your child, then talk about letting them fly."),
    ("The best thing a father can do for his children is to love their mother.", "Theodore Hesburgh", "A father of the bride or groom can use it to pass advice on to the new couple."),
    ("Family is not an important thing. It's everything.", "Michael J. Fox", "Use it to welcome the partner into your family, then say their name."),
    ("Ohana means family. Family means nobody gets left behind, or forgotten.", "Lilo & Stitch", "Fun and warm, especially for a younger crowd or a family with kids in the room."),
  ]),
  "siblings": ("Brothers and sisters", [
    ("A brother is a friend given by nature.", "Jean-Baptiste Legouvé", "Open the brother section with it, then tell the story that proves it."),
    ("Sisters are different flowers from the same garden.", "Unknown", "A gentle line for a sister: follow it with how you're different, and what you share."),
    ("Side by side or miles apart, sisters will always be connected by the heart.", "Unknown", "Lovely if you live far apart now. Say it near the end, before the toast."),
  ]),
  "funny": ("Funny", [
    ("I love being married. It's so great to find that one special person you want to annoy for the rest of your life.", "Rita Rudner", "A reliable laugh. Use it early, to relax the room and yourself."),
    ("Never go to bed mad. Stay up and fight.", "Phyllis Diller", "Works as mock advice to the couple. Deliver it deadpan."),
    ("Keep your eyes wide open before marriage, half shut afterwards.", "Benjamin Franklin", "Old advice that still gets a laugh. Say who said it, then pause."),
    ("To infinity and beyond!", "Buzz Lightyear, Toy Story", "A playful toast line if the couple love Pixar, or if there are kids at the wedding."),
  ]),
  "films-and-songs": ("Films and songs", [
    ("You had me at hello.", "Dorothy, Jerry Maguire", "Use it if one of them fell for the other on the spot."),
    ("I would rather share one lifetime with you than face all the ages of this world alone.", "Arwen, The Lord of the Rings: The Fellowship of the Ring", "For a couple of fans. Sincere, so put it near the end."),
    ("And in the end, the love you take is equal to the love you make.", "The Beatles, The End", "A great final line before the toast, especially for music lovers."),
    ("Here's looking at you, kid.", "Rick, Casablanca", "A classic toast line. Raise your glass as you say it."),
    ("When you realize you want to spend the rest of your life with somebody, you want the rest of your life to start as soon as possible.", "Harry, When Harry Met Sally", "Use it right after the engagement story."),
  ]),
  "toasts": ("Toasts and blessings", [
    ("May the road rise up to meet you. May the wind be always at your back.", "Irish blessing", "Say it with your glass raised, then finish with the couple's names."),
    ("May you grow old on one pillow.", "Armenian proverb", "Short enough to remember. Make it your last line before 'to the happy couple'."),
    ("To love and be loved is to feel the sun from both sides.", "David Viscott", "A warm last line. Follow it straight away with the toast."),
    ("Grow old along with me! The best is yet to be.", "Robert Browning", "End on this, then ask everyone to stand and raise a glass."),
  ]),
}

def q(s): return "'" + s.replace("'", "''") + "'"

lines = [
  "-- Quote Finder content. Generated by scripts/quotes-seed.py; edit that file, not this one.",
  "-- Served straight from D1 by /api/quotes. No AI call at request time.",
  "CREATE TABLE quote_topics (slug TEXT PRIMARY KEY, label TEXT NOT NULL, sort INTEGER NOT NULL);",
  "CREATE TABLE quotes (id INTEGER PRIMARY KEY, topic TEXT NOT NULL REFERENCES quote_topics(slug), text TEXT NOT NULL, author TEXT NOT NULL, how_to_use TEXT NOT NULL, sort INTEGER NOT NULL);",
  "CREATE INDEX quotes_topic ON quotes (topic, sort);",
]
for i, (slug, (label, items)) in enumerate(TOPICS.items()):
  lines.append(f"INSERT INTO quote_topics (slug, label, sort) VALUES ({q(slug)}, {q(label)}, {i});")
  for j, (text, author, use) in enumerate(items):
    lines.append(f"INSERT INTO quotes (topic, text, author, how_to_use, sort) VALUES ({q(slug)}, {q(text)}, {q(author)}, {q(use)}, {j});")
root = pathlib.Path(__file__).resolve().parent.parent
(root / "migrations/0002_quotes.sql").write_text("\n".join(lines) + "\n")
ts = "// Generated by scripts/quotes-seed.py. Topic list for the Quote Finder form.\nexport const QUOTE_TOPICS = " + repr([[s, l] for s, (l, _) in TOPICS.items()]).replace("'", '"') + " as const;\n"
(root / "src/data/quote-topics.ts").write_text(ts)
print(sum(len(v[1]) for v in TOPICS.values()), "quotes,", len(TOPICS), "topics")
