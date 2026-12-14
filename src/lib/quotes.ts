/**
 * Quote Finder search.
 *
 * History: the Plasmic site called a Bubble workflow
 * (GET app.weddingspeechpro.io/api/1.1/wf/quotable?prompt=...) with a bearer token baked into
 * the page. That endpoint has returned 401 since the Bubble API left the plan, so live users
 * saw "Error fetching data". Nothing is sent to Bubble from here, and no key belongs in this file.
 *
 * TODO(backend): implement GET /api/quotes?topic=&type= (e.g. a Worker route) returning
 *   { quotes: [{ text, author, how_to_use }, ...] }   // 5 items
 * Until it exists this request 404s and the page shows the "being upgraded" message.
 */
export interface Quote {
  text: string;
  author: string;
  how_to_use: string;
}

export const SPEECH_TYPES = [
  "Best Man Speech",
  "Maid of Honor Speech",
  "Parent of the Bride Speech",
  "Parent of the Groom Speech",
  "Groom's Speech",
] as const;

export async function fetchQuotes(topic: string, type: string, signal?: AbortSignal): Promise<Quote[]> {
  const url = `/api/quotes?topic=${encodeURIComponent(topic)}&type=${encodeURIComponent(type)}`;
  const res = await fetch(url, { headers: { Accept: "application/json" }, signal });
  if (!res.ok) throw new Error(`quotes: HTTP ${res.status}`);
  const data: unknown = await res.json();
  const list = (data as { quotes?: unknown })?.quotes;
  if (!Array.isArray(list) || list.length === 0) throw new Error("quotes: empty response");
  return list
    .map((q) => ({
      text: String((q as Quote)?.text ?? "").trim(),
      author: String((q as Quote)?.author ?? "").trim(),
      how_to_use: String((q as Quote)?.how_to_use ?? "").trim(),
    }))
    .filter((q) => q.text);
}

/**
 * Email capture under the quote results / failure message.
 * TODO(backend): no endpoint exists yet. The Plasmic version POSTed to a Plasmic data source
 * (an HTTP integration in the Plasmic project). Until a real endpoint is wired this does nothing
 * and reports that nothing was saved, so the page never claims success.
 */
export async function saveQuoteEmail(_email: string, _request: string): Promise<{ saved: boolean }> {
  return { saved: false };
}
