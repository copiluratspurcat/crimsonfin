import { findBrowser } from '../../tools/find-browser.mjs';
import { createMockServer } from '../../tools/mock-server.mjs';
import puppeteer from 'puppeteer-core';
import { ZipWriter, Uint8ArrayWriter, TextReader } from '@zip.js/zip.js';
import { mkdirSync } from 'node:fs';
import assert from 'node:assert/strict';
import { deflateSync } from 'node:zlib';
const out=new URL('./out/',import.meta.url);mkdirSync(out,{recursive:true});
async function zip(entries){const z=new ZipWriter(new Uint8ArrayWriter());for(const [name,text] of Object.entries(entries))await z.add(name,new TextReader(text));return Buffer.from(await z.close());}
const epub=await zip({
 'mimetype':'application/epub+zip',
 'META-INF/container.xml':'<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="book.opf" media-type="application/oebps-package+xml"/></rootfiles></container>',
 'book.opf':'<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="uid"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="uid">crimson-test</dc:identifier><dc:title>CrimsonFin Reader Test</dc:title><dc:language>en</dc:language></metadata><manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/><item id="one" href="one.xhtml" media-type="application/xhtml+xml"/><item id="two" href="two.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="one"/><itemref idref="two"/></spine></package>',
 'nav.xhtml':'<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><body><nav epub:type="toc"><ol><li><a href="one.xhtml">First chapter</a></li><li><a href="two.xhtml">Second chapter</a></li></ol></nav></body></html>',
 'one.xhtml':'<html xmlns="http://www.w3.org/1999/xhtml"><head><title>First</title><script>parent.top.__bookScriptRan=true</script></head><body><h1>A place for stories</h1><p>This original test book verifies the CrimsonFin reading experience.</p><p>Books, comics and manga belong on the same shelf.</p></body></html>',
 'two.xhtml':'<html xmlns="http://www.w3.org/1999/xhtml"><body><h1>Another chapter</h1><p>Your reading position is saved when you leave.</p></body></html>'});
const cbz=await zip({'1.svg':'<svg xmlns="http://www.w3.org/2000/svg" width="800" height="1200"><rect width="800" height="1200" fill="#3b2038"/><text x="80" y="200" fill="white" font-size="50">CrimsonFin Comics</text></svg>','2.svg':'<svg xmlns="http://www.w3.org/2000/svg" width="800" height="1200"><rect width="800" height="1200" fill="#204050"/><text x="80" y="200" fill="white" font-size="50">Page two</text></svg>'});
function makePDF(){const objects=['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Kids [3 0 R] /Count 1 >>','<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>','<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'];const content='BT /F1 24 Tf 70 650 Td (CrimsonFin PDF reader) Tj ET';objects.push('<< /Length '+content.length+' >>\nstream\n'+content+'\nendstream');let s='%PDF-1.4\n',offset=[0];for(let i=0;i<objects.length;i++){offset.push(s.length);s+=`${i+1} 0 obj\n${objects[i]}\nendobj\n`;}const x=s.length;s+='xref\n0 6\n0000000000 65535 f \n'+offset.slice(1).map(n=>String(n).padStart(10,'0')+' 00000 n \n').join('')+`trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${x}\n%%EOF`;return Buffer.from(s);}
function crc32(data){let c=0xffffffff;for(const byte of data){c^=byte;for(let i=0;i<8;i++)c=(c>>>1)^((c&1)?0xedb88320:0);}return (c^0xffffffff)>>>0;}
function makeCBR(){
 const chunk=(type,data)=>{const t=Buffer.from(type),n=Buffer.alloc(4),crc=Buffer.alloc(4);n.writeUInt32BE(data.length);crc.writeUInt32BE(crc32(Buffer.concat([t,data])));return Buffer.concat([n,t,data,crc]);};
 const ihdr=Buffer.alloc(13);ihdr.writeUInt32BE(600);ihdr.writeUInt32BE(900,4);ihdr[8]=8;ihdr[9]=2;
 const pixels=Buffer.alloc(900*(600*3+1));for(let y=0;y<900;y++)for(let x=0;x<600;x++){const i=y*1801+1+x*3;pixels[i]=60;pixels[i+1]=90+Math.floor(y/10);pixels[i+2]=120;}
 const png=Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',ihdr),chunk('IDAT',deflateSync(pixels)),chunk('IEND',Buffer.alloc(0))]);
 const header=(type,flags,body)=>{const b=Buffer.alloc(5);b[0]=type;b.writeUInt16LE(flags,1);b.writeUInt16LE(body.length+7,3);const raw=Buffer.concat([b,body]),crc=Buffer.alloc(2);crc.writeUInt16LE(crc32(raw)&65535);return Buffer.concat([crc,raw]);};
 const name=Buffer.from('page1.PNG'),f=Buffer.alloc(25);f.writeUInt32LE(png.length,0);f.writeUInt32LE(png.length,4);f[8]=2;f.writeUInt32LE(crc32(png),9);f[17]=20;f[18]=0x30;f.writeUInt16LE(name.length,19);f.writeUInt32LE(32,21);
 return Buffer.concat([Buffer.from('526172211a0700','hex'),header(0x73,0,Buffer.alloc(6)),header(0x74,0x8000,Buffer.concat([f,name])),png,header(0x7b,0,Buffer.alloc(0))]);
}
const fixtures={epub,cbz,cbr:makeCBR(),pdf:makePDF()};
const items=Object.entries(fixtures).map(([format,data],i)=>({id:String(i+1).repeat(64),title:format==='cbz'?'A comic adventure':format==='pdf'?'The illustrated guide':'A place for stories',kind:['cbz','cbr'].includes(format)?'comic':'book',format,sizeBytes:data.length,addedAt:Date.now()}));
items.push(...[1,2].map(n=>({id:String(n+5).repeat(64),title:`Crossed 00${n}`,seriesTitle:'Crossed',seriesOrder:n,kind:'comic',format:'cbz',sizeBytes:cbz.length,addedAt:Date.now()})));
let queued=null;
const savedProgress={};
const server=createMockServer();await new Promise(r=>server.listen(0,'127.0.0.1',r));
const browser=await puppeteer.launch({executablePath:findBrowser(),headless:true,args:['--no-sandbox']});
try{for(const tv of [false,true]){const page=await browser.newPage();await page.setViewport({width:tv?1920:1440,height:tv?1080:900});if(tv)await page.setUserAgent((await browser.userAgent())+' CrimsonFinTV/1.0');const errors=[];page.on('pageerror',e=>errors.push(e.stack||e.message));page.on('console',m=>{if(m.type()==='error')console.log('browser:',m.text());});await page.setRequestInterception(true);page.on('request',req=>{const p=new URL(req.url()).pathname;if(p==='/api/admin/reading-downloader')return req.respond({contentType:'application/json',body:JSON.stringify({configured:true,busy:false,jobs:queued?[{id:'job',title:'Original test series',status:'complete',message:'2 files added to your library'}]:[]})});if(p==='/api/admin/reading-downloader/preview')return req.respond({contentType:'application/json',body:JSON.stringify({id:'preview',title:'Original test series',chapters:[{number:1,title:'First',locked:false},{number:2,title:'Second',locked:false}]})});if(p==='/api/admin/reading-downloader/queue'){queued=JSON.parse(req.postData());return req.respond({contentType:'application/json',body:JSON.stringify({id:'job'})});}if(p==='/api/reading/progress')return req.respond({contentType:'application/json',body:JSON.stringify(savedProgress)});if(p.startsWith('/api/reading/progress/')){const id=p.split('/').pop(),v=JSON.parse(req.postData()||'{}');if(!v.migrate||!savedProgress[id])savedProgress[id]=v;return req.respond({contentType:'application/json',body:JSON.stringify(savedProgress[id])});}if(p==='/api/reading')return req.respond({contentType:'application/json',body:JSON.stringify({configured:true,items})});const item=items.find(i=>p===`/api/reading/${i.id}/file`);if(p.endsWith('/pages'))return req.respond({contentType:'application/json',body:JSON.stringify({count:2})});if(/\/pages\/[0-9]+$/.test(p))return req.respond({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="600" height="900"><rect width="600" height="900" fill="white"/><text x="40" y="80">PDF test page</text></svg>'});if(p.endsWith('/comic'))return req.respond({contentType:'application/json',body:JSON.stringify([{name:'page1.PNG',size:1,index:0}])});if(p.endsWith('/comic/0'))return req.respond({contentType:'image/png',body:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=','base64')});if(item)return req.respond({contentType:'application/octet-stream',body:fixtures[item.format]});if(p==='/api/filelist/search')return req.respond({contentType:'application/json',body:JSON.stringify({configured:true,source:'api',results:[]})});return req.continue();});
await page.goto(`http://127.0.0.1:${server.address().port}`,{waitUntil:'networkidle0'});if(tv)await page.evaluate(()=>localStorage.clear());await page.evaluate(()=>[...document.querySelectorAll('.topnav button')].find(e=>e.textContent==='Books').click());if(tv)await page.waitForSelector('[aria-label="Continue reading"]');await page.waitForSelector('.reading-card');await page.screenshot({path:new URL(`${tv?'tv':'pc'}-books.png`,out).pathname});
assert.equal(await page.$$eval('a',els=>els.some(e=>/globalcomix|itch.io/.test(e.href))),false);
await page.type('[aria-label="Series URL"]','https://www.webtoons.com/en/example/list?title_no=1');
await page.evaluate(()=>[...document.querySelectorAll('button')].find(e=>e.textContent==='Look up chapters').click());
await page.waitForSelector('[aria-label="Chapters to download"]');
await page.$eval('[aria-label="Chapters to download"]',e=>e.select());await page.type('[aria-label="Chapters to download"]','1-2');
await page.select('[aria-label="Download shelf"]','comic');
await page.evaluate(()=>[...document.querySelectorAll('button')].find(e=>e.textContent==='Download selected chapters').click());
await page.waitForFunction(()=>document.querySelector('[aria-label="Manga and comic downloader"]').textContent.includes('2 files added'));
assert.deepEqual(queued,{previewId:'preview',chapters:'1-2',kind:'comic',format:'cbz'});
await page.evaluate(()=>[...document.querySelectorAll('[role=tab]')].find(e=>e.textContent==='Comics').click());
assert.equal(await page.$$eval('.reading-series',els=>els.length),1);
await page.click('.reading-series > button');
assert.deepEqual(await page.$$eval('.reading-volume-list button',els=>els.map(e=>e.textContent.split(' · ')[0])),['Crossed 001','Crossed 002']);
await page.screenshot({path:new URL(`${tv?'tv':'pc'}-series-downloader.png`,out).pathname});
await page.click('.reading-volume-list button');await page.waitForSelector('foliate-view');await page.waitForFunction(()=>!document.querySelector('.reader-loading'));await page.click('.reader-toolbar button');await page.waitForFunction(()=>!document.querySelector('.book-reader'));
await page.evaluate(()=>[...document.querySelectorAll('[role=tab]')].find(e=>e.textContent==='Books').click());
for(const format of ['epub','pdf','cbz','cbr']){if(format==='cbz')await page.evaluate(()=>[...document.querySelectorAll('[role=tab]')].find(e=>e.textContent==='Comics').click());await page.waitForSelector(`.reading-card[data-format="${format}"]`);await page.click(`.reading-card[data-format="${format}"]`);await page.waitForSelector(format==='pdf'?'.reader-body img':'foliate-view');await page.waitForFunction(()=>!document.querySelector('.reader-loading'),{timeout:30000});const error=await page.$eval('.book-reader',el=>el.querySelector('[role=alert]')?.textContent||'');assert.equal(error,'',format);assert.equal(await page.evaluate(()=>window.__bookScriptRan),undefined);await page.screenshot({path:new URL(`${tv?'tv':'pc'}-reader-${format}.png`,out).pathname});if(format==='epub'){await page.select('select[aria-label="Chapter or page"]','two.xhtml');await new Promise(r=>setTimeout(r,400));assert.ok(await page.evaluate(()=>Object.keys(localStorage).some(k=>k.startsWith('crimsonfin.reading.'))));}
if(format!=='epub' && format!=='pdf') {
 const width=await page.evaluate(()=>Math.max(...document.querySelector('foliate-view').renderer.getContents().map(c=>c.doc?.defaultView.frameElement.getBoundingClientRect().width||0)));
 await page.click('[aria-label="Zoom in"]');
 await page.waitForFunction(()=>document.querySelector('foliate-view').renderer.getAttribute('zoom')==='fit-page:1.25');
 const enlarged=await page.evaluate(()=>Math.max(...document.querySelector('foliate-view').renderer.getContents().map(c=>c.doc?.defaultView.frameElement.getBoundingClientRect().width||0)));
 assert.ok(enlarged > width * 1.2, `page pixels grow when zooming ${format}: ${width} -> ${enlarged}`);
 await page.click('[aria-label="Reset page zoom"]');
 await page.waitForFunction(()=>document.querySelector('foliate-view').renderer.getAttribute('zoom')==='fit-page:1');
}
if(format==='pdf') {
 const before=await page.$eval('.reader-body img',e=>e.getBoundingClientRect().width);
 await page.evaluate(()=>[...document.querySelectorAll('.reader-toolbar button')].find(e=>e.textContent==='+').click());
 assert.ok(await page.$eval('.reader-body img',e=>e.getBoundingClientRect().width)>before);
 await page.evaluate(()=>[...document.querySelectorAll('.reader-toolbar button')].find(e=>e.textContent==='125%').click());
}
await page.evaluate(()=>[...document.querySelectorAll('.reader-toolbar button')].find(e=>e.textContent==='Night').click());
if(format!=='epub' && format!=='pdf') assert.equal(await page.$eval('foliate-view',e=>getComputedStyle(e).filter),'none');
await page.screenshot({path:new URL(`${tv?'tv':'pc'}-reader-night-${format}.png`,out).pathname});
await page.click('.reader-toolbar button');await page.waitForFunction(()=>!document.querySelector('.book-reader'));console.log('PASS',tv?'TV':'PC',format);}
await page.evaluate(()=>[...document.querySelectorAll('.topnav button')].find(e=>e.textContent==='Requests').click());await page.waitForSelector('.requests select[aria-label="Search for"]');
assert.deepEqual(await page.$$eval('.requests select[aria-label="Search for"] option',els=>els.map(e=>e.textContent)),['Movie','Show','Book','Manga','Comic Book']);
await page.select('.requests select[aria-label="Search for"]','manga');await page.type('input[aria-label="Search FileList"]','Example');
const searchRequest=page.waitForRequest(r=>r.url().includes('/api/filelist/search?'));await page.click('button[aria-label="Search FileList"]');assert.equal(new URL((await searchRequest).url()).searchParams.get('kind'),'manga');
await page.screenshot({path:new URL(`${tv?'tv':'pc'}-search-types.png`,out).pathname});
assert.deepEqual(errors,[]);await page.close();}}finally{await browser.close();server.close();}
