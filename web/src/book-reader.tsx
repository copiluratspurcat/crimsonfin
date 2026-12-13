import { saveProgress, syncProgress, localProgress } from './reading-progress';
import { useEffect, useRef, useState } from 'react';
import { openReadingFile } from './book-engine.js';
import type { ReadingItem } from './books';
type TOC = { label: string; href: string; subitems?: TOC[] };
type View = HTMLElement & { isFixedLayout?: boolean; book?: { toc?: TOC[]; destroy?: () => void }; renderer?: HTMLElement & { setStyles?: (css: string) => void }; open: (book: unknown) => Promise<void>; init: (options: { lastLocation?: string; showTextStart?: boolean }) => Promise<void>; close: () => void; goLeft: () => Promise<void>; goRight: () => Promise<void>; goTo: (href: string) => Promise<void>; goToFraction: (n: number) => Promise<void> };
function LegacyReader({ item, userId, onClose }: { item: ReadingItem; userId: string; onClose: () => void }) {
  const host = useRef<HTMLDivElement>(null), viewRef = useRef<View | null>(null);
  const closeRef = useRef(onClose); closeRef.current = onClose;
  const [loading, setLoading] = useState(true), [error, setError] = useState('');
  const [openingStatus, setOpeningStatus] = useState('Opening book…');
  const [toc, setToc] = useState<TOC[]>([]), [fraction, setFraction] = useState(0);
  const [fixed, setFixed] = useState(false), [zoom, setZoom] = useState(1);
  const [font, setFont] = useState(20), [dark, setDark] = useState(false), [rtl, setRtl] = useState(false);
  const [focus, setFocus] = useState(false);
  const key = `crimsonfin.reading.${userId}.${item.id}`;
  const action = (fn: (v: View) => Promise<void>) => { const v = viewRef.current; if (v) void fn(v).catch(() => setError('Could not open this page. Try another chapter.')); };
  useEffect(() => {
    const abort = new AbortController(); let disposed = false; let ready = false; let turning = false;
    let deadline: ReturnType<typeof setTimeout>;
    const timed = <T,>(work: Promise<T>, ms: number, message: string): Promise<T> => new Promise((resolve, reject) => {
      deadline = setTimeout(() => { reject(new Error(message)); abort.abort(); }, ms);
      work.then(resolve, reject).finally(() => clearTimeout(deadline));
    });
    const previousFocus = document.activeElement as HTMLElement | null;
    const oldOverflow = document.body.style.overflow; document.body.style.overflow = 'hidden';
    const view = document.createElement('foliate-view') as View; viewRef.current = view; host.current!.append(view);
    view.addEventListener('relocate', event => { const detail = (event as CustomEvent).detail; setFraction(Number(detail.fraction) || 0); if (detail.cfi) { if(ready)void saveProgress(userId,item.id,{location:detail.cfi,fraction:Number(detail.fraction)||0,label:detail.pageItem?.label||detail.tocItem?.label||'',updatedAt:Date.now()}).catch(e=>window.dispatchEvent(new CustomEvent('reading-sync-error',{detail:e.message}))); try { localStorage.setItem(key, detail.cfi); localStorage.setItem(key + ".progress", JSON.stringify({ fraction: Number(detail.fraction) || 0, label: detail.pageItem?.label || detail.tocItem?.label || "", updatedAt: Date.now() })); } catch { /* private browsing */ } } });
    const keyboard = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); closeRef.current(); return; }
      if ((e.target as HTMLElement)?.closest?.('input,select,textarea,[contenteditable=true]')) return;
      if (!ready || e.altKey || e.ctrlKey || e.metaKey || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')) return;
      e.preventDefault(); e.stopPropagation();
      if (turning) return; turning = true;
      void (e.key === 'ArrowLeft' ? view.goLeft() : view.goRight()).catch(() => setError('Could not open this page.')).finally(() => { turning = false; });
    };
    document.addEventListener('keydown', keyboard, true);
    view.addEventListener('load', event => { const doc = (event as CustomEvent).detail.doc as Document; doc.addEventListener('keydown', keyboard, true); });
    void (async () => {
      try {
        if (item.sizeBytes > 512 * 1024 ** 2) throw new Error('This file is larger than the reader’s 512 MB limit. Choose a smaller volume.');
        if (item.format === 'pdf') {
          setOpeningStatus('Loading PDF pages…');
          await import('./book-engine.js');
          const { makeCachedPDF } = await import('./vendor/foliate/pdf.js');
          await timed((async () => { const book = await makeCachedPDF({name:item.title,url:'/api/reading/'+item.id+'/pages'}, abort.signal); if (!disposed) await view.open(book); })(), 60000, 'PDF opening timed out');
        } else if (item.format === 'cbr') {
          setOpeningStatus('Preparing comic on server…');
          const base = '/api/reading/' + item.id + '/comic';
          const response = await timed(fetch(base, { signal: abort.signal }), 60000, 'Comic preparation timed out');
          if (!response.ok) throw new Error(`Comic preparation failed (HTTP ${response.status})`);
          const pages: {name:string; size:number; index:number}[] = await response.json();
          const map = new Map(pages.map(p => [p.name,p]));
          const { makeComicBook } = await import('./vendor/foliate/comic-book.js');
          await timed(view.open(makeComicBook({ entries: pages.map(p => ({filename:p.name})), loadBlob: async (name:string) => { const r = await fetch(base + '/' + map.get(name)!.index, {signal:abort.signal}); if (!r.ok) throw new Error('Page download failed'); return r.blob(); }, getSize: (name:string) => map.get(name)?.size || 0 }, {name:item.title})), 60000, 'Comic opening timed out');
        } else {
        setOpeningStatus('Downloading book…');
        const chunks: BlobPart[] = [];
        const chunkSize = 1024 * 1024;
        for (let start = 0; start < item.sizeBytes; start += chunkSize) {
          const end = Math.min(item.sizeBytes - 1, start + chunkSize - 1);
          let bytes: ArrayBuffer | undefined;
          for (let attempt = 0; attempt < 3; attempt++) {
            if (disposed || abort.signal.aborted) return;
            const part = new AbortController();
            const timer = setTimeout(() => part.abort(), 45000);
            const cancel = () => part.abort(); abort.signal.addEventListener('abort', cancel, { once: true });
            try {
              const res = await fetch('/api/reading/' + item.id + '/file', { signal: part.signal, headers: { Range: `bytes=${start}-${end}` } });
              if (res.status === 200 && start === 0) { bytes = await res.arrayBuffer(); if (bytes.byteLength !== item.sizeBytes) throw new Error('Incomplete book download'); break; }
              if (res.status !== 206) throw new Error(`Book download failed (HTTP ${res.status})`);
              bytes = await res.arrayBuffer(); if (bytes.byteLength !== end - start + 1) throw new Error('Incomplete book segment'); break;
            } catch (e) { bytes = undefined; if (attempt === 2) throw new Error(`Book download failed at ${Math.round(start / item.sizeBytes * 100)}%. ${e instanceof Error ? e.message : ''}`); }
            finally { clearTimeout(timer); abort.signal.removeEventListener('abort', cancel); }
          }
          if (!bytes) throw new Error('Book download failed');
          chunks.push(bytes); setOpeningStatus(`Downloading book… ${Math.min(100, Math.round((start + bytes.byteLength) / item.sizeBytes * 100))}%`);
          if (start === 0 && bytes.byteLength === item.sizeBytes) break;
        }
        const file = new File(chunks, `${item.id}.${item.format}`);
        setOpeningStatus('Preparing pages…');
        if (disposed) return;
        await timed(openReadingFile(view, file), 60000, 'The reader could not prepare the pages in time.');
        }
        if (disposed) { view.close(); view.book?.destroy?.(); return; }
        const flatten = (entries: TOC[], depth = 0): TOC[] => entries.flatMap(t => [{ label: '— '.repeat(depth) + t.label, href: t.href }, ...flatten(t.subitems || [], depth + 1)]);
        setToc(flatten(view.book?.toc || []));
        setFixed(!!view.isFixedLayout);
        view.renderer?.setStyles?.('html { font-size: 20px !important; color: #24211e; background: #f5f0e5; } body { line-height: 1.65; }');
        let lastLocation; try { lastLocation = localStorage.getItem(key) || undefined; } catch { /* optional */ }
        await timed(view.init({ lastLocation, showTextStart: !lastLocation }), 30000, 'The first page did not render. Please reopen the book.');
        ready = true; setLoading(false);const initial=localProgress(userId,item.id);if(initial)void saveProgress(userId,item.id,initial).catch(e=>window.dispatchEvent(new CustomEvent('reading-sync-error',{detail:e.message})));
      } catch (e) { if (!disposed) { setError(e instanceof Error ? e.message : 'This book could not be opened. It may be encrypted or damaged.'); setLoading(false); } }
    })();
    return () => { disposed = true; clearTimeout(deadline); abort.abort(); document.removeEventListener('keydown', keyboard, true); view.close(); view.book?.destroy?.(); view.remove(); viewRef.current = null; document.body.style.overflow = oldOverflow; previousFocus?.focus(); };
  }, [item.id, userId]);
  useEffect(() => { viewRef.current?.renderer?.setStyles?.(`html { font-size: ${font}px !important; color: ${dark ? '#eee5d6' : '#24211e'} !important; background: ${dark ? '#201d22' : '#f5f0e5'} !important; } body { line-height: 1.65; color: inherit !important; background: transparent !important; }`); }, [font, dark, loading]);
  useEffect(() => { if (fixed) viewRef.current?.renderer?.setAttribute("zoom", `fit-page:${zoom}`); }, [fixed, zoom, loading]);
  return <section className={`book-reader${focus ? " reader-focus" : ""}`} role="dialog" aria-modal="true" aria-label={`Reading ${item.title}`} onKeyDown={e => {
      if (e.key !== 'Tab') return;
      const controls = Array.from(e.currentTarget.querySelectorAll<HTMLElement>('button:not(:disabled), select:not(:disabled), input:not(:disabled)'));
      const first = controls[0], last = controls[controls.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last?.focus(); }
      if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first?.focus(); }
    }}>
    <header className="reader-toolbar"><button autoFocus onClick={onClose}>Close reader</button><strong>{item.title}</strong>
      <select aria-label="Chapter or page" defaultValue="" disabled={loading} onChange={e => action(v => v.goTo(e.target.value))}><option value="" disabled>Chapters / pages</option>{toc.map((t,i) => <option key={i} value={t.href}>{t.label}</option>)}</select>
      <button aria-label={fixed ? "Zoom out" : "Decrease font size"} onClick={() => fixed ? setZoom(n => Math.max(0.5, n - 0.25)) : setFont(n => Math.max(12, n - 2))}>{fixed ? "−" : "A−"}</button><button aria-label={fixed ? "Zoom in" : "Increase font size"} onClick={() => fixed ? setZoom(n => Math.min(4, n + 0.25)) : setFont(n => Math.min(40, n + 2))}>{fixed ? "+" : "A+"}</button>
      {fixed && <button onClick={() => setZoom(1)} aria-label="Reset page zoom">{Math.round(zoom * 100)}%</button>}
      <button className="reader-focus-toggle" aria-pressed={focus} onClick={() => setFocus(v => !v)}>Focus</button>
      <button aria-pressed={dark} onClick={() => setDark(d => !d)}>Night</button>
      {(item.kind === 'manga' || item.kind === 'comic') && <button aria-pressed={rtl} onClick={() => setRtl(r => !r)}>Right to left</button>}
    </header>
    {error && <p className="reader-error" role="alert">{error}</p>}
    <div className={`reader-body${(dark || focus) ? fixed ? " reader-night-pages" : " reader-night-text" : ""}`} ref={host}>{loading && <p className="reader-loading" role="status">{openingStatus}</p>}</div>
    <footer className="reader-footer"><button disabled={loading} onClick={() => action(v => rtl ? v.goRight() : v.goLeft())}>Previous</button><input type="range" min={0} max={1000} value={Math.round(fraction * 1000)} disabled={loading} aria-label="Reading progress" onChange={e => action(v => v.goToFraction(Number(e.target.value) / 1000))} /><span>{Math.round(fraction * 100)}%</span><button disabled={loading} onClick={() => action(v => rtl ? v.goLeft() : v.goRight())}>Next</button></footer>
  </section>;
}

function ReadyBookReader(props: {item: ReadingItem; userId:string; onClose:()=>void}) {
 return props.item.format === 'pdf' ? <ImageReader key={props.item.id} {...props}/> : <LegacyReader {...props}/>;
}
function ImageReader({item,userId,onClose}: {item:ReadingItem;userId:string;onClose:()=>void}) {
 const key = `crimsonfin.reading.${userId}.${item.id}`;
 const base = '/api/reading/'+item.id+'/pages';
 const [count,setCount]=useState(0), [page,setPage]=useState(0), [error,setError]=useState(''), [loaded,setLoaded]=useState(false), [attempt,setAttempt]=useState(0);
 const [dark,setDark]=useState(false), [focus,setFocus]=useState(false), [rtl,setRtl]=useState(false), [zoom,setZoom]=useState(1);
 useEffect(()=>{const a=new AbortController();const t=setTimeout(()=>a.abort(),15000);setError('');fetch(base,{signal:a.signal}).then(r=>{if(!r.ok)throw Error('HTTP '+r.status);return r.json()}).then(m=>{if(!Number.isInteger(m.count)||m.count<1||m.count>10000)throw Error('Invalid page count');let n=0;try{const saved=JSON.parse(localStorage.getItem(key+'.progress')||'{}');n=Number.isInteger(saved.page)?saved.page:Math.round((Number(saved.fraction)||0)*Math.max(0,m.count-1));}catch{}setPage(Math.max(0,Math.min(m.count-1,n)));setCount(m.count)}).catch(e=>{if(!a.signal.aborted)setError(String(e));else setError('Page list timed out. Retry.');}).finally(()=>clearTimeout(t));return()=>{clearTimeout(t);a.abort()}},[base,key,attempt]);
 const go=(n:number)=>{const next=Math.max(0,Math.min(count-1,n));if(next!==page){setLoaded(false);setError('');setPage(next)}};
 useEffect(()=>{if(!count||!loaded)return;void saveProgress(userId,item.id,{location:'page:'+page,page,fraction:(page+1)/count,label:'Page '+(page+1),updatedAt:Date.now()}).catch(e=>window.dispatchEvent(new CustomEvent('reading-sync-error',{detail:e.message})));try{localStorage.setItem(key,'page:'+page);localStorage.setItem(key+'.progress',JSON.stringify({page,fraction:(page+1)/count,label:'Page '+(page+1),updatedAt:Date.now()}))}catch{};const imgs=[page+1,page+2,page+3].filter(n=>n<count).map(n=>{const i=new Image();i.src=base+'/'+n;return i});return()=>{imgs.length=0}},[page,count,loaded,base,key]);
 useEffect(()=>{const f=(e:KeyboardEvent)=>{if(e.key==='Escape'){onClose();return}if((e.target as HTMLElement)?.closest('input,select,textarea'))return;if(count&&(e.key==='ArrowLeft'||e.key==='ArrowRight')){e.preventDefault();go(page+((e.key==='ArrowRight')!==rtl?1:-1))}};document.addEventListener('keydown',f);return()=>document.removeEventListener('keydown',f)},[page,count,rtl,onClose]);
 useEffect(()=>{if(!count||loaded||error)return;const t=setTimeout(()=>setError('Page image timed out. Retry.'),20000);return()=>clearTimeout(t)},[page,count,loaded,error,attempt]);
 return <section className={'book-reader'+(focus?' reader-focus':'')} role="dialog" aria-modal="true"><header className="reader-toolbar"><button onClick={onClose}>Close reader</button><strong>{item.title}</strong><select aria-label="Chapter or page" value={page} disabled={!count} onChange={e=>go(Number(e.target.value))}>{Array.from({length:count},(_,i)=><option key={i} value={i}>Page {i+1}</option>)}</select><button onClick={()=>setZoom(z=>Math.max(.5,z-.25))}>−</button><button onClick={()=>setZoom(z=>Math.min(4,z+.25))}>+</button><button onClick={()=>setZoom(1)}>{Math.round(zoom*100)}%</button><button className="reader-focus-toggle" aria-pressed={focus} onClick={()=>setFocus(v=>!v)}>Focus</button><button aria-pressed={dark} onClick={()=>setDark(v=>!v)}>Night</button><button aria-pressed={rtl} onClick={()=>setRtl(v=>!v)}>Right to left</button></header><div className={'reader-body'+(dark||focus?' reader-night-pages':'')} style={{overflow:'auto',display:'flex',justifyContent:'center',alignItems:zoom>1?'flex-start':'center'}}>{!loaded&&!error&&<p className="reader-loading" role="status">{count?'Loading page…':'Opening page list…'}</p>}{error&&<div className="reader-error" style={{position:'absolute',zIndex:2,background:'#fff'}}>{error} <button onClick={()=>{setError('');setLoaded(false);setAttempt(a=>a+1)}}>Retry</button></div>}{count>0&&<img key={page+':'+attempt} src={base+'/'+page} alt={'Page '+(page+1)} onLoad={()=>{setLoaded(true);setError('')}} onError={()=>setError('Page image could not load.')} style={{display:'block',width:zoom>1?zoom*100+'%':'auto',height:zoom>1?'auto':zoom*100+'%',maxWidth:zoom>1?'none':'100%',objectFit:'contain',visibility:loaded?'visible':'hidden'}}/>}</div><footer className="reader-footer"><button disabled={!count||page===0} onClick={()=>go(page-1)}>Previous</button><input aria-label="Reading progress" type="range" min={0} max={Math.max(0,count-1)} value={page} disabled={!count} onChange={e=>go(Number(e.target.value))}/><span>{count?page+1:0} / {count}</span><button disabled={!count||page>=count-1} onClick={()=>go(page+1)}>Next</button></footer></section>;
}

export function BookReader(props: {item:ReadingItem;userId:string;onClose:()=>void}) {
 const [ready,setReady]=useState(false),[error,setError]=useState('');
 useEffect(()=>{let active=true;void syncProgress(props.userId,[props.item.id]).then(()=>{if(active)setReady(true)}).catch(e=>{if(active)setError(e.message)});const failed=(e:Event)=>setError((e as CustomEvent).detail);window.addEventListener('reading-sync-error',failed);return()=>{active=false;window.removeEventListener('reading-sync-error',failed)}},[props.userId,props.item.id]);
 if(!ready)return <section className="book-reader"><button onClick={props.onClose}>Close reader</button><p role={error?'alert':'status'}>{error||'Loading account reading position…'}</p></section>;
 return <>{error&&<p role="alert" style={{position:'fixed',bottom:60,left:20,zIndex:400,background:'#501b24',padding:12,color:'white'}}>{error}</p>}<ReadyBookReader {...props}/></>;
}
