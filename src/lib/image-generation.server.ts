const GATEWAY_URL = "https://ai.gateway.lovable.dev/v1/images/generations";
const MODEL = "google/gemini-3.1-flash-image";

export type ImageResult =
  | { ok: true; b64: string }
  | { ok: false; status: number; message: string };

function friendlyMessage(status: number) {
  if (status === 402) return "Image generation is temporarily unavailable (AI credits exhausted).";
  if (status === 429) return "Image generation is busy right now. Please try again in a moment.";
  return "Image generation isn’t available right now. Please try again.";
}

async function readStreamedImage(response: Response): Promise<ImageResult> {
  if (!response.body) return { ok: false, status: 502, message: friendlyMessage(502) };

  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  let latest: string | undefined;
  let streamError: string | undefined;

  const handleEvent = (raw: string) => {
    const dataLines = raw
      .split("\n")
      .filter((line) => line.startsWith("data:"))
      .map((line) => line.slice(5).trim());
    if (dataLines.length === 0) return;
    const data = dataLines.join("\n");
    if (!data || data === "[DONE]") return;
    let payload: {
      type?: string;
      b64_json?: string;
      error?: { message?: string };
    };
    try {
      payload = JSON.parse(data);
    } catch {
      return;
    }
    if (payload.type === "error" || payload.error) {
      streamError = payload.error?.message ?? "Image generation failed.";
      return;
    }
    if (payload.b64_json) latest = payload.b64_json;
  };

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += value;
      let boundary = buffer.indexOf("\n\n");
      while (boundary !== -1) {
        handleEvent(buffer.slice(0, boundary));
        buffer = buffer.slice(boundary + 2);
        boundary = buffer.indexOf("\n\n");
      }
    }
    if (buffer.trim()) handleEvent(buffer);
  } finally {
    reader.cancel().catch(() => {});
  }

  if (latest) return { ok: true, b64: latest };
  return {
    ok: false,
    status: 502,
    message: streamError ?? "The image service returned no image. Please try again.",
  };
}

async function requestOnce(apiKey: string, prompt: string): Promise<ImageResult> {
  const response = await fetch(GATEWAY_URL, {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      model: MODEL,
      messages: [{ role: "user", content: prompt }],
      modalities: ["image", "text"],
      stream: true,
    }),
  });

  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    console.error("Image generation upstream failed", response.status, detail.slice(0, 300));
    return { ok: false, status: response.status, message: friendlyMessage(response.status) };
  }

  return readStreamedImage(response);
}

export async function generateImageB64(apiKey: string, prompt: string): Promise<ImageResult> {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const result = await requestOnce(apiKey, prompt);
      if (result.ok) return result;
      const retryable = result.status === 429 || result.status >= 500;
      if (!retryable || attempt === 1) return result;
      await new Promise((resolve) => setTimeout(resolve, 1200));
    } catch (cause) {
      console.error("Image generation request failed", cause);
      if (attempt === 1) {
        return { ok: false, status: 502, message: friendlyMessage(502) };
      }
      await new Promise((resolve) => setTimeout(resolve, 1200));
    }
  }
  return { ok: false, status: 502, message: friendlyMessage(502) };
}
