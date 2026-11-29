// Resolve language variants by provider ID. A title search could match a different film.
export function createTitleTranslations(token, fetchImpl) {
  const cache = new Map();
  let active = 0;
  const waiting = [];
  const next = () => {
    while (active < 6 && waiting.length) {
      const run = waiting.shift();
      active++;
      void run().finally(() => { active--; next(); });
    }
  };

  return async function translations(item, series) {
    const episode = item?.Type === 'Episode';
    const kind = { Movie: 'movie', Series: 'tv', Episode: 'tv' }[item?.Type];
    const id = String((episode ? series : item)?.ProviderIds?.Tmdb || '');
    if (!token || !kind || !/^\d{1,12}$/.test(id)) return {};
    if (episode && (!Number.isSafeInteger(item.ParentIndexNumber) || item.ParentIndexNumber < 0 ||
        !Number.isSafeInteger(item.IndexNumber) || item.IndexNumber < 1 || item.IndexNumberEnd > item.IndexNumber)) return {};
    const key = episode ? `tv/${id}/season/${item.ParentIndexNumber}/episode/${item.IndexNumber}/translations` : `${kind}/${id}`;
    const query = episode ? '' : '?language=en-US&append_to_response=translations';
    const cached = cache.get(key);
    if (cached && cached.expires > Date.now()) return cached.result;
    if (waiting.length >= 120) return {};

    const entry = { expires: Infinity, result: null };
    entry.result = new Promise(resolve => {
      waiting.push(async () => {
        try {
          const response = await fetchImpl(`https://api.themoviedb.org/3/${key}${query}`, {
            headers: { authorization: `Bearer ${token}`, accept: 'application/json' },
            redirect: 'error', signal: AbortSignal.timeout(4000)
          });
          if (!response.ok) throw new Error('TMDB translation request failed');
          const details = await response.json();
          const translations = episode ? details.translations : details.translations?.translations;
          const rows = Array.isArray(translations) ? translations : [];
          const result = {};
          const overviews = {};
          if (/^[a-z]{2,3}$/.test(details.original_language || '')) result.originalLanguage = details.original_language;
          for (const [language, country] of [['en', 'US'], ['ro', 'RO']]) {
            const matches = rows.filter(row => row.iso_639_1 === language);
            const preferred = matches.find(row => row.iso_3166_1 === country);
            const overview = row => row?.data?.overview?.trim();
            const description = overview(preferred) || matches.map(overview).find(Boolean) ||
              (language === 'en' && details.overview?.trim());
            if (description) overviews[language] = description;
            if (episode) continue;
            const name = row => row?.data?.[kind === 'movie' ? 'title' : 'name']?.trim();
            const original = language === details.original_language
              ? details[kind === 'movie' ? 'original_title' : 'original_name']?.trim() : undefined;
            const value = name(preferred) || matches.map(name).find(Boolean) || original;
            if (value) result[language] = value;
          }
          if (Object.keys(overviews).length) result.overviews = overviews;
          entry.expires = Date.now() + 24 * 60 * 60_000;
          resolve(result);
        } catch {
          entry.expires = Date.now() + 60_000;
          resolve({});
        }
      });
    });
    if (cache.size >= 4096) cache.delete(cache.keys().next().value);
    cache.set(key, entry);
    next();
    return entry.result;
  };
}
