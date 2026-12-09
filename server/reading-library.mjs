import { createExtractorFromData } from 'node-unrar-js';
import { readFile } from 'node:fs/promises';
import { createCoverCache } from './reading-covers.mjs';
import { readdir, realpath, stat, open } from 'node:fs/promises';
import { constants } from 'node:fs';
import { posix as path } from 'node:path';
import { createHash } from 'node:crypto';
import { pipeline } from 'node:stream/promises';
import { getStorageReport } from './download-manager.mjs';
const formats = new Set(['pdf', 'epub', 'cbz', 'cbr', 'mobi', 'azw3']);
const fail = (message, status = 404) => Object.assign(new Error(message), { status });
const child = (root, file) => file.startsWith(root + '/');
export function createReadingLibrary({ env, downloadManager, storageProvider = getStorageReport }) {
  let cache = null, inFlight;
  const coverCache = createCoverCache(path.resolve(env.READING_COVER_CACHE || 'data/reading-covers')); 
  async function scan() {
    const roots = storageProvider(env).flatMap(d => ['book', 'comic', 'manga'].filter(k => d[k + 'Folder']).map(kind => ({ kind, root: d[kind + 'Folder'] })));
    if (!roots.length) return { items: [], configured: false, truncated: false, files: new Map() };
    // Never expose partial downloads. Fail closed if download state is unavailable.
    let jobs;
    try { jobs = await downloadManager.listRaw(Infinity); }
    catch { throw fail('Reading library is temporarily unavailable while download status cannot be checked', 503); }
    const blocked = jobs.filter(t => t.progress < 1 || /moving|checking|missingFiles|error/i.test(t.state || '')).map(t => path.resolve(t.content_path || t.save_path));
    const files = new Map(), items = []; let visited = 0, truncated = false;
    async function walk(root, dir, kind, depth = 0) {
      if (depth > 15) { truncated = true; return; }
      let entries;
      try { entries = await readdir(dir, { withFileTypes: true }); } catch { return; }
      for (const entry of entries) {
        if (++visited > 30000) { truncated = true; return; }
        if (entry.isSymbolicLink() || entry.name.startsWith('.')) continue;
        const filename = path.join(dir, entry.name);
        if (blocked.some(b => filename === b || child(b, filename))) continue;
        if (entry.isDirectory()) { await walk(root, filename, kind, depth + 1); continue; }
        const format = path.extname(entry.name).slice(1).toLowerCase();
        if (!entry.isFile() || !formats.has(format)) continue;
        try {
          if (await realpath(filename) !== filename) continue;
          const info = await stat(filename);
          if (!info.size) continue;
          const id = createHash('sha256').update(filename).digest('hex');
          files.set(id, { filename, root });
          items.push({ id, title: path.basename(entry.name, path.extname(entry.name)).replace(/[._]/g, ' '), kind, format, sizeBytes: info.size, addedAt: info.mtimeMs });
        } catch { /* files may move during download/import */ }
      }
    }
    for (const { root, kind } of roots) await walk(root, root, kind);
    items.sort((a,b) => b.addedAt - a.addedAt);
    return { items, configured: true, truncated, files };
  }
  async function current() {
    if (cache && cache.until > Date.now()) return cache.value;
    if (!inFlight) inFlight = scan().then(value => { cache = { value, until: Date.now() + 10000 }; return value; }).finally(() => { inFlight = null; });
    return inFlight;
  }
  async function list() { const { files, ...result } = await current(); return result; }
  async function serve(req, res, id) {
    const found = (await current()).files.get(id);
    if (!found || !child(found.root, found.filename)) throw fail('Book not found');
    if (await realpath(found.filename).catch(() => '') !== found.filename) throw fail('Book not found');
    const handle = await open(found.filename, constants.O_RDONLY | constants.O_NOFOLLOW);
    try {
      const info = await handle.stat();
      if (!info.isFile()) throw fail('Book not found');
      let start = 0, end = info.size - 1, code = 200;
      if (req.headers.range) {
        const m = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range);
        if (!m || (start = Number(m[1])) >= info.size || (end = m[2] ? Number(m[2]) : end) < start || end >= info.size) {
          res.writeHead(416, { 'content-range': `bytes */${info.size}` }); res.end(); return;
        }
        code = 206;
      }
      // Download as bytes only; the bundled reader renders it, never the main origin as HTML.
      res.writeHead(code, { 'content-type': 'application/octet-stream', 'x-content-type-options': 'nosniff',
        'content-disposition': `attachment; filename*=UTF-8''${encodeURIComponent(path.basename(found.filename))}`,
        'cache-control': 'private, no-store', 'accept-ranges': 'bytes', 'content-length': end - start + 1,
        ...(code === 206 ? { 'content-range': `bytes ${start}-${end}/${info.size}` } : {}) });
      await pipeline(handle.createReadStream({ start, end, autoClose: false }), res);
    } finally { await handle.close(); }
  }
  let comicCache;
  async function comic(req, res, id, page) {
    const found = (await current()).files.get(id);
    if (!found || !found.filename.toLowerCase().endsWith('.cbr') || await realpath(found.filename).catch(() => '') !== found.filename) throw fail('Comic not found');
    const info = await stat(found.filename);
    if (info.size > 512 * 1024 ** 2) throw fail('Comic too large', 413);
    const key = id + ':' + info.mtimeMs + ':' + info.size;
    if (comicCache?.key !== key) {
      const promise = (async () => {
        const b = await readFile(found.filename);
        const extractor = await createExtractorFromData({ data: b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) });
        const headers = [...extractor.getFileList().fileHeaders];
        if (headers.length > 10000 || headers.some(h => h.unpSize > 128 * 1024 ** 2) || headers.reduce((n,h) => n + h.unpSize, 0) > 512 * 1024 ** 2) throw fail('Comic too large', 413);
        return [...extractor.extract({ files: h => /\.(png|jpe?g|gif|webp|avif)$/i.test(h.name) }).files].filter(f => f.extraction).map(f => ({ name: f.fileHeader.name, data: f.extraction }));
      })();
      comicCache = { key, promise }; promise.catch(() => { if (comicCache?.key === key) comicCache = undefined; });
    }
    const pages = await comicCache.promise;
    if (page === undefined) { const body = JSON.stringify(pages.map((p,i) => ({ name:p.name, size:p.data.byteLength, index:i }))); res.writeHead(200, {'content-type':'application/json','cache-control':'private, no-store'}); res.end(body); return; }
    const p = pages[page]; if (!p) throw fail('Page not found');
    const ext = p.name.split('.').pop().toLowerCase();
    res.writeHead(200, {'content-type': 'image/' + (ext === 'jpg' ? 'jpeg' : ext), 'content-length':p.data.byteLength,'cache-control':'private, no-store','x-content-type-options':'nosniff'}); res.end(p.data);
  }
  async function cover(req, res, id) {
    const found = (await current()).files.get(id);
    if (!found || await realpath(found.filename).catch(() => '') !== found.filename) throw fail('Cover not found');
    const info = await stat(found.filename);
    const key = createHash('sha256').update(id + ':' + info.size + ':' + info.mtimeMs).digest('hex');
    let bytes;
    try { bytes = await coverCache(key, found.filename); } catch { throw fail('No cover available'); }
    res.writeHead(200, { 'content-type': 'image/jpeg', 'cache-control': 'private, max-age=3600', 'x-content-type-options': 'nosniff' }); res.end(bytes);
  }
  return { list, serve, cover, comic };
}
