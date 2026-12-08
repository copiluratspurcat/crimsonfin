import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdir, readFile, mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
const exec = promisify(execFile);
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
