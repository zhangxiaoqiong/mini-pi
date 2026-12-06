
import { createReadStream } from "node:fs";
import { createInterface } from "node:readline";

// Read a text file line by line.
export async function* readLines(
  filePath: string
): AsyncGenerator<string> {
  const stream = createReadStream(filePath, {
    encoding: "utf8"
  });

  const reader = createInterface({
    input: stream,
    crlfDelay: Infinity
  });

  try {
    for await (const line of reader) {
      yield line;
    }
  } finally {
    reader.close();
    stream.destroy();
  }
}
