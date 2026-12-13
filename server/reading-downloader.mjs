import { spawn } from 'node:child_process';
import { access, mkdtemp, readdir, rename, rm, realpath, stat, statfs } from 'node:fs/promises';
import { posix as path } from 'node:path';
import { randomUUID, createHash } from 'node:crypto';
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import sites from './manga-downloader-sites.json' with { type: 'json' };
import { chooseStorage, getStorageReport } from './download-manager.mjs';
const fail=(s,status=400)=>Object.assign(new Error(s),{status});
export function validateSource(value) {
 let u;try{u=new URL(value)}catch{throw fail('Paste a supported series URL');}
 if(u.protocol!=='https:'||u.username||u.password||u.port||value.length>2000||!sites.includes(u.hostname))throw fail('Use an HTTPS series URL from a supported website');
 return u.href;
}
export function validateSelection(input) {
 const chapters=String(input.chapters||'');
 if(!/^(?:all|\d+(?:\.\d+)?(?:-\d+(?:\.\d+)?)?(?:,\d+(?:\.\d+)?(?:-\d+(?:\.\d+)?)?)*)$/.test(chapters)||chapters.length>200)throw fail('Choose chapters such as 1-10,12, or all');
 if(!['manga','comic'].includes(input.kind)||!['cbz','pdf','epub'].includes(input.format))throw fail('Choose Manga or Comics and a supported file format');
 return chapters;
}
async function publicHost(url) {
 const answers=await lookup(new URL(url).hostname,{all:true});
 // Only globally routable IPv4 destinations. Avoid private/local destinations.
 if(!answers.length||answers.some(({address})=>isIP(address)===4?/^(?:0|10|127|169\.254|172\.(?:1[6-9]|2\d|3[01])|192\.168|100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])|198\.(?:18|19)|22[4-9]|23\d|24\d|25\d)\./.test(address):!/^2[0-9a-f]{3}:/i.test(address)))throw fail('Website resolves to a non-public address');
}
export function createReadingDownloader({env,db,spawnImpl=spawn,storageProvider=getStorageReport,validateHost=publicHost}) {
 const binary=env.MANGA_DOWNLOADER_BIN||'';
 db.exec('CREATE TABLE IF NOT EXISTS reading_downloads (id TEXT PRIMARY KEY, payload TEXT NOT NULL)');
 for(const row of db.prepare('SELECT * FROM reading_downloads').all()){const j=JSON.parse(row.payload);if(j.status==='downloading'){j.status='interrupted';j.message='Server restarted. Start this download again.';db.prepare('UPDATE reading_downloads SET payload=? WHERE id=?').run(JSON.stringify(j),j.id);}}
 const previews=new Map();let active=null,listing=false,currentChild=null;
 const persist=j=>db.prepare('INSERT OR REPLACE INTO reading_downloads VALUES (?,?)').run(j.id,JSON.stringify(j));
 async function configured(){if(!binary)return false;try{await access(binary);return true}catch{return false}}
 function run(args,onLine,timeout) {
  return new Promise((resolve,reject)=>{
   const child=spawnImpl(binary,args,{stdio:['ignore','pipe','pipe'],env:{PATH:process.env.PATH,HOME:env.MANGA_DOWNLOADER_HOME||process.env.HOME,LANG:'C.UTF-8',NO_COLOR:'1'}});
   currentChild=child;
   let output='',tooLarge=false;
   const timer=setTimeout(()=>{child.kill('SIGKILL');reject(fail('Downloader timed out. Try fewer chapters or another source.',504));},timeout);
   if(active)active.child=child;
   child.stdout.on('data',chunk=>{output+=chunk;if(output.length>4*1024*1024){tooLarge=true;child.kill('SIGKILL')}onLine?.(String(chunk));});
   child.stderr.on('data',chunk=>{onLine?.(String(chunk));});
   child.on('error',()=>{clearTimeout(timer);reject(fail('Downloader could not start',503))});
   child.on('close',code=>{if(currentChild===child)currentChild=null;clearTimeout(timer);if(code!==0||tooLarge)reject(fail('Source could not be downloaded. It may be unavailable, unsupported, or require browser verification.',502));else resolve(output)});
  });
 }
 async function preview(input,userId) {
  if(!await configured())throw fail('Downloader is not configured',503);
  if(active||listing)throw fail('Downloader is busy. Wait for the current task.',409);
  const url=validateSource(String(input.url||''));const language=String(input.language||'en');
  if(!/^(?:all|[a-z]{2}(?:-[a-zA-Z]{2,4})?)$/.test(language))throw fail('Choose a valid language code');
  listing=true;
  try {
   await validateHost(url);
   const data=JSON.parse(await run(['list','--json','--language',language,url],null,90000));
   if(!data.title||!Array.isArray(data.chapters)||data.chapters.length>20000)throw fail('Source returned an invalid chapter list',502);
   if(previews.size>=100)previews.delete(previews.keys().next().value);
   const id=randomUUID();previews.set(id,{url,language,title:String(data.title).slice(0,200),userId,expires:Date.now()+1800000});
   for(const [key,p] of previews)if(p.expires<Date.now())previews.delete(key);
   return {id,title:String(data.title).slice(0,200),chapters:data.chapters.map(c=>({number:c.number,title:String(c.title||'').slice(0,200),volume:c.volume,locked:!!c.locked})),volumes:data.volumes||''};
  }finally{listing=false}
 }
 async function queue(input,userId) {
  if(active||listing)throw fail('A download is already running',409);
  const p=previews.get(input.previewId);if(!p||p.userId!==userId||p.expires<Date.now())throw fail('Look up the series again before downloading');
  const chapters=validateSelection(input);listing=true;
  try {
  await validateHost(p.url);
  const storage=chooseStorage(storageProvider(env),input.kind,1024**3);
  const root=storage.savePath;if(await realpath(root)!==root)throw fail('Unsafe library folder');
  const slug=p.title.replace(/[^\p{L}\p{N}\s._-]/gu,'').replace(/^\.+/,'').trim().slice(0,100)||'Series';
  const hash=createHash('sha256').update(JSON.stringify([p.url,p.language,chapters,input.format])).digest('hex').slice(0,10);
  const target=path.join(root,slug+' - '+hash);
  try{await stat(target);throw fail('This selection is already downloaded',409)}catch(e){if(e.code!=='ENOENT')throw e}
  const stage=await mkdtemp(path.join(root,'.reading-download-'));
  const job={id:randomUUID(),title:p.title,status:'downloading',kind:input.kind,format:input.format,createdAt:Date.now(),message:'Downloading pages…'};
  active={job,child:null};persist(job);
  let checking=false;const diskTimer=setInterval(async()=>{if(checking)return;checking=true;try{const space=await statfs(root);if(Number(space.bavail)*Number(space.bsize)<1024**3)active?.child?.kill('SIGKILL')}catch{active?.child?.kill('SIGKILL')}finally{checking=false}},5000);diskTimer.unref();
  void (async()=>{
   try {
    await run(['--format',input.format,'--language',p.language,'--reading-direction',input.kind==='comic'?'ltr':'rtl','--concurrency','2','--concurrency-pages','3','--retry','1','--output-dir',stage,'--filename-template','{{.Series}} Chapter {{pad .Number 4}}',p.url,chapters],()=>{},3600000);
    const entries=await readdir(stage,{withFileTypes:true});const archives=entries.filter(e=>e.isFile()&&/\.(cbz|pdf|epub)$/i.test(e.name));
    if(!archives.length)throw fail('No readable files were downloaded. The selected chapters may be locked or unavailable.');
    for(const entry of entries)if(!archives.includes(entry))await rm(path.join(stage,entry.name),{recursive:true,force:true});
    await rename(stage,target);job.status='complete';job.message=`${archives.length} files added to your library`;
   }catch(e){job.status='failed';job.message=e.status?e.message:'Download failed. Try another source or a smaller selection.';await rm(stage,{recursive:true,force:true}).catch(()=>{});}
   finally{clearInterval(diskTimer);persist(job);active=null;}
  })();
  return job;
  } finally { listing=false; }
 }
 return {preview,queue,async status(){return {configured:await configured(),busy:!!active||listing,jobs:db.prepare('SELECT payload FROM reading_downloads ORDER BY rowid DESC LIMIT 10').all().map(r=>JSON.parse(r.payload))}},close(){currentChild?.kill('SIGKILL')}};
}
