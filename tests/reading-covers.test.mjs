import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { zipSync } from 'fflate';
import { createCoverCache, coverTitle } from '../server/reading-covers.mjs';
test('cover extraction makes a cached JPEG from a bounded archive image', async t=>{
 if(spawnSync('convert',['-version']).status!==0 || spawnSync('python3',['--version']).status!==0)return t.skip('cover system dependencies unavailable');
 const dir=await mkdtemp(join(tmpdir(),'cf-cover-'));t.after(()=>rm(dir,{recursive:true,force:true}));
 const png=spawnSync('convert',['-size','40x60','xc:navy','png:-']).stdout;
 const source=join(dir,'book.epub');await writeFile(source,zipSync({'images/cover.png':png}));
 const cover=createCoverCache(join(dir,'cache'));
 const first=await cover('test',source);assert.equal(first.subarray(0,2).toString('hex'),'ffd8');
 await rm(source);assert.deepEqual(await cover('test',source),first);
 await assert.rejects(cover('missing',source));
});

test('cover title removes release tags and author suffixes',()=>{assert.equal(coverTitle('/books/Metro 2034 (Last Light) by Dmitry Glukhovsky [ENGLISH eBook]-FL.pdf'),'Metro 2034');});
