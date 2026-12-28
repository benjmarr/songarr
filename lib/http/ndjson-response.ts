// Streams one line of JSON per send() and closes when run() finishes. run() is not awaited by the response:
// it keeps going (and can still save results) if the browser leaves, but nothing more is written after that.
export const ndjsonResponse = (
  run: (send: (line: unknown) => Promise<void>) => Promise<void>,
  errorLine: (error: unknown) => unknown
): Response => {
  const encoder = new TextEncoder();
  let open = true;
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const send = async (line: unknown) => {
        if (!open) return;
        try {
          controller.enqueue(encoder.encode(`${JSON.stringify(line)}\n`));
        } catch {
          open = false;
        }
      };
      void run(send)
        .catch((error) => send(errorLine(error)))
        .finally(() => {
          if (!open) return;
          open = false;
          controller.close();
        });
    },
    cancel() {
      open = false; // the browser left, or a newer search replaced this one
    }
  });

  return new Response(stream, {
    headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store", "X-Accel-Buffering": "no" }
  });
};
