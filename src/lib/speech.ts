/**
 * Speech Wizard (/new-wizard) submission.
 *
 * History: the Plasmic page sent the answers to a Bubble workflow
 * (GET app.weddingspeechpro.io/api/1.1/wf/firstspeechcreator?formSubmission=...&userEmail=...)
 * with a bearer token baked into the page. That endpoint is dead (401). Nothing is sent to Bubble
 * from here, and no key belongs in this file.
 *
 * TODO(backend): implement POST /api/speech-request accepting SpeechRequest as JSON and returning
 *   { truncatedSpeech: string, checkoutURL: string }
 * (the Bubble response used `truncatedSpeeched` and `checkoutURL`; both spellings are accepted below).
 * Until it exists the request 404s and the page shows the "being upgraded" message.
 */
export interface SpeechRequest {
  firstName: string;
  userEmail: string;
  weddingSpeechType: string;
  recipientType: string;
  recipientName: string;
  recipientDescription: string;
  partnerName: string;
  describePartner3words: string;
  firstMetfPartner: string;
  storiesAboutRecipient: string;
}

export interface SpeechResult {
  truncatedSpeech: string;
  checkoutURL: string | null;
}

export async function submitSpeechRequest(data: SpeechRequest, signal?: AbortSignal): Promise<SpeechResult> {
  const res = await fetch("/api/speech-request", {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify(data),
    signal,
  });
  if (!res.ok) throw new Error(`speech-request: HTTP ${res.status}`);
  const body = (await res.json()) as Record<string, unknown>;
  const speech = String(body.truncatedSpeech ?? body.truncatedSpeeched ?? "");
  const raw = typeof body.checkoutURL === "string" ? body.checkoutURL : "";
  let checkoutURL: string | null = null;
  try {
    if (raw && new URL(raw).protocol === "https:") checkoutURL = raw;
  } catch {
    checkoutURL = null;
  }
  if (!speech) throw new Error("speech-request: empty response");
  return { truncatedSpeech: speech, checkoutURL };
}
