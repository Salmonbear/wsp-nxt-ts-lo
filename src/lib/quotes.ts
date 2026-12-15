/**
 * Quote Finder search: GET /api/quotes?topic=<slug> returns ready-made quotes from D1
 * (seeded by scripts/quotes-seed.py). No AI call. The old Bubble endpoint is gone.
 */
export interface Quote {
  text: string;
  author: string;
  how_to_use: string;
}


export async function fetchQuotes(topic: string, signal?: AbortSignal): Promise<Quote[]> {
  const url = `/api/quotes?topic=${encodeURIComponent(topic)}`;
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
