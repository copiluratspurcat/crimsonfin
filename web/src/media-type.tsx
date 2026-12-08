export type MediaKind = 'movie' | 'series' | 'book' | 'manga' | 'comic';
export const mediaLabels: Record<MediaKind, string> = { movie: 'Movie', series: 'Show', book: 'Book', manga: 'Manga', comic: 'Comic Book' };
export function MediaTypeSelect({ value, onChange, label, readingOnly = false }: { value: MediaKind; onChange: (value: MediaKind) => void; label: string; readingOnly?: boolean }) {
  return <label className="field"><span>{label}</span><select aria-label={label} value={value} onChange={e => onChange(e.target.value as MediaKind)}>{Object.entries(mediaLabels).filter(([kind]) => !readingOnly || !['movie','series'].includes(kind)).map(([kind, text]) => <option key={kind} value={kind}>{text}</option>)}</select></label>;
}
