import './vendor/foliate/view.js';
export async function openReadingFile(view, file) {
  if (!file.name.toLowerCase().endsWith('.cbr')) return view.open(file);
  const { createExtractorFromData } = await import('node-unrar-js');
  const { default: wasmUrl } = await import('node-unrar-js/esm/js/unrar.wasm?url');
  const wasmBinary = await (await fetch(wasmUrl)).arrayBuffer();
  const extractor = await createExtractorFromData({ data: await file.arrayBuffer(), wasmBinary });
  const listing = extractor.getFileList();
  const headers = [...listing.fileHeaders];
  if (headers.length > 10000 || headers.some(h => h.unpSize > 128 * 1024 ** 2) || headers.reduce((n,h) => n + h.unpSize, 0) > 512 * 1024 ** 2) throw new Error('Comic archive is too large to open safely');
  const selected = h => /\.(?:png|jpe?g|gif|webp|avif)$/i.test(h.name);
  const files = [...extractor.extract({ files: selected }).files].filter(f => f.extraction);
  const data = new Map(files.map(f => [f.fileHeader.name, f.extraction]));
  const { makeComicBook } = await import('./vendor/foliate/comic-book.js');
  return view.open(makeComicBook({ entries: files.map(f => ({ filename: f.fileHeader.name })),
    loadBlob: name => new Blob([data.get(name)]), getSize: name => data.get(name)?.byteLength || 0 }, file));
}
