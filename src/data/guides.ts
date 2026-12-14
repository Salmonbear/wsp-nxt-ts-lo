// Guide list, in the order the live /guides page shows them (2026-12-14 snapshot).
// Article bodies are the CMS rich text copied verbatim into src/content/articles/<slug>.html.
export interface Guide {
  slug: string;
  title: string;
  summary: string;
}

export const guides: Guide[] = [
  {
    slug: "maid-of-honor-speech-for-mom",
    title: "Maid of Honor Speech for Mom: Heartfelt Words for a Special Bond",
    summary: "Discover how to balance emotions, share meaningful stories and create a heartfelt tribute that honors your special mother daughter bond.",
  },
  {
    slug: "maid-of-honor-speech-as-a-best-friend",
    title: "How to Write a Maid of Honor Speech as a Best Friend",
    summary: "Capture your unique bond and deliver a heartfelt speech that will leave the bride—and the entire audience—teary-eyed and smiling.",
  },
  {
    slug: "maid-of-honor-speech-as-a-sister",
    title: "The Ultimate Guide to Writing a Maid of Honor Speech as a Sister",
    summary: "Uncover the secrets to blending love, humor, and unforgettable stories in a speech only a sister could give.",
  },
  {
    slug: "best-man-speech-opening-lines",
    title: "Crafting the Perfect Opening for Your Best Man Speech: Examples, Tips, and Pitfalls to Avoid",
    summary: "Start your speech with a bang! Learn the art of the perfect opening that sets the tone for an unforgettable best man speech.",
  },
  {
    slug: "maid-of-honor-speech",
    title: "How to Write a Great Maid of Honor Speech: A Step-by-Step Tutorial",
    summary: "Follow our easy-to-use guide to craft a speech that balances sincerity and fun, making the bride’s big day even more special.",
  },
  {
    slug: "best-man-speech",
    title: "The Ultimate Guide to Crafting Your Best Man Speech",
    summary: "From laughs to life lessons, discover how to write a best man speech that hits all the right notes and leaves a lasting impression.",
  },
];

export const GUIDES_META = {
  title: "WSP | Wedding Guides & Advice",
  description:
    "Comprehensive step by step guides on how to nail your wedding speech. From nailing your openers, and things to avoid, through to speech essentials - we've got you covered.",
};
