import { ReadingDownloader } from './reading-downloader';
import { syncProgress } from './reading-progress';
import { MediaTypeSelect } from './media-type';
import { lazy, Suspense, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BookOpen, Search, RefreshCw } from 'lucide-react';
import { api, type Account, type Release } from './lib';
import { PageHead, Empty } from './ui';
import { FileListRelease } from './filelist-release';
import { bestSeedCount } from './filelist-presentation';
const Reader = lazy(() => import('./book-reader').then(m => ({ default: m.BookReader })));
export type ReadingItem = { id: string; title: string; kind: 'book' | 'comic' | 'manga'; format: string; sizeBytes: number; addedAt: number; seriesTitle?: string; seriesOrder?: number };
const labels = { book: 'Books', comic: 'Comics', manga: 'Manga' };
function BookCover({ item }: { item: ReadingItem }) {
  const [failed, setFailed] = useState(false);
  return <span className={`reading-cover ${item.kind}`}>{failed ? <><BookOpen aria-hidden /><span>{item.format.toUpperCase()}</span></> : <img loading="lazy" src={`/api/reading/${item.id}/cover`} alt="" onError={() => setFailed(true)} />}</span>;
}
export function BooksPage({ user }: { user: Account }) {
  const qc = useQueryClient();
  const [kind, setKind] = useState<ReadingItem['kind']>('book');
  const [expanded, setExpanded] = useState<string | null>(null);
  const [filter, setFilter] = useState('');
  const [search, setSearch] = useState('');
  const [committed, setCommitted] = useState('');
  const [reading, setReading] = useState<ReadingItem | null>(null);
  const library = useQuery({ queryKey: ['reading'], queryFn: () => api<{ items: ReadingItem[]; configured: boolean; truncated: boolean }>('/api/reading'), refetchInterval: 15000 });
  const catalog = useQuery({ queryKey: ['reading-search', committed, kind], enabled: committed.length >= 2, retry: false,
    queryFn: () => api<{ configured: boolean; source: string; results: Release[] }>('/api/filelist/search?kind=' + kind + '&q=' + encodeURIComponent(committed)) });
  const queue = useMutation({ mutationFn: (id: string) => api<{ drive: string }>('/api/admin/filelist/queue/' + id, { method: 'POST', body: JSON.stringify({ kind }) }),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ['downloadManager'] }); void library.refetch(); } });
  const progress = useQuery({ queryKey: ['downloadManager'], enabled: user.isAdmin, refetchInterval: 15000,
    queryFn: () => api<{ downloads: { hash: string; name: string; progress: number; folder: string }[] }>('/api/admin/downloads') });
  const visible = library.data?.items.filter(i => i.kind === kind && i.title.toLowerCase().includes(filter.toLowerCase())) || [];
  const groups = new Map<string,ReadingItem[]>();
  for(const item of visible){const key=(item.seriesTitle||item.title).toLocaleLowerCase();groups.set(key,[...(groups.get(key)||[]),item]);}
  for(const items of groups.values())items.sort((a,b)=>(a.seriesOrder||0)-(b.seriesOrder||0)||a.title.localeCompare(b.title,undefined,{numeric:true}));
  const progressState = useQuery({queryKey:['reading-progress',user.id],enabled:!!library.data,queryFn:()=>syncProgress(user.id,(library.data?.items||[]).map(i=>i.id)),refetchInterval:15000});
  const resume = (library.data?.items || []).flatMap(item => {
    const saved=progressState.data?.[item.id];
    return saved ? [{ item, fraction:saved.fraction, label:saved.label, updatedAt:saved.updatedAt }] : [];
  }).sort((a,b) => b.updatedAt - a.updatedAt).filter((entry,index,all)=>all.findIndex(other=>other.item.kind===entry.item.kind&&(other.item.seriesTitle||other.item.title)===(entry.item.seriesTitle||entry.item.title))===index);
  return <div className="page books-page">
    <PageHead title="Books, comics & manga" meta="Your reading library. Open a title and pick up where you left off." />
    {progressState.error && <p role="alert" className="error">{progressState.error.message}</p>}
    {resume.length > 0 && <section className="stack" aria-label="Continue reading"><h2>Continue reading</h2><div className="reading-resume">{resume.map(({item, fraction, label}) => <button className="reading-card" key={item.id} onClick={() => setReading(item)}><BookCover item={item}/><strong>{item.title}</strong><small>{label ? `${label} · ` : ''}{fraction === null ? 'Resume reading' : `${Math.round(fraction * 100)}% read`}</small>{fraction !== null && <progress max={1} value={fraction} aria-label="Reading progress"/>}</button>)}</div></section>}
    <div className="segmented" role="tablist" aria-label="Reading library">
      {Object.entries(labels).map(([k, label]) => <button key={k} role="tab" aria-selected={kind === k} className={kind === k ? 'active' : ''} onClick={() => { setKind(k as ReadingItem['kind']); queue.reset(); }}>{label}</button>)}
    </div>
    <div className="reading-layout">
      <section aria-label={labels[kind]} className="stack">
        <div className="inline-form"><input aria-label="Filter reading library" placeholder={`Search your ${labels[kind].toLowerCase()}…`} value={filter} onChange={e => setFilter(e.target.value)} /><button className="btn" aria-label="Refresh reading library" onClick={() => void library.refetch()}><RefreshCw aria-hidden /></button></div>
        {library.error && <p className="error" role="alert">{library.error.message}</p>}
        {library.isPending ? <Empty>Loading your library…</Empty> : !library.data?.configured ? <Empty>The reading library is not configured yet.</Empty> : visible.length ? <div className="reading-grid">{[...groups].map(([group,items]) => items.length===1 ? <button className="reading-card" data-format={items[0].format} key={group} onClick={()=>setReading(items[0])}><BookCover item={items[0]}/><strong>{items[0].title}</strong><small>Read now · {(items[0].sizeBytes/1024/1024).toFixed(1)} MB</small></button> : <div className="reading-series" key={group}><button className="reading-card" aria-expanded={expanded===group} onClick={()=>setExpanded(expanded===group?null:group)}><BookCover item={items[0]}/><strong>{items[0].seriesTitle||items[0].title}</strong><small>{items.length} volumes / chapters · {expanded===group?'Hide':'Choose volume'}</small></button>{expanded===group&&<div className="reading-volume-list">{items.map(item=><button key={item.id} className="btn small" onClick={()=>setReading(item)}>{item.title}{progressState.data?.[item.id] ? ` · ${Math.round(progressState.data[item.id].fraction*100)}% read` : ''}</button>)}</div>}</div>)}</div> : <Empty>{filter ? 'No matching titles in your library.' : `No ${labels[kind].toLowerCase()} yet. Completed downloads appear here automatically.`}</Empty>}
        {library.data?.truncated && <p className="muted">This library exceeds the scan limit. Ask an administrator to split large collections into smaller libraries.</p>}
      </section>
      <aside className="panel stack">
        <h2>Find something to read</h2><small>Catalog cover artwork from <a href="https://openlibrary.org" target="_blank" rel="noreferrer">Open Library</a>; existing embedded artwork is used when available. No AI-generated covers.</small>
        <ReadingDownloader user={user} onComplete={()=>void library.refetch()}/>
        <p className="muted">Look up titles in FileList’s Books and Docs categories. Availability depends on the tracker.</p>
        <MediaTypeSelect readingOnly value={kind} onChange={value => { setKind(value as ReadingItem['kind']); queue.reset(); }} label="Search for" />
        <p className="muted">FileList groups books, comics and manga together; search by title. This selection also chooses the destination library.</p>
        <form className="inline-form" onSubmit={e => { e.preventDefault(); setCommitted(search.trim()); queue.reset(); }}><input aria-label="Search FileList books" placeholder="Title, author, comic or manga…" minLength={2} maxLength={100} required value={search} onChange={e => setSearch(e.target.value)} /><button className="btn" aria-label="Search reading releases"><Search aria-hidden /></button></form>
        {catalog.isFetching && <p role="status">Searching FileList…</p>}
        {catalog.error && <p className="error" role="alert">{catalog.error.message}</p>}
        {catalog.data && (!catalog.data.configured ? <Empty>FileList is not configured. An administrator can connect it in Settings.</Empty> : !catalog.data.results.length ? <Empty>No matching reading releases. Try the author, series name or another spelling.</Empty> : <ul className="release-list">{catalog.data.results.map(r => <li className="release" key={r.id}><FileListRelease release={r} best={bestSeedCount(catalog.data.results)} />{user.isAdmin && catalog.data.source === 'api' && r.downloadable && <button className="btn small" disabled={queue.isPending} onClick={() => queue.mutate(r.id)}>Add to {labels[kind]}</button>}</li>)}</ul>)}
        {!user.isAdmin && <p className="muted">Ask an administrator to add the release you choose.</p>}
        {queue.isSuccess && <p className="success" role="status">Queued on {queue.data.drive}. It will appear in the library once downloaded.</p>}
        {queue.error && <p className="error" role="alert">{queue.error.message}</p>}
        <p className="muted">Read EPUB, PDF, CBZ, CBR, MOBI and AZW3 inside CrimsonFin. Encrypted or DRM-protected books are not supported.</p>
        {user.isAdmin && progress.data?.downloads.filter(d => /\/(Books|Comics|Manga)(\/|$)/i.test(d.folder)).map(d => <div key={d.hash}><strong>{d.name}</strong><progress max={100} value={d.progress} aria-label={d.name} /><small>{d.progress}% downloaded</small></div>)}
      </aside>
    </div>
    {reading && <Suspense fallback={<div className="book-reader" role="status">Opening reader…<button className="btn" onClick={() => setReading(null)}>Close</button></div>}><Reader item={reading} userId={user.id} onClose={() => {setReading(null);void qc.invalidateQueries({queryKey:['reading-progress',user.id]});}} /></Suspense>}
  </div>;
}
