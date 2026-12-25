// Newline-delimited JSON streams: used by Ask, Workflow and the eval runner.
// These helpers do not import server-only modules, so the browser can import readNdjson.

export function ndjsonStream(handler: (emit: (event: unknown) => void) => Promise<void>): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const emit = (event: unknown) => {
        try {
          controller.enqueue(encoder.encode(JSON.stringify(event) + '\n'));
        } catch {
          // The browser closed the stream. The job keeps going on the server.
        }
      };
      try {
        await handler(emit);
      } catch (e) {
        emit({ type: 'error', message: e instanceof Error ? e.message : String(e) });
      } finally {
        try {
          controller.close();
        } catch {
          // already closed
        }
      }
    },
  });
  return new Response(stream, {
    headers: {
      'Content-Type': 'application/x-ndjson; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      'X-Accel-Buffering': 'no',
    },
  });
}

export async function readNdjson<T = unknown>(res: Response, onEvent: (e: T) => void): Promise<void> {
  if (!res.body) throw new Error('The server returned an empty response.');
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    let nl = buf.indexOf('\n');
    while (nl >= 0) {
      const line = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
      if (line) onEvent(JSON.parse(line) as T);
      nl = buf.indexOf('\n');
    }
  }
  const rest = buf.trim();
  if (rest) onEvent(JSON.parse(rest) as T);
}

/** Read an error message out of a failed fetch response (JSON or text). */
export async function readError(res: Response): Promise<string> {
  try {
    const text = await res.text();
    try {
      const data = JSON.parse(text) as { error?: string };
      if (data.error) return data.error;
    } catch {
      // not JSON
    }
    return text || `Request failed with status ${res.status}.`;
  } catch {
    return `Request failed with status ${res.status}.`;
  }
}
