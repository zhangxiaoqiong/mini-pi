
export async function* parseSSE(
  stream: ReadableStream<Uint8Array>
): AsyncGenerator<string> {

  const reader = stream.getReader();
  const decoder = new TextDecoder("utf-8");

  let buffer = "";
  let dataLines: string[] = [];

  try {
    while (true) {
      const { done, value } = await reader.read();

      if (done) {
        buffer += decoder.decode();
      } else {
        buffer += decoder.decode(value, {
          stream: true
        });
      }

      let newlineIndex: number;

      while ((newlineIndex = buffer.indexOf("\n")) !== -1) {
        const line = buffer
          .slice(0, newlineIndex)
          .replace(/\r$/, "");

        buffer = buffer.slice(newlineIndex + 1);

        if (line === "") {
          if (dataLines.length > 0) {
            const data = dataLines.join("\n");
            dataLines = [];

            yield data;
          }

        } else if (line === "data") {
          dataLines.push("");

        } else if (line.startsWith("data:")) {
          dataLines.push(
            line.slice(5).replace(/^ /, "")
          );
        }
      }

      if (done) {
        break;
      }
    }

  } finally {
    try {
      await reader.cancel();
    } finally {
      reader.releaseLock();
    }
  }
}
