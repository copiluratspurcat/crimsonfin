import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createDubAudio, selectDubAudio } from '../server/dub-audio.mjs';

const episodeId = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
const base = new URL('https://dub.example/catalog.json');
const listing = {
  type: 'Episode', provider: 'tvdb', id: '42', season: 1, episode: 24,
  language: 'en', videoDurationSeconds: 24, url: '/tracks/english.mka'
};
const item = video => ({
  Type: 'Episode', Id: episodeId, ProviderIds: { Tvdb: '42' }, ParentIndexNumber: 1, IndexNumber: 24,
  MediaSources: [{ Path: video, RunTimeTicks: 24e7, MediaStreams: [{ Type: 'Audio', Language: 'jpn' }] }]
});

test('the audio catalog must identify one exact title, cut and episode, with a same-origin audio URL', () => {
  const video = '/library/episode.mkv';
  const choices = [
    { ...listing, id: '43' }, { ...listing, episode: 19 }, { ...listing, videoDurationSeconds: 30 },
    { ...listing, url: '/tracks/donor.mkv' }, { ...listing, url: '/tracks/file.torrent' },
    { ...listing, url: 'https://untrusted.example/english.mka' }
  ];
  assert.equal(selectDubAudio(item(video), choices, base), null);
  assert.equal(selectDubAudio(item(video), [listing, listing], base), null);
  assert.equal(selectDubAudio(item(video), [...choices, listing], base).url.href, 'https://dub.example/tracks/english.mka');
  const alreadyEnglish = item(video);
  alreadyEnglish.MediaSources[0].MediaStreams.push({ Type: 'Audio', Language: 'eng' });
  assert.equal(selectDubAudio(alreadyEnglish, [listing], base), null);
});

test('audio download writes one sidecar, declines video and preserves the original', async t => {
  for (const scenario of ['audio', 'video MIME', 'video stream', 'wrong length', 'outside library']) {
    await t.test(scenario, async () => {
      const root = await mkdtemp(path.join(os.tmpdir(), 'crimsonfin-dub-test-'));
      try {
        const video = path.join(root, 'Episode.mkv');
        await writeFile(video, 'original episode');
        const track = path.join(root, 'Episode.English Dub.en.mka');
        const calls = [];
        let inspections = 0;
        const service = createDubAudio({
          env: { JELLYFIN_URL: 'http://localhost:8096', JELLYFIN_METADATA_API_KEY: 'test-key',
            MEDIA_SERIES_DIRS: scenario === 'outside library' ? path.join(root, 'subdir') : root,
            DUB_AUDIO_CATALOG_URL: base.href },
          fetchImpl: async (url, init) => {
            const request = new URL(url);
            calls.push([request.pathname, init.method, init.redirect]);
            if (request.origin === base.origin) {
              assert.equal(new Headers(init.headers).has('X-Emby-Token'), false);
              if (request.pathname === base.pathname) return Response.json({ tracks: [listing] });
              assert.equal(request.pathname, '/tracks/english.mka');
              return new Response('test track', { headers: { 'content-type': scenario === 'video MIME' ? 'video/mp4' : 'audio/x-matroska' } });
            }
            assert.equal(new Headers(init.headers).get('X-Emby-Token'), 'test-key');
            if (request.pathname === '/Items') return Response.json({ Items: [item(video)] });
            assert.equal(request.pathname, '/Items/' + episodeId + '/Refresh');
            return new Response(null, { status: 204 });
          },
          inspectAudio: async file => {
            assert.equal(await readFile(file, 'utf8'), 'test track');
            inspections++;
            return {
              streams: [{ codec_type: scenario === 'video stream' ? 'video' : 'audio', tags: { language: 'eng' } }],
              format: { duration: scenario === 'wrong length' ? '31' : '24' }
            };
          }
        });
        await service.scanRecent();
        service.enqueue(item(video));
        await service.processQueue();
        assert.equal(await readFile(video, 'utf8'), 'original episode');
        assert.deepEqual((await readdir(root)).sort(), scenario === 'audio'
          ? ['Episode.English Dub.en.mka', 'Episode.mkv'] : ['Episode.mkv']);
        if (scenario === 'audio') {
          assert.equal(await readFile(track, 'utf8'), 'test track');
          assert(calls.some(([, method]) => method === 'POST'));
        } else assert(!calls.some(([, method]) => method === 'POST'));
        assert.equal(calls.filter(([url]) => url === '/tracks/english.mka').length, scenario === 'outside library' ? 0 : 1);
        assert.equal(inspections, ['video MIME', 'outside library'].includes(scenario) ? 0 : 1);
        assert(calls.every(([, , redirect]) => redirect === 'error'));
      } finally {
        await rm(root, { recursive: true, force: true });
      }
    });
  }
});
