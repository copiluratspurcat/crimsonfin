import { useQuery, useQueryClient } from '@tanstack/react-query';
import { requestDeadline, api } from './lib';
import { usePrefs } from './prefs';

type MediaTitle = { Id: string; Name: string; Type?: string; OriginalTitle?: string; ProductionYear?: number; SeriesId?: string; SeriesName?: string; Overview?: string };
type Translations = { en?: string; ro?: string; overviews?: Partial<Record<'en' | 'ro', string>>; originalLanguage?: string };

function useTranslations(id?: string, supported = true) {
  const qc = useQueryClient();
  const configured = qc.getQueryData<{ titleTranslations?: boolean }>(['me'])?.titleTranslations;
  return useQuery({
    queryKey: ['title-translations', id],
    queryFn: ({ signal }) => api<Translations>(`/api/items/${encodeURIComponent(id!)}/titles`, { signal: requestDeadline(20_000, signal) }),
    enabled: !!configured && !!id && supported,
    staleTime: 10 * 60_000,
    retry: false
  });

}

export function useMediaMetadata(item?: MediaTitle) {
  const language = usePrefs().titleLanguage;
  const isSeriesEpisode = item?.Type === 'Episode' && !!item.SeriesId;
  const query = useTranslations(isSeriesEpisode ? item.SeriesId : item?.Id,
    isSeriesEpisode || item?.Type === 'Movie' || item?.Type === 'Series');
  const libraryTitle = isSeriesEpisode ? item?.SeriesName || item?.Name : item?.Name;
  // Jellyfin sometimes uses the release filename as the title before identification.
  const release = item?.Type === 'Movie' && item.ProductionYear &&
    libraryTitle?.match(/^(.+)[._](\d{4})[._](?=.*(?:\b(?:720p|1080p|2160p|BluRay|WEB[-_.]?DL)\b))/i);
  const fallback = release && Number(release[2]) === item?.ProductionYear
    ? release[1].replace(/[._]+/g, ' ').trim()
    : libraryTitle;
  // OriginalTitle is the native release title. Jellyfin's Name is its localized display title.
  return {
    title: query.data?.[language] || fallback || (!isSeriesEpisode && item?.OriginalTitle?.trim()) || '',
    overview: query.data?.overviews?.[language] || item?.Overview,
    originalLanguage: query.data?.originalLanguage,
    metadataPending: query.isLoading
  };
}

export function useMediaTitle(item?: MediaTitle) {
  return useMediaMetadata(item).title;
}

export function useEpisodeOverview(item: MediaTitle) {
  const language = usePrefs().titleLanguage;
  const query = useTranslations(item.Id, item.Type === 'Episode');
  return query.data?.overviews?.[language] || item.Overview;
}
