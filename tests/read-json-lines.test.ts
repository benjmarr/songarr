import { describe, expect, it } from "vitest";
import { readJsonLines } from "@/lib/http/read-json-lines";

const streamOf = (...chunks: string[]) =>
  new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(new TextEncoder().encode(chunk));
      controller.close();
    }
  });

describe("readJsonLines", () => {
  it("hands over each line as it completes, even when a line is split across chunks", async () => {
    const seen: unknown[] = [];
    await readJsonLines(streamOf('{"stage":1}\n{"sta', 'ge":2}\n', '{"stage":3}\n'), (line) => seen.push(line));
    expect(seen).toEqual([{ stage: 1 }, { stage: 2 }, { stage: 3 }]);
  });

  it("reads a plain JSON body with no trailing newline (short searches answer that way)", async () => {
    const seen: unknown[] = [];
    await readJsonLines(streamOf('{"artists":[]}'), (line) => seen.push(line));
    expect(seen).toEqual([{ artists: [] }]);
  });

  it("keeps multi-byte characters intact across a chunk boundary", async () => {
    const bytes = new TextEncoder().encode('{"name":"Sigur Rós"}\n');
    const cut = bytes.indexOf(0xc3) + 1; // split inside the two-byte "ó"
    const seen: unknown[] = [];
    await readJsonLines(
      new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(bytes.slice(0, cut));
          controller.enqueue(bytes.slice(cut));
          controller.close();
        }
      }),
      (line) => seen.push(line)
    );
    expect(seen).toEqual([{ name: "Sigur Rós" }]);
  });
});
