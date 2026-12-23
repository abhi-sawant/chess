/** A file's text, unpacked if it is gzip (.pgn.gz). An Error instead when that can't be done: it says why. */
export async function readFileText(file: Blob): Promise<string | Error> {
  try {
    const [a, b] = new Uint8Array(await file.slice(0, 2).arrayBuffer());
    if (a === 0x50 && b === 0x4b) return new Error('This is a zip file. Unpack it first and choose the PGN inside.');
    if (a === 0x28 && b === 0xb5) return new Error('This is a .zst file. Unpack it first and choose the PGN inside.');
    if (a !== 0x1f || b !== 0x8b) return await file.text();
    try {
      return await new Response(file.stream().pipeThrough(new DecompressionStream('gzip'))).text();
    } catch {
      return new Error('This .gz file is damaged, or too large to unpack in the browser.');
    }
  } catch {
    return new Error('The browser could not read this file.');
  }
}
