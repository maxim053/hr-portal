import { parentPort, workerData } from 'node:worker_threads';
import { PDFParse } from 'pdf-parse';
import { extractRawText } from 'mammoth';
async function extract() {
  const data = Buffer.from(workerData.buffer);
  let text: string;
  if (workerData.kind === 'pdf') {
    const parser = new PDFParse({ data: new Uint8Array(data), isEvalSupported: false });
    try {
      const result = await parser.getText({ first: 100, pageJoiner: '\n' });
      if (result.total > 100) throw new Error('pages');
      text = result.text;
    } finally {
      await parser.destroy();
    }
  } else text = (await extractRawText({ buffer: data })).value;
  if (text.length > 1000000) throw new Error('text limit');
  parentPort?.postMessage({ text: text.replaceAll('\0', '').trim() });
}
extract().catch(() => parentPort?.postMessage({ error: true }));
