// Reads a newline-delimited JSON response, handing over each line as soon as it has fully arrived
export const readJsonLines = async (body: ReadableStream<Uint8Array>, onLine: (value: unknown) => void) => {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  for (;;) {
    const { value, done } = await reader.read();
    buffer += decoder.decode(value, { stream: !done });

    let newline = buffer.indexOf("\n");
    while (newline >= 0) {
      const line = buffer.slice(0, newline).trim();
      buffer = buffer.slice(newline + 1);
      if (line) onLine(JSON.parse(line));
      newline = buffer.indexOf("\n");
    }

    if (done) break;
  }

  if (buffer.trim()) onLine(JSON.parse(buffer));
};
