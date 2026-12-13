export type ReadingProgress = { location: string; fraction: number; label: string; page?: number; updatedAt: number };
export const readingKey = (user: string, id: string) => `crimsonfin.reading.${user}.${id}`;
export function localProgress(user: string, id: string): ReadingProgress | null {
  try { const key=readingKey(user,id), location=localStorage.getItem(key); if(!location)return null;
    const p=JSON.parse(localStorage.getItem(key+'.progress')||'{}');return {...p,fraction:Number(p.fraction)||0,label:String(p.label||''),updatedAt:Number(p.updatedAt)||0,location}; } catch { return null; }
}
function cache(user: string,id: string,p: ReadingProgress) {
  try { const key=readingKey(user,id);localStorage.setItem(key,p.location);localStorage.setItem(key+'.progress',JSON.stringify(p)); } catch {}
}
async function sendProgress(user: string,id: string,p: ReadingProgress, migrate=false) {
  if(!migrate)cache(user,id,p);
  const r=await fetch('/api/reading/progress/'+id,{method:'PUT',keepalive:true,headers:{'Content-Type':'application/json'},body:JSON.stringify({...p,migrate})});
  if(!r.ok)throw Error('Reading progress could not sync. Keep this device open and retry.');
  const result=await r.json();cache(user,id,result);return result as ReadingProgress;
}
const pending = new Map<string,Promise<ReadingProgress>>();
export function saveProgress(user: string,id: string,p: ReadingProgress,migrate=false) {
 const key=user+':'+id;
 const work=(pending.get(key)||Promise.resolve()).catch(()=>{}).then(()=>sendProgress(user,id,p,migrate));
 pending.set(key,work);void work.finally(()=>{if(pending.get(key)===work)pending.delete(key)}).catch(()=>{});return work;
}
export async function syncProgress(user: string,ids: string[]) {
  const r=await fetch('/api/reading/progress');if(!r.ok)throw Error('Could not load your saved reading progress.');
  const result=await r.json() as Record<string,ReadingProgress>;
  for(const id of ids) {
    if(result[id])cache(user,id,result[id]);
    else {const local=localProgress(user,id);if(local)result[id]=await saveProgress(user,id,local,true);}
  }
  return result;
}
