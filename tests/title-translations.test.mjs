import assert from 'node:assert/strict';
import test from 'node:test';
import { createTitleTranslations } from '../server/title-translations.mjs';

test('title translations keep movie and show IDs separate and reuse in-flight requests', async () => {
  const calls = [];
  const translations = createTitleTranslations('test-token', async url => {
    calls.push(url);
    return Response.json({ translations: { translations: [
      { iso_639_1: 'en', iso_3166_1: 'US', data: { title: 'The Harbour', name: 'Northbound' } },
      { iso_639_1: 'ro', iso_3166_1: 'RO', data: { title: ' Portul ' } }
    ] } });
  });
  const ids = { ProviderIds: { Tmdb: '42' } };
  const movie = { ...ids, Type: 'Movie' };
  const expected = { en: 'The Harbour', ro: 'Portul' };
  assert.deepEqual(await Promise.all([translations(movie), translations(movie)]), [expected, expected]);
  assert.deepEqual(await translations({ ...ids, Type: 'Series' }), { en: 'Northbound' });
  assert.deepEqual(await translations({ Type: 'Movie' }), {});
  assert.deepEqual(calls, [
    'https://api.themoviedb.org/3/movie/42?language=en-US&append_to_response=translations',
    'https://api.themoviedb.org/3/tv/42?language=en-US&append_to_response=translations'
  ]);
});


test('blank English translation uses the English original name without replacing Romanian', async () => {
  const lookup = createTitleTranslations('test-token', async () => Response.json({
    original_language: 'en',
    original_title: 'Dune: Part Two',
    translations: { translations: [
      { iso_639_1: 'en', iso_3166_1: 'US', data: { title: '' } },
      { iso_639_1: 'ro', iso_3166_1: 'RO', data: { title: 'Dune: Partea II' } }
    ] }
  }));
  assert.deepEqual(await lookup({ Type: 'Movie', ProviderIds: { Tmdb: '693134' } }),
    { en: 'Dune: Part Two', ro: 'Dune: Partea II', originalLanguage: 'en' });
});

test('overviews match the selected language independently of titles', async () => {
  const lookup = createTitleTranslations('test-token', async () => Response.json({
    original_language: 'fr', overview: 'English detail fallback',
    translations: { translations: [
      { iso_639_1: 'en', iso_3166_1: 'US', data: { title: 'Night Ferry', overview: '  ' } },
      { iso_639_1: 'ro', iso_3166_1: 'RO', data: { overview: '  Un feribot în noapte.  ' } }
    ] }
  }));
  assert.deepEqual(await lookup({ Type: 'Movie', ProviderIds: { Tmdb: '42' } }), {
    en: 'Night Ferry', overviews: { en: 'English detail fallback', ro: 'Un feribot în noapte.' }, originalLanguage: 'fr'
  });
});

test('episode overviews use the identified series and exact episode, and leave missing languages absent', async () => {
  const calls = [];
  const lookup = createTitleTranslations('test-token', async url => {
    calls.push(url);
    return Response.json({ translations: [
      { iso_639_1: 'en', iso_3166_1: 'GB', data: { overview: 'The conductor finds a carriage.' } },
      { iso_639_1: 'ro', iso_3166_1: 'RO', data: { overview: '' } }
    ] });
  });
  const episode = { Type: 'Episode', ParentIndexNumber: 1, IndexNumber: 2, ProviderIds: { Tmdb: '99' } };
  const series = { ProviderIds: { Tmdb: '42' } };
  assert.deepEqual(await lookup(episode, series), { overviews: { en: 'The conductor finds a carriage.' } });
  assert.deepEqual(await lookup({ ...episode, IndexNumberEnd: 3 }, series), {});
  assert.deepEqual(calls, ['https://api.themoviedb.org/3/tv/42/season/1/episode/2/translations']);
});
