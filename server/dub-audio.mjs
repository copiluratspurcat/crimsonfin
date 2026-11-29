import { execFile } from 'node:child_process';
import { createWriteStream } from 'node:fs';
import { access, link, mkdtemp, realpath, rm, rmdir, stat } from 'node:fs/promises';
import path from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { promisify } from 'node:util';
import { configuredDirs } from './download-manager.mjs';

const run = promisify(execFile);
const supportedAudio = new Set(['.aac', '.ac3', '.eac3', '.flac', '.m4a', '.mka', '.mp3', '.ogg', '.opus', '.wav']);
const supportedVideo = new Set(['.avi', '.m4v', '.mkv', '.mov', '.mp4', '.webm']);
const maximumBytes = 256 * 1024 * 1024;
const oneHour = 60 * 60_000;
const providerKeys = new Map([['imdb', 'Imdb'], ['tmdb', 'Tmdb'], ['tvdb', 'Tvdb']]);
const isEnglish = value => /^(?:en|eng)(?:[-_][a-z]{2})?$/i.test(value || '');

function httpsUrl(value, base) {
  if (typeof value !== 'string' || !value) return null;
  try {
    const url = new URL(value, base);
    if (url.protocol === 'https:' && !url.username && !url.password && !url.hash) return url;
  } catch {}
  return null;
}

function boundBytes(max) {
  let received = 0;
  return new Transform({
    transform(chunk, _encoding, callback) {
      received += chunk.length;
      if (received > max) callback(new Error('Download exceeds size limit'));
      else callback(null, chunk);
    }
  });
}

async function readCatalog(response) {
  if (!response.ok || !response.body || Number(response.headers.get('content-length')) > 1024 * 1024) {
    await response.body?.cancel().catch(() => {});
    return [];
  }
  const stream = boundBytes(1024 * 1024);
  const chunks = [];
  stream.on('data', chunk => chunks.push(chunk));
  await pipeline(Readable.fromWeb(response.body), stream);
  const catalog = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  return Array.isArray(catalog?.tracks) ? catalog.tracks : [];
}

export function selectDubAudio(item, catalog, base) {
  if (!['Movie', 'Episode'].includes(item?.Type) ||
      (item.Type === 'Episode' && item.IndexNumberEnd > item.IndexNumber)) return null;
  const source = item.MediaSources?.[0];
  const streams = source?.MediaStreams?.filter(stream => stream.Type === 'Audio') || [];
  // Require a known original audio stream. An existing English track takes precedence.
  if (!streams.some(stream => stream.Language && !/^(?:und|unknown)$/i.test(stream.Language) && !isEnglish(stream.Language)) ||
      streams.some(stream => isEnglish(stream.Language))) return null;
  const duration = Number(source.RunTimeTicks ?? item.RunTimeTicks) / 1e7;
  const videoPath = source.Path || item.Path;
  if (!Number.isFinite(duration) || duration <= 0 || typeof videoPath !== 'string' ||
      !supportedVideo.has(path.extname(videoPath).toLowerCase())) return null;
  const matches = catalog.flatMap(track => {
    const provider = providerKeys.get(track?.provider);
    const id = provider ? item.ProviderIds?.[provider] : null;
    if (!id || track.id !== id || track.type !== item.Type || !isEnglish(track.language) ||
        !Number.isFinite(track.videoDurationSeconds) || Math.abs(track.videoDurationSeconds - duration) > 2) return [];
    if (item.Type === 'Episode' && (track.season !== item.ParentIndexNumber || track.episode !== item.IndexNumber)) return [];
    const url = httpsUrl(track.url, base);
    const extension = path.extname(url?.pathname || '').toLowerCase();
    if (!url || url.origin !== base.origin || !supportedAudio.has(extension)) return [];
    return [{ url, extension, duration, videoPath }];
  });
  return matches.length === 1 ? matches[0] : null;
}

async function audioStream(file) {
  const { stdout } = await run('ffprobe', ['-v', 'error', '-protocol_whitelist', 'file',
    '-format_whitelist', 'aac,ac3,eac3,flac,m4a,mov,mp4,matroska,webm,mp3,ogg,wav', '-show_entries',
    'stream=codec_type:stream_tags=language,title:format=duration', '-of', 'json', file],
  { timeout: 15_000, maxBuffer: 64 * 1024 });
  return JSON.parse(stdout);
}

export function createDubAudio({ env, fetchImpl = fetch, inspectAudio = audioStream }) {
  const catalogUrl = httpsUrl(env.DUB_AUDIO_CATALOG_URL);
  const jellyfin = new URL(env.JELLYFIN_URL || 'http://127.0.0.1:8096');
  const key = env.JELLYFIN_METADATA_API_KEY;
  // The privileged metadata key stays on this host and is never used for audio requests.
  if (!catalogUrl || !key || !['127.0.0.1', 'localhost', '[::1]'].includes(jellyfin.hostname)) return null;
  const headers = { 'X-Emby-Token': key, accept: 'application/json' };
  const upstream = (relative, init = {}) => fetchImpl(jellyfin.href.replace(/\/$/, '') + relative, {
    headers, redirect: 'error', signal: AbortSignal.timeout(12_000), ...init
  });
  const queue = new Map();
  const attempted = new Map();
  let catalog;
  let busy = false;

  async function getCatalog() {
    const now = Date.now();
    if (catalog && now < catalog.until) return catalog.tracks;
    // Cache even an empty catalog, with a shorter retry if the host is unavailable.
    catalog = { until: now + 5 * 60_000, tracks: [] };
    try {
      catalog.tracks = await readCatalog(await fetchImpl(catalogUrl, {
        headers: { accept: 'application/json' }, redirect: 'error', signal: AbortSignal.timeout(12_000)
      }));
      catalog.until = now + 30 * 60_000;
    } catch {}
    return catalog.tracks;
  }

  async function importTrack(item, candidate) {
    const video = await realpath(candidate.videoPath);
    const roots = configuredDirs(item.Type === 'Movie' ? env.MEDIA_MOVIE_DIRS : env.MEDIA_SERIES_DIRS,
      item.Type === 'Movie' ? 'movie' : 'series');
    const actualRoots = await Promise.all(roots.map(root => realpath(root).catch(() => null)));
    if (!actualRoots.some(root => root && root !== path.parse(root).root && video.startsWith(root + path.sep)) ||
        !(await stat(video)).isFile()) return false;
    const stem = video.slice(0, -path.extname(video).length);
    for (const extension of supportedAudio) {
      if (await access(stem + '.English Dub.en' + extension).then(() => true, () => false)) return false;
    }
    const target = stem + '.English Dub.en' + candidate.extension;
    const directory = await mkdtemp(path.join(path.dirname(video), '.cf-dub-'));
    const temporary = path.join(directory, 'track' + candidate.extension);
    try {
      const response = await fetchImpl(candidate.url, { redirect: 'error', signal: AbortSignal.timeout(90_000) });
      const type = response.headers.get('content-type')?.split(';')[0]?.trim();
      if (!response.ok || !response.body || !type ||
          !/^(?:audio\/|application\/(?:ogg|octet-stream)$)/i.test(type) ||
          Number(response.headers.get('content-length')) > maximumBytes) {
        await response.body?.cancel().catch(() => {});
        return false;
      }
      await pipeline(Readable.fromWeb(response.body), boundBytes(maximumBytes),
        createWriteStream(temporary, { flags: 'wx', mode: 0o644 }));
      const media = await inspectAudio(temporary);
      const track = media.streams?.[0];
      const duration = Number(media.format?.duration);
      const tag = track?.tags?.language;
      if (media.streams?.length !== 1 || track?.codec_type !== 'audio' ||
          !Number.isFinite(duration) || Math.abs(duration - candidate.duration) > 2 ||
          (tag && tag !== 'und' && !isEnglish(tag)) ||
          /commentary|audio description/i.test(track.tags?.title || '')) return false;
      try { await link(temporary, target); }
      catch (error) { if (error.code === 'EEXIST') return false; throw error; }
      if (/^[a-f\d]{32,36}$/i.test(item.Id || '')) {
        const res = await upstream('/Items/' + item.Id + '/Refresh?metadataRefreshMode=ValidationOnly&imageRefreshMode=None',
          { method: 'POST' }).catch(() => null);
        await res?.body?.cancel().catch(() => {});
      }
      console.info('[dub-audio] English track added for ' + item.Id);
      return true;
    } finally {
      await rm(temporary, { force: true });
      await rmdir(directory);
    }
  }

  function enqueue(item) {
    const id = item?.Id;
    if (!id || !['Movie', 'Episode'].includes(item.Type) || queue.size >= 120 ||
        (attempted.get(id) || 0) > Date.now()) return;
    queue.set(id, item);
  }

  async function processQueue() {
    if (busy || !queue.size) return;
    busy = true;
    try {
      const tracks = await getCatalog();
      if (!tracks.length) { queue.clear(); return; }
      for (const [id, item] of [...queue].slice(0, 8)) {
        queue.delete(id);
        const candidate = selectDubAudio(item, tracks, catalogUrl);
        if (attempted.size >= 2000) attempted.delete(attempted.keys().next().value);
        attempted.set(id, Date.now() + (candidate ? oneHour : 12 * oneHour));
        if (candidate) await importTrack(item, candidate).catch(() => false);
      }
    } finally { busy = false; }
  }

  async function scanRecent() {
    // Jellyfin identifies recordings after the normal download enters the library.
    const query = new URLSearchParams({ Recursive: 'true', IncludeItemTypes: 'Movie,Episode',
      Fields: 'ProviderIds,MediaSources,Path', SortBy: 'DateCreated', SortOrder: 'Descending', Limit: '80' });
    const result = await upstream('/Items?' + query);
    if (!result.ok) { await result.body?.cancel(); return; }
    for (const item of (await result.json()).Items ?? []) enqueue(item);
    await processQueue();
  }

  return { enqueue, processQueue, scanRecent };
}
