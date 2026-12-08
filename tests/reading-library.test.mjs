import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, symlink, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { createReadingLibrary } from '../server/reading-library.mjs';
import { allowedFilelistCategories, isFilelistMediaCategory } from '../server/filelist-categories.mjs';
import { classifyTorrent } from '../server/media-layout.mjs';
const bencode = x => Buffer.isBuffer(x) ? Buffer.concat([Buffer.from(x.length+':'),x]) : typeof x === 'string' ? bencode(Buffer.from(x)) : typeof x === 'number' ? Buffer.from('i'+x+'e') : Array.isArray(x) ? Buffer.concat([Buffer.from('l'),...x.map(bencode),Buffer.from('e')]) : Buffer.concat([Buffer.from('d'),...Object.entries(x).sort().flatMap(([k,v])=>[bencode(k),bencode(v)]),Buffer.from('e')]);
test('reading scope is separate from movie search and accepts tracker labels', () => {
 assert.equal(allowedFilelistCategories('', 'reading'), '29,16');
 assert.ok(!allowedFilelistCategories('').split(',').includes('29'));
 assert.equal(allowedFilelistCategories('9,29', 'reading'), '29');
 for (const label of ['Books','Docs','29','16']) assert.ok(isFilelistMediaCategory(label,'29,16'));
 assert.ok(!isFilelistMediaCategory('Anime','29,16'));
});
test('reading downloads reject executables, traversal and uninspected archives', () => {
 const torrent=files=>bencode({info:{name:'Example',files:files.map(name=>({length:10,path:name.split('/')}))}});
 assert.equal(classifyTorrent(torrent(['Volume.epub']), '', 'book').kind,'book');
 assert.equal(classifyTorrent(torrent(['Volume.cbz']), '', 'manga').readingFiles,1);
 for (const names of [['Volume.epub','setup.exe'],['../Volume.pdf'],['Volume.zip'],['Movie.mkv']]) assert.throws(()=>classifyTorrent(torrent(names),'','book'));
});
test('library excludes symlinks, partial files and non-reading files; serves only catalog IDs', async t => {
 const root=await mkdtemp(path.join(os.tmpdir(),'reading-'));t.after(()=>rm(root,{recursive:true,force:true}));
 await writeFile(path.join(root,'Complete.pdf'),'%PDF-sample'); await writeFile(path.join(root,'Partial.epub'),'partial');
 await writeFile(path.join(root,'script.html'),'bad');await symlink('/etc/passwd',path.join(root,'Link.pdf'));
 await mkdir(path.join(root,'pack'));await writeFile(path.join(root,'pack','unfinished.cbz'),'partial');
 const lib=createReadingLibrary({env:{},storageProvider:()=>[{bookFolder:root}],downloadManager:{listRaw:async()=>[{progress:.5,content_path:path.join(root,'Partial.epub')},{progress:1,state:'checkingUP',content_path:path.join(root,'pack')}]}});
 const data=await lib.list();assert.equal(data.items.length,1);assert.equal(data.items[0].title,'Complete');assert.equal(JSON.stringify(data).includes(root),false);
 const server=http.createServer((req,res)=>lib.serve(req,res,req.url.slice(1)).catch(e=>{res.writeHead(e.status||500);res.end();}));await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(()=>server.close());
 const url=`http://127.0.0.1:${server.address().port}/`;
 assert.equal((await fetch(url+'wrong')).status,404);
 const r=await fetch(url+data.items[0].id,{headers:{range:'bytes=0-3'}});assert.equal(r.status,206);assert.equal(await r.text(),'%PDF');
 assert.equal(r.headers.get('content-type'),'application/octet-stream');
 await rm(path.join(root,'Complete.pdf'));await symlink('/etc/passwd',path.join(root,'Complete.pdf'));
 assert.equal((await fetch(url+data.items[0].id)).status,404);
});
