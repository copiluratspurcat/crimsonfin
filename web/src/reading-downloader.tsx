import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { api, type Account } from './lib';
type Preview={id:string;title:string;chapters:{number:number;title:string;volume?:number;locked:boolean}[]};
type Job={id:string;title:string;status:string;message:string};
export function ReadingDownloader({user,onComplete}:{user:Account;onComplete:()=>void}) {
 const [url,setUrl]=useState(''),[language,setLanguage]=useState('en'),[chapters,setChapters]=useState('all');
 const [kind,setKind]=useState('manga'),[format,setFormat]=useState('cbz');
 const status=useQuery({queryKey:['reading-downloader'],enabled:user.isAdmin,refetchInterval:5000,queryFn:()=>api<{configured:boolean;busy:boolean;jobs:Job[]}>('/api/admin/reading-downloader')});
 const preview=useMutation({mutationFn:()=>api<Preview>('/api/admin/reading-downloader/preview',{method:'POST',body:JSON.stringify({url,language})})});
 const queue=useMutation({mutationFn:()=>api<Job>('/api/admin/reading-downloader/queue',{method:'POST',body:JSON.stringify({previewId:preview.data?.id,chapters,kind,format})}),onSuccess:()=>{void status.refetch();onComplete()}});
 if(!user.isAdmin)return <p className="muted">An administrator can import manga and comics from a supported website into this library.</p>;
 const busy=status.data?.busy||preview.isPending||queue.isPending;
 return <section className="stack" aria-label="Manga and comic downloader"><h3>Download from a website</h3>
 <p className="muted">Paste a series URL from a <a href="https://github.com/elboletaire/manga-downloader#supported-sites" target="_blank" rel="noreferrer">supported site</a>. Manga and image-based comics are supported. For prose books, use FileList below.</p>
 {status.data&&!status.data.configured&&<p role="alert">The downloader is not configured on this server.</p>}
 <form className="stack" onSubmit={e=>{e.preventDefault();queue.reset();preview.mutate()}}>
 <label className="field">Series URL<input aria-label="Series URL" type="url" required value={url} placeholder="https://…" onChange={e=>{setUrl(e.target.value);preview.reset();queue.reset()}}/></label>
 <label className="field">Language<input aria-label="Download language" value={language} maxLength={8} onChange={e=>{setLanguage(e.target.value);preview.reset()}} placeholder="en"/></label>
 <button className="btn" disabled={busy||!status.data?.configured}>{preview.isPending?'Looking up chapters…':'Look up chapters'}</button></form>
 {preview.error&&<p role="alert" className="error">{preview.error.message}</p>}
 {preview.data&&<><strong>{preview.data.title}</strong><small>{preview.data.chapters.length} chapters · {preview.data.chapters.filter(c=>c.locked).length} locked</small>
 <details><summary>View chapters</summary><div style={{maxHeight:220,overflow:'auto'}}>{preview.data.chapters.map((c,i)=><div key={i}>{c.number} · {c.title}{c.locked?' (locked)':''}</div>)}</div></details>
 <label className="field">Chapters<input aria-label="Chapters to download" value={chapters} onChange={e=>setChapters(e.target.value)} placeholder="1-10,12 or all"/></label>
 <label className="field">Save to<select aria-label="Download shelf" value={kind} onChange={e=>setKind(e.target.value)}><option value="manga">Manga</option><option value="comic">Comics</option></select></label>
 <label className="field">File format<select aria-label="Download format" value={format} onChange={e=>setFormat(e.target.value)}><option value="cbz">CBZ</option><option value="pdf">PDF</option><option value="epub">EPUB</option></select></label>
 <button className="btn" disabled={busy} onClick={()=>queue.mutate()}>Download selected chapters</button></>}
 {queue.error&&<p role="alert" className="error">{queue.error.message}</p>}
 {status.error&&<p role="alert" className="error">{status.error.message}</p>}
 {status.data?.jobs.map(j=><div key={j.id}><strong>{j.title}</strong><p role="status">{j.status}: {j.message}</p></div>)}
 <small>Powered by <a href="https://github.com/elboletaire/manga-downloader" target="_blank" rel="noreferrer">Manga Downloader</a>. Completed files appear automatically. Locked chapters are skipped.</small>
 </section>;
}
