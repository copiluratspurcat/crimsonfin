import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdir, readFile, mkdtemp, rm } from 'node:fs/promises';
import { join, basename, extname } from 'node:path';
const exec = promisify(execFile);
let lastLookup = 0;
export const coverTitle = filename => basename(filename, extname(filename)).replace(/[._]/g, ' ').split(/\s+by\s+/i)[0].replace(/\[[^\]]*\]|\([^)]*\)/g, '').replace(/\s*-(?:FL|retail|ebook)$/i,'').trim();
const normalize = s => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu,'');
async function boundedResponse(url, limit) {
  const res = await fetch(url, { signal: AbortSignal.timeout(8000), headers: { 'User-Agent': 'CrimsonFin/2.5.31 (https://github.com/copiluratspurcat/crimsonfin)' } });
  if (!res.ok) throw new Error('Cover provider unavailable');
  const chunks=[]; let size=0;
  for await (const chunk of res.body) { size+=chunk.length; if(size>limit)throw new Error('Cover response too large'); chunks.push(chunk); }
  return Buffer.concat(chunks);
}
async function lookupCover(filename) {
  const title=coverTitle(filename); if(title.length<3)return;
  await new Promise(resolve=>setTimeout(resolve,Math.max(0,lastLookup+1100-Date.now())));lastLookup=Date.now();
  const query=new URLSearchParams({title,fields:'title,cover_i',limit:'5',lang:'en'});
  const data=JSON.parse((await boundedResponse('https://openlibrary.org/search.json?'+query,100000)).toString());
  const match=data.docs?.find(d=>normalize(d.title||'')===normalize(title)&&Number.isSafeInteger(d.cover_i)&&d.cover_i>0);
  if(!match)return;
  const bytes=await boundedResponse(`https://covers.openlibrary.org/b/id/${match.cover_i}-M.jpg?default=false`,2000000);
  if(bytes[0]===255&&bytes[1]===216)return bytes;
}
// Extract only one bounded raster image; never unpack archive paths onto disk.
const zipImage = `import zipfile,sys
with zipfile.ZipFile(sys.argv[1]) as z:
 images=[i for i in z.infolist() if i.filename.lower().endswith(('.jpg','.jpeg','.png','.webp')) and 0<i.file_size<20000000]
 images.sort(key=lambda i:(0 if 'cover' in i.filename.lower() else 1,i.filename))
 if not images: sys.exit(1)
 sys.stdout.buffer.write(z.read(images[0]))`;
export function createCoverCache(directory) {
  const pending = new Map(), missing = new Map(); let tail = Promise.resolve();
  return async (key, filename) => {
    if ((missing.get(key) || 0) > Date.now()) throw new Error('No cover available');
    if (pending.size >= 64 && !pending.has(key)) throw new Error('Cover queue busy');
    await mkdir(directory, { recursive: true });
    const output = join(directory, key + '.jpg');
    try { return await readFile(output); } catch { /* generate */ }
    if (!pending.has(key)) {
      const task = tail.then(async () => {
        const temp = await mkdtemp(join(directory, 'cover-'));
        try {
          if (/\.pdf$/i.test(filename)) {
            // Prefer a title-matched catalog cover; text-only PDFs often lack artwork.
            const remote = await lookupCover(filename).catch(()=>null);
            if(remote) { const { writeFile } = await import('node:fs/promises'); await writeFile(output,remote); return remote; }
            await exec('pdftoppm', ['-f','1','-singlefile','-scale-to','600','-jpeg',filename,join(temp,'page')], { timeout: 20000, maxBuffer: 1024 * 1024 });
          } else {
            const { stdout } = await exec('python3', ['-c', zipImage, filename], { encoding: 'buffer', timeout: 15000, maxBuffer: 20 * 1024 * 1024 });
            const { writeFile } = await import('node:fs/promises');
            await writeFile(join(temp,'source'),stdout);
            await exec('convert', ['-limit','memory','64MiB','-limit','map','128MiB',join(temp,'source')+'[0]','-thumbnail','600x600>',join(temp,'page.jpg')], {timeout:15000,maxBuffer:1024*1024});
          }
          const bytes = await readFile(join(temp,'page.jpg'));
          const { writeFile } = await import('node:fs/promises'); await writeFile(output,bytes);
          return bytes;
        } finally { await rm(temp,{recursive:true,force:true}); }
      });
      tail = task.catch(()=>{ missing.set(key,Date.now()+3600000); }); pending.set(key,task);
      task.finally(()=>pending.delete(key)).catch(()=>{});
    }
    return pending.get(key);
  };
}
