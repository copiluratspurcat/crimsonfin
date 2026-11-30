import { useMediaMetadata } from './titles';
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import Hls from 'hls.js';
import { isTv } from './tv';
import { buildHlsUrl } from './hls-url';
import { ArrowLeft, Captions, Clapperboard, Maximize, Minimize, Pause, Play, RotateCcw, RotateCw, Settings2, SkipForward, SlidersHorizontal, Volume2, VolumeX, X } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { requestDeadline, api, itemArt, queryClient, statusOf, type PageResult } from './lib';
import { languageKey, setPrefs, supportedSubtitleLanguage, usePrefs } from './prefs';

type StreamInfo = {
  Index: number;
  Type: string;
  Language?: string;
  DisplayTitle?: string;
  Codec?: string;
  IsDefault?: boolean;
  IsExternal?: boolean;
  IsForced?: boolean;
  DeliveryMethod?: string;
};
type MediaSource = { Id: string; MediaStreams?: StreamInfo[]; DefaultAudioStreamIndex?: number; DefaultSubtitleStreamIndex?: number };
type PlayerItem = { Id: string; Name: string; OriginalTitle?: string; Type?: string; SeriesId?: string; SeriesName?: string; ParentIndexNumber?: number; IndexNumber?: number;
  ImageTags?: { Primary?: string }; UserData?: { PlaybackPositionTicks?: number } };
type Segments = { intro: { start: number; end: number } | null; credits: { start: number; end: number | null } | null };
type Details = PlayerItem & { MediaSources?: MediaSource[]; RunTimeTicks?: number; IndexNumberEnd?: number };
const ROMANIAN = new Set(['ron', 'rum', 'ro', 'ro-ro']);
const STYLED_SUBS = new Set(['ass', 'ssa']);
const TEXT_SUBS = new Set(['subrip', 'srt', 'webvtt', 'vtt', ...STYLED_SUBS, 'mov_text', 'ttml']);

function languageLabel(value?: string) {
  const s = (value || '').toLowerCase();
  if (ROMANIAN.has(s)) return 'Română';
  if (['eng', 'en'].includes(s)) return 'English';
  try { return new Intl.DisplayNames(['en'], { type: 'language' }).of(s) || 'Unknown'; }
  catch { return value || 'Unknown'; }
}
const formatTime = (s: number) => {
  if (!Number.isFinite(s)) return '00:00';
  const n = Math.max(0, Math.floor(s));
  return (n >= 3600 ? `${Math.floor(n / 3600)}:` : '') +
    `${Math.floor((n % 3600) / 60)}:${String(n % 60).padStart(2, '0')}`;
};
function isStyledSubtitle(s?: StreamInfo) { return STYLED_SUBS.has((s?.Codec || '').toLowerCase()); }

function isSubtitleUsable(s: StreamInfo) { return s.Type === 'Subtitle' && !!supportedSubtitleLanguage(s.Language) && TEXT_SUBS.has((s.Codec || '').toLowerCase()); }

declare global {
  interface Window {
    crimsonfinFullscreen?: {
      set: (enabled: boolean) => Promise<void>;
      onExit: (callback: () => void) => () => void;
    };
  }
}

type PlayerProps = { item: PlayerItem; onClose: () => void; onNext?: (next: PlayerItem) => void };

export function Player(props: PlayerProps) {
  const fullscreenRef = useRef<HTMLDivElement>(null);
  const [fullscreen, setFullscreen] = useState(false);
  const windowFullscreenRef = useRef(false);

  const toggleFullscreen = useCallback(async () => {
    const screen = fullscreenRef.current;
    if (!screen) return;
    if (document.fullscreenElement === screen) {
      await document.exitFullscreen();
      return;
    }

    const desktop = window.crimsonfinFullscreen;
    if (!windowFullscreenRef.current && !desktop && !isTv && !/Electron\//i.test(navigator.userAgent)) {
      try {
        await screen.requestFullscreen();
        return;
      } catch {
        // A browser embedding policy can block native fullscreen.
      }
    }
    const enabled = !windowFullscreenRef.current;
    windowFullscreenRef.current = enabled;
    setFullscreen(enabled);
    await desktop?.set(enabled).catch(() => {});
  }, []);

  useEffect(() => {
    const onFullscreenChange = () => {
      setFullscreen(windowFullscreenRef.current || document.fullscreenElement === fullscreenRef.current);
    };
    const desktop = window.crimsonfinFullscreen;
    const unsubscribe = desktop?.onExit(() => {
      windowFullscreenRef.current = false;
      setFullscreen(false);
    });
    document.addEventListener('fullscreenchange', onFullscreenChange);
    return () => {
      document.removeEventListener('fullscreenchange', onFullscreenChange);
      unsubscribe?.();
      if (windowFullscreenRef.current) void desktop?.set(false).catch(() => {});
    };
  }, []);

  // Keep the fullscreen element mounted while the episode's playback state resets.
  return <div ref={fullscreenRef}>
    <EpisodePlayer key={props.item.Id} {...props} fullscreen={fullscreen} toggleFullscreen={toggleFullscreen} />
  </div>;
}

function EpisodePlayer({ item, onClose, onNext, fullscreen, toggleFullscreen }: PlayerProps & {
  fullscreen: boolean;
  toggleFullscreen: () => Promise<void>;
}) {
  const { title: mediaTitle, originalLanguage, metadataPending } = useMediaMetadata(item);
  const prefs = usePrefs();
  const videoRef = useRef<HTMLVideoElement>(null);
  const screenRef = useRef<HTMLDivElement>(null);
  const exitDialogRef = useRef<HTMLDialogElement>(null);
  const [detail, setDetail] = useState<Details | null>(null);
  const [status, setStatus] = useState('');
  const [canRetry, setCanRetry] = useState(false);
  const [retry, setRetry] = useState(0);
  const [loading, setLoading] = useState(true);
  const [quality, setQuality] = useState(12_000_000);
  const [audioChoice, setAudioChoice] = useState('auto');
  const [subtitleChoice, setSubtitleChoice] = useState('auto');
  const [failedSubtitles, setFailedSubtitles] = useState<string[]>([]);
  const subtitleElementRef = useRef<HTMLTrackElement>(null);
  const [subtitleDelay, setSubtitleDelay] = useState(0);
  const [autoSync, setAutoSync] = useState(true);
  const [syncState, setSyncState] = useState<{ url: string; ready: boolean } | null>(null);
  const [showOptions, setShowOptions] = useState(false);
  const [volume, setVolume] = useState(1);
  const [muted, setMuted] = useState(false);
  const [idle, setIdle] = useState(false);
  const [hover, setHover] = useState<{ x: number; time: number } | null>(null);
  const lastSubtitleRef = useRef('auto');
  const [clock, setClock] = useState(0);
  const [duration, setDuration] = useState(0);
  const [playing, setPlaying] = useState(false);
  const resumeRef = useRef(Math.max(0, (item.UserData?.PlaybackPositionTicks || 0) / 10_000_000));
  const resumePlayingRef = useRef(true);
  const trackBasesRef = useRef(new WeakMap<TextTrackCue, { start: number; end: number }>());

  useEffect(() => {
    const abort = new AbortController();
    setDetail(null);
    setLoading(true);
    setStatus('');
    setCanRetry(false);
    api<Details>('/api/items/' + encodeURIComponent(item.Id), {
      signal: requestDeadline(20_000, abort.signal)
    }).then(value => {
      if (abort.signal.aborted) return;
      setDetail(value);
      if (!value.MediaSources?.[0]?.Id) {
        setLoading(false);
        setStatus('No playable stream is available for this title.');
      }
    }).catch(err => {
      if (!abort.signal.aborted) {
        setLoading(false);
        if (statusOf(err) === 401) void queryClient.invalidateQueries({ queryKey: ['me'] });
        setCanRetry(statusOf(err) !== 401);
        setStatus(err instanceof Error ? err.message : 'Unable to load media tracks');
      }
    });
    return () => abort.abort();
  }, [item.Id, retry]);

  const source = detail?.MediaSources?.[0];
  const streams = source?.MediaStreams || [];
  const audioTracks = useMemo(() => streams.filter(s => s.Type === 'Audio'), [streams]);
  const subtitleTracks = useMemo(() => streams.filter(isSubtitleUsable), [streams]);
  const preferredLanguage = languageKey(prefs.subtitleLanguage);
  const matchingSubtitles = subtitleTracks.filter(t => languageKey(t.Language) === preferredLanguage)
    .sort((a, b) => Number(!!a.IsForced) - Number(!!b.IsForced)
      // A release's default styled track can have a plain external copy that lost sign placement.
      || Number(isStyledSubtitle(b) && !!b.IsDefault) - Number(isStyledSubtitle(a) && !!a.IsDefault));
  const trackKey = (track: StreamInfo) => `${source?.Id}:${track.Index}`;
  const autoSubtitle = preferredLanguage === 'off' ? undefined
    : matchingSubtitles.find(t => !failedSubtitles.includes(trackKey(t)));
  const activeSubtitle = subtitleChoice === 'auto' ? autoSubtitle?.Index.toString() ?? 'off' : subtitleChoice;
  const selectedSubtitle = subtitleTracks.find(t => String(t.Index) === activeSubtitle);
  const subtitleUnavailable = selectedSubtitle
    ? failedSubtitles.includes(trackKey(selectedSubtitle))
    : subtitleChoice === 'auto' && preferredLanguage !== 'off' && matchingSubtitles.length > 0;

  // Jellyfin's libass renderer preserves positioning, styles and attached fonts.
  const styledSubtitleIndex = selectedSubtitle && isStyledSubtitle(selectedSubtitle) ? selectedSubtitle.Index : undefined;
  const defaultAudio = audioTracks.find(track => track.Index === source?.DefaultAudioStreamIndex) || audioTracks[0];
  const hasEnglishAudio = audioTracks.some(track => languageKey(track.Language) === 'en');
  const original = languageKey(originalLanguage);
  const originalTracks = hasEnglishAudio && original && original !== 'en'
    ? audioTracks.filter(track => languageKey(track.Language) === original) : [];
  // Jellyfin can list an external English track first before metadata is available.
  const embeddedOriginal = original !== 'en' && defaultAudio?.IsExternal && languageKey(defaultAudio.Language) === 'en'
    ? audioTracks.filter(track => {
      const language = languageKey(track.Language);
      return !track.IsExternal && language && !['en', 'und'].includes(language);
    }) : [];
  const preferredOriginal = originalTracks.length ? originalTracks : embeddedOriginal;
  const originalAudio = preferredOriginal.find(track => track.IsDefault) || preferredOriginal[0];
  const streamAudio = audioChoice === 'auto' && originalAudio ? String(originalAudio.Index) : audioChoice;
  const audioIndex = streamAudio === 'auto' ? defaultAudio?.Index : Number(streamAudio);
  const waitingForOriginal = audioChoice === 'auto' && metadataPending && !originalAudio && !original &&
    languageKey(defaultAudio?.Language) === 'en' && audioTracks.some(track => {
      const language = languageKey(track.Language);
      return language && !['en', 'und'].includes(language);
    });
  const syncAudio = audioTracks.find(track => track.Index === audioIndex && !track.IsExternal);
  const syncUrl = autoSync && source?.Id && selectedSubtitle && styledSubtitleIndex === undefined && syncAudio
    ? `/api/subtitle-sync/${encodeURIComponent(item.Id)}/${encodeURIComponent(source.Id)}/${selectedSubtitle.Index}/${syncAudio.Index}`
    : null;
  const alignedSubtitle = !!syncUrl && syncState?.url === syncUrl && syncState.ready
    && !failedSubtitles.includes(syncUrl);
  const subtitleUrl = source?.Id && selectedSubtitle && styledSubtitleIndex === undefined
    ? alignedSubtitle ? syncUrl : `/jellyfin/Videos/${encodeURIComponent(item.Id)}/${encodeURIComponent(source.Id)}/Subtitles/${selectedSubtitle.Index}/Stream.vtt`
    : null;

  const subtitleFailureKey = selectedSubtitle ? (alignedSubtitle ? syncUrl : trackKey(selectedSubtitle)) : null;
  useLayoutEffect(() => {
    const element = subtitleElementRef.current;
    if (!element || !subtitleFailureKey) return;
    const failure = subtitleFailureKey;
    const onError = () => setFailedSubtitles(previous => previous.includes(failure) ? previous : [...previous, failure]);
    element.addEventListener('error', onError);
    if (element.readyState === HTMLTrackElement.ERROR) onError();
    return () => element.removeEventListener('error', onError);
  }, [subtitleUrl, subtitleFailureKey, subtitleUnavailable]);

  // Remember an explicit subtitle choice as the preferred language for next time.
  function chooseSubtitle(value: string) {
    setSubtitleChoice(value);
    setFailedSubtitles([]);
    if (value === 'off') setPrefs({ subtitleLanguage: 'off' });
    else if (value !== 'auto') {
      const lang = supportedSubtitleLanguage(subtitleTracks.find(s => String(s.Index) === value)?.Language);
      if (lang) setPrefs({ subtitleLanguage: lang });
    }
  }

  const segments = useQuery({ queryKey: ['segments', item.Id, source?.Id], staleTime: 60_000,
    enabled: !!source?.Id,
    queryFn: () => api<Segments>(`/api/items/${encodeURIComponent(item.Id)}/segments?sourceId=${encodeURIComponent(source!.Id)}`) }).data;
  const seriesId = detail?.SeriesId ?? item.SeriesId;
  const episodes = useQuery({ queryKey: ['player-episodes', seriesId], staleTime: 5 * 60_000,
    enabled: (detail?.Type ?? item.Type) === 'Episode' && !!seriesId && !!onNext,
    queryFn: () => api<PageResult>(`/api/series/${encodeURIComponent(seriesId!)}/episodes`) }).data;
  const nextEpisode = useMemo(() => {
    const list = episodes?.Items ?? [];
    const index = list.findIndex(episode => episode.Id === item.Id);
    const current = list[index];
    const season = detail?.ParentIndexNumber ?? item.ParentIndexNumber ?? current?.ParentIndexNumber;
    const number = detail?.IndexNumberEnd ?? current?.IndexNumberEnd ?? detail?.IndexNumber ?? item.IndexNumber ?? current?.IndexNumber;
    if (season == null || number == null) return index >= 0 ? list[index + 1] : undefined;
    return list.filter(e => e.Id !== item.Id && e.ParentIndexNumber != null && e.IndexNumber != null &&
      (e.ParentIndexNumber > season || (e.ParentIndexNumber === season && e.IndexNumber > number)))
      .sort((a, b) => a.ParentIndexNumber! - b.ParentIndexNumber! || a.IndexNumber! - b.IndexNumber!)[0];
  }, [episodes, item, detail]);
  const [ended, setEnded] = useState(false);
  const [dismissedNext, setDismissedNext] = useState(false);
  const [countdown, setCountdown] = useState(10);
  const total = duration || (detail?.RunTimeTicks ?? 0) / 1e7;
  const credits = segments?.credits;
  const intro = segments?.intro;
  const inCredits = !ended && !!credits && clock >= credits.start && (credits.end == null || clock < credits.end);
  const inIntro = !ended && !!intro && clock >= intro.start && clock < intro.end;
  const showNext = !!nextEpisode && !!onNext && !dismissedNext && (ended || inCredits);
  // A credits marker can end before a post-credits scene. Only count down at natural playback end.
  const autoNext = showNext && ended && prefs.autoplayNext;
  useEffect(() => {
    if (!autoNext) return;
    const timer = setInterval(() => setCountdown(c => c - 1), 1000);
    return () => { clearInterval(timer); setCountdown(10); };
  }, [autoNext]);
  useEffect(() => { if (autoNext && countdown <= 0 && nextEpisode) onNext?.(nextEpisode); }, [autoNext, countdown, nextEpisode, onNext]);

  function seekTo(seconds: number) {
    const video = videoRef.current;
    if (!video || !Number.isFinite(seconds)) return;
    const target = Math.max(0, total > 0 ? Math.min(seconds, total) : seconds);
    try {
      video.currentTime = target;
      resumeRef.current = target;
      setClock(target);
    } catch {}
  }
  function skipOutro() {
    if (!credits) return;
    if (credits.end != null) { seekTo(credits.end); return; }
    if (total > 0) seekTo(total);
    if (nextEpisode && onNext) onNext(nextEpisode);
  }

  const audioTrack = audioTracks.find(t => t.Index === audioIndex);
  const channels = audioTrack?.DisplayTitle?.match(/\b(\d\.\d)\b/)?.[1];
  // Prefer 'English 5.1'; without a language code fall back to Jellyfin's display title.
  const audioLabel = !audioTrack ? '' : audioTrack.Language ? [languageLabel(audioTrack.Language), channels].filter(Boolean).join(' ')
    : (audioTrack.DisplayTitle || audioTrack.Codec || '').split(' - ').slice(0, 2).join(' ').slice(0, 28);

  useEffect(() => {
    if (!syncUrl) return;
    const abort = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    let attempts = 0;
    async function check() {
      try {
        const response = await fetch(syncUrl!, { signal: abort.signal, cache: 'no-store' });
        await response.body?.cancel();
        if (abort.signal.aborted) return;
        if (response.status === 200) setSyncState({ url: syncUrl!, ready: true });
        else if (response.status === 202 && ++attempts < 24) {
          setSyncState({ url: syncUrl!, ready: false });
          timer = setTimeout(check, 10000);
        } else setSyncState(null);
      } catch {
        if (!abort.signal.aborted) setSyncState(null);
      }
    }
    void check();
    return () => { abort.abort(); clearTimeout(timer); };
  }, [syncUrl]);


  function jump(seconds: number) {
    const v = videoRef.current;
    if (!v) return;
    const target = Math.max(0, v.currentTime + seconds);
    v.currentTime = Number.isFinite(v.duration) ? Math.min(target, v.duration) : target;
    setClock(v.currentTime);
  }
  function delayBy(seconds: number) {
    setSubtitleDelay(d => Math.max(-15, Math.min(15, Math.round((d + seconds) * 4) / 4)));
  }
  // Always use compatible HLS for Jellyfin's MKV, DTS and E-AC-3 sources.
  // Direct-playing those files in Chromium can silently remove audio.
  function chooseAudio(value: string) {
    setAudioChoice(value);
  }

  useEffect(() => {
    if (!source?.Id || waitingForOriginal) return;
    const video = videoRef.current;
    if (!video) return;
    let hls: Hls | null = null;
    let started = false;
    let stopped = false;
    const playbackId = crypto.randomUUID();
    let disposed = false;
    const uri = buildHlsUrl(item.Id, source.Id, quality, streamAudio, styledSubtitleIndex);
    let playbackReport = Promise.resolve();

    function report(event: 'Playing' | 'Progress' | 'Stopped') {
      if ((!started && event !== 'Playing') || stopped) return;
      if (event === 'Stopped') stopped = true;
      const init = {
        method: 'POST', credentials: 'same-origin' as const, keepalive: event === 'Stopped',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          itemId: item.Id, playbackId, positionTicks: Math.round((video!.currentTime || 0) * 10_000_000),
          isPaused: video!.paused, event, method: 'Transcode'
        })
      };
      playbackReport = playbackReport.then(async () => {
        const response = await fetch('/api/playback', { ...init, signal: requestDeadline(12_000) });
        if (response.status === 401) void queryClient.invalidateQueries({ queryKey: ['me'] });
        if (event === 'Stopped' && response.ok) void queryClient.invalidateQueries({ queryKey: ['resume'] });
      }).catch(() => {});
    }
    const onPlaying = () => {
      const firstPlay = !started || stopped;
      stopped = false;
      started = true;
      setEnded(false);
      clearTimeout(startupTimeout);
      setPlaying(true);
      setLoading(false);
      setStatus('');
      setCanRetry(false);
      report(firstPlay ? 'Playing' : 'Progress');
    };
    const onPaused = () => { setPlaying(false); report('Progress'); };
    const showPlaybackError = (message: string, retryable = true) => {
      setLoading(false);
      setStatus(message);
      setCanRetry(retryable);
    };
    const startupTimeout = setTimeout(() => showPlaybackError('The stream is taking too long to load. Retry or try a lower quality.'), 45_000);
    const onError = () => showPlaybackError('Unable to play this stream. Try a lower quality.');
    const onTime = () => {
      if (Number.isFinite(video.currentTime)) setClock(video.currentTime);
      if (Number.isFinite(video.duration)) setDuration(video.duration);
    };
    const restorePosition = () => {
      if (disposed) return;
      const position = resumeRef.current;
      if (position > 0.2 && Number.isFinite(video.duration) && video.duration > position) {
        try { video.currentTime = position; } catch {}
      }
    };
    const startPlayback = () => {
      clearTimeout(startupTimeout);
      setLoading(false);
      restorePosition();
      if (resumePlayingRef.current) video.play().catch(err => {
        if (disposed || err?.name === 'AbortError') return;
        if (err?.name === 'NotAllowedError') setStatus('Press Play to begin.');
        else onError();
      });
    };
    const onEnded = () => { setEnded(true); report('Stopped'); };
    video.addEventListener('playing', onPlaying);
    video.addEventListener('pause', onPaused);
    video.addEventListener('error', onError);
    video.addEventListener('timeupdate', onTime);
    video.addEventListener('durationchange', onTime);
    video.addEventListener('seeked', onTime);
    video.addEventListener('loadedmetadata', restorePosition);
    video.addEventListener('canplay', startPlayback, { once: true });
    video.addEventListener('ended', onEnded);
    setPlaying(false);
    setLoading(true);
    setStatus('');
    setCanRetry(false);

    if (Hls.isSupported()) {
      hls = new Hls({ enableWorker: true, backBufferLength: 30, maxBufferLength: 45, lowLatencyMode: false });
      hls.on(Hls.Events.ERROR, (_event, info) => {
        if (disposed) return;
        if (info.response?.code === 401) {
          showPlaybackError('Your session expired. Sign in again.', false);
          void queryClient.invalidateQueries({ queryKey: ['me'] });
        } else if (info.fatal) {
          showPlaybackError('The stream stopped loading. Retry or try a lower quality.');
        }
      });
      hls.attachMedia(video);
      hls.on(Hls.Events.MEDIA_ATTACHED, () => hls?.loadSource(uri));
    } else if (video.canPlayType('application/vnd.apple.mpegurl')) {
      video.src = uri;
    } else showPlaybackError('HLS playback is unavailable in this browser.', false);

    const progress = setInterval(() => report('Progress'), 15_000);
    return () => {
      disposed = true;
      if (started) {
        if (Number.isFinite(video.currentTime)) resumeRef.current = video.currentTime;
        resumePlayingRef.current = !video.paused;
        report('Stopped');
      }
      clearInterval(progress);
      clearTimeout(startupTimeout);
      for (const [event, handler] of [
        ['playing', onPlaying], ['pause', onPaused], ['error', onError],
        ['timeupdate', onTime], ['durationchange', onTime], ['seeked', onTime], ['loadedmetadata', restorePosition],
        ['canplay', startPlayback], ['ended', onEnded]
      ] as const) video.removeEventListener(event, handler);
      hls?.destroy();
      video.pause();
      video.removeAttribute('src');
      video.load();
    };
  }, [item.Id, source?.Id, quality, streamAudio, styledSubtitleIndex, waitingForOriginal, retry]);

  useLayoutEffect(() => {
    const video = videoRef.current;
    const screen = screenRef.current;
    if (!video || !screen) return;
    const fitVideo = () => {
      const { clientWidth, clientHeight } = screen;
      const { videoWidth, videoHeight } = video;
      if (!clientWidth || !clientHeight || !videoWidth || !videoHeight) {
        video.style.removeProperty('--picture-width');
        video.style.removeProperty('--picture-height');
        video.style.removeProperty('--caption-base');
        return;
      }
      // Fit the video element itself so native WebVTT wraps within the picture.
      const scale = Math.min(clientWidth / videoWidth, clientHeight / videoHeight);
      const width = videoWidth * scale;
      const height = videoHeight * scale;
      video.style.setProperty('--picture-width', width + 'px');
      video.style.setProperty('--picture-height', height + 'px');
      video.style.setProperty('--caption-base', Math.min(width * 0.026, height * 0.036) + 'px');
    };
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(fitVideo) : null;
    if (observer) observer.observe(screen);
    else window.addEventListener('resize', fitVideo);
    for (const event of ['loadedmetadata', 'resize', 'emptied']) video.addEventListener(event, fitVideo);
    fitVideo();
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', fitVideo);
      for (const event of ['loadedmetadata', 'resize', 'emptied']) video.removeEventListener(event, fitVideo);
    };
  }, []);

  // Shift browser-rendered WebVTT cues without transcoding the video or
  // changing the saved subtitle file. Negative = show subtitle earlier.
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    const track = subtitleElementRef.current?.track;
    if (!track || subtitleUnavailable) return;
    const adjust = () => {
      if (track.mode !== 'showing') track.mode = 'showing';
      if (!track.cues) return;
      for (let i = 0; i < track.cues.length; i++) {
        const cue = track.cues[i];
        if (!trackBasesRef.current.has(cue)) {
          trackBasesRef.current.set(cue, { start: cue.startTime, end: cue.endTime });
        }
        const original = trackBasesRef.current.get(cue)!;
        const start = Math.max(0, original.start + subtitleDelay);
        const end = Math.max(start + 0.05, original.end + subtitleDelay);
        if (Math.abs(cue.startTime - start) > 0.001) cue.startTime = start;
        if (Math.abs(cue.endTime - end) > 0.001) cue.endTime = end;
      }
    };
    track.addEventListener('cuechange', adjust);
    video.addEventListener('loadedmetadata', adjust);
    const timer = setInterval(adjust, 750);
    adjust();
    return () => {
      track.removeEventListener('cuechange', adjust);
      video.removeEventListener('loadedmetadata', adjust);
      clearInterval(timer);
      track.mode = 'disabled';
    };
  }, [subtitleUrl, subtitleUnavailable, subtitleDelay]);

  useEffect(() => {
    const keydown = (e: KeyboardEvent) => {
      const exitDialog = exitDialogRef.current;
      if (e.key === 'Escape') {
        if (e.repeat) { e.preventDefault(); return; }
        if (e.defaultPrevented) return;
        if (fullscreen) {
          e.preventDefault();
          void toggleFullscreen();
          return;
        }
        if (showOptions) { e.preventDefault(); setShowOptions(false); return; }
        if (document.fullscreenElement || !exitDialog || exitDialog.open) return;
        e.preventDefault();
        exitDialog.showModal();
        return;
      }
      if (exitDialog?.open) return;
      const target = e.target instanceof HTMLElement ? e.target : null;
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const onButton = target?.tagName === 'BUTTON';
      const key = e.key.toLowerCase();
      // Space/Enter on a focused button should press that button, not toggle playback.
      if ((key === ' ' || key === 'k') && !onButton) { e.preventDefault(); togglePlay(); }
      else if (key === 'f') { e.preventDefault(); void toggleFullscreen(); }
      else if (key === 'm') { e.preventDefault(); toggleMute(); }
      else if (key === 'c') { e.preventDefault(); toggleSubtitles(); }
      else if (key === 'n' && nextEpisode && onNext) { e.preventDefault(); onNext(nextEpisode); }
      else if (onButton) return;
      else if (e.key === 'ArrowLeft') { e.preventDefault(); jump(-10); }
      else if (e.key === 'ArrowRight') { e.preventDefault(); jump(10); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); changeVolume(0.1); }
      else if (e.key === 'ArrowDown') { e.preventDefault(); changeVolume(-0.1); }
    };
    window.addEventListener('keydown', keydown);
    return () => window.removeEventListener('keydown', keydown);
  });

  // Controls hide after a few seconds of no mouse/remote activity while playing.
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const wake = () => {
      setIdle(false);
      clearTimeout(timer);
      timer = setTimeout(() => setIdle(true), isTv ? 5000 : 3000);
    };
    wake();
    window.addEventListener('mousemove', wake);
    window.addEventListener('pointerdown', wake);
    window.addEventListener('keydown', wake, true);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('mousemove', wake);
      window.removeEventListener('pointerdown', wake);
      window.removeEventListener('keydown', wake, true);
    };
  }, []);

  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    v.volume = volume;
    v.muted = muted;
  }, [volume, muted, source?.Id]);

  function togglePlay() {
    const v = videoRef.current;
    if (!v || !source) return;
    if (v.paused) v.play().catch(err => { if (err?.name !== 'AbortError') setStatus('Playback could not start.'); });
    else v.pause();
  }
  function toggleMute() { setMuted(m => !m); }
  function changeVolume(delta: number) {
    setMuted(false);
    setVolume(v => Math.max(0, Math.min(1, Math.round((v + delta) * 10) / 10)));
  }
  function toggleSubtitles() {
    if (subtitleUnavailable) { setFailedSubtitles([]); return; }
    if (activeSubtitle === 'off') {
      // Prefer the last explicit track, then the 'auto' language match, then the first usable track.
      const last = lastSubtitleRef.current;
      const remembered = last !== 'off' && last !== 'auto' && subtitleTracks.some(s => String(s.Index) === last) ? last : null;
      const next = remembered ?? (autoSubtitle ? 'auto' : subtitleTracks[0] ? String(subtitleTracks[0].Index) : null);
      if (next) setSubtitleChoice(next);
    }
    else { lastSubtitleRef.current = subtitleChoice; setSubtitleChoice('off'); }
  }

  const fullscreenLabel = fullscreen ? 'Exit fullscreen (F)' : 'Fullscreen (F)';
  const subtitleActive = !!selectedSubtitle && !subtitleUnavailable;
  const subtitleLabel = subtitleUnavailable ? 'Subtitles failed to load' : selectedSubtitle ? `Subtitles: ${languageLabel(selectedSubtitle.Language)} (C)` : 'Subtitles off (C)';
  const max = Math.max(1, total);
  const marks = total > 0 ? ([{ name: 'Intro', segment: intro }, { name: 'Outro', segment: credits }] as const)
    .flatMap(({ name, segment }) => {
      if (!segment || segment.start >= total) return [];
      return [{ name, start: segment.start, end: Math.min(segment.end ?? total, total) }];
    }) : [];
  const hidden = idle && playing && !showOptions && !status;
  const cueClass = `cue-${prefs.subtitleSize} cue-bg-${prefs.subtitleBackground}`;
  return <div className={`player ${cueClass}${hidden ? ' idle' : ''}`} role="dialog" aria-label={`Playing ${mediaTitle}`} aria-modal="true">
    <div className={fullscreen ? 'player-screen is-fullscreen' : 'player-screen'} ref={screenRef}
      onClick={e => { if (!isTv && (e.target === videoRef.current || e.target === e.currentTarget)) togglePlay(); }}
      onDoubleClick={e => { if (!isTv && (e.target === videoRef.current || e.target === e.currentTarget)) void toggleFullscreen(); }}>
      <video ref={videoRef} playsInline preload="metadata">
        {subtitleUrl && selectedSubtitle && !subtitleUnavailable && <track key={subtitleUrl}
          ref={subtitleElementRef} kind="subtitles" default src={subtitleUrl}
          srcLang={languageKey(selectedSubtitle.Language) || 'und'}
          label={selectedSubtitle.DisplayTitle || languageLabel(selectedSubtitle.Language)} />}
      </video>
      {(status || loading) && <div className="player-message" role="status">
        {status ? <><Clapperboard aria-hidden/><span>{status}</span>{canRetry && <button className="btn" onClick={() => { resumePlayingRef.current = true; setRetry(value => value + 1); }}>Retry</button>}</> : <span className="spinner" aria-label="Preparing video"/>}
      </div>}

      <header className="player-top">
        <button className="player-icon" title="Back (Esc)" aria-label="Back to library" onClick={onClose}><ArrowLeft aria-hidden/></button>
        <div className="player-title"><strong>{mediaTitle}</strong>
          {item.SeriesName && <small>{item.Name}</small>}</div>
        <span className="player-badge"><i className="dot dot-green" aria-hidden/>{loading ? 'Preparing…' : [audioLabel, `${quality / 1_000_000} Mbps`].filter(Boolean).join(' · ')}</span>
      </header>

      <div className="player-bottom">
        <div className="seek" onMouseMove={e => {
          if (isTv) return;
          const r = e.currentTarget.getBoundingClientRect();
          const x = Math.max(0, Math.min(r.width, e.clientX - r.left));
          setHover({ x, time: (x / r.width) * max });
        }} onMouseLeave={() => setHover(null)}>
          {marks.length > 0 && <div className="seek-marks" aria-hidden="true">
            {marks.map(mark => <span key={mark.name} className={mark.name.toLowerCase()}
              style={{ left: (mark.start / max) * 100 + '%', width: ((mark.end - mark.start) / max) * 100 + '%' }} />)}
          </div>}
          {hover && total > 0 && <span className="seek-preview" style={{ left: hover.x }}>
            {formatTime(hover.time)}{marks.filter(mark => hover.time >= mark.start && hover.time < mark.end).map(mark => ' · ' + mark.name)}
          </span>}
          <input type="range" min={0} max={max} step={0.25} value={Math.min(clock, max)} aria-label="Playback position"
            aria-valuetext={`${formatTime(clock)} of ${formatTime(total)}${marks.filter(mark => clock >= mark.start && clock < mark.end).map(mark => `, ${mark.name}`).join('')}`}
            style={{ '--played': `${(Math.min(clock, max) / max) * 100}%` } as React.CSSProperties}
            onChange={e => seekTo(Number(e.target.value))}/>
        </div>
        <div className="player-controls">
          <div className="group">
            <button className="player-icon main" title={playing ? 'Pause (Space)' : 'Play (Space)'} aria-label={playing ? 'Pause' : 'Play'}
              autoFocus={isTv} onClick={togglePlay}>{playing ? <Pause fill="currentColor" aria-hidden/> : <Play fill="currentColor" aria-hidden/>}</button>
            <button className="player-icon" title="Back 10 seconds (←)" aria-label="Back 10 seconds" onClick={() => jump(-10)}><RotateCcw aria-hidden/></button>
            <button className="player-icon" title="Forward 10 seconds (→)" aria-label="Forward 10 seconds" onClick={() => jump(10)}><RotateCw aria-hidden/></button>
            {!isTv && <span className="volume">
              <button className="player-icon" title={muted ? 'Unmute (M)' : 'Mute (M)'} aria-label={muted ? 'Unmute' : 'Mute'} onClick={toggleMute}>
                {muted || volume === 0 ? <VolumeX aria-hidden/> : <Volume2 aria-hidden/>}</button>
              <input type="range" min={0} max={1} step={0.05} value={muted ? 0 : volume} aria-label="Volume"
                style={{ '--played': `${(muted ? 0 : volume) * 100}%` } as React.CSSProperties}
                onChange={e => { setMuted(false); setVolume(Number(e.target.value)); }}/>
            </span>}
            <span className="time">{formatTime(clock)} / {formatTime(total)}</span>
          </div>
          <div className="group">
            {nextEpisode && onNext && <button className="player-icon" title="Next episode (N)" aria-label="Next episode" onClick={() => onNext(nextEpisode)}>
              <SkipForward aria-hidden/>{isTv && <span>Next</span>}</button>}
            <button className={subtitleActive ? 'player-icon on' : 'player-icon'} title={subtitleLabel} aria-label={subtitleLabel}
              aria-pressed={subtitleActive} onClick={toggleSubtitles}><Captions aria-hidden/>{isTv && <span>{selectedSubtitle ? languageLabel(selectedSubtitle.Language) : 'Off'}</span>}</button>
            <button className={showOptions ? 'player-icon on' : 'player-icon'} title="Audio, subtitles & quality" aria-label="Audio, subtitles and quality"
              aria-expanded={showOptions} onClick={() => setShowOptions(s => !s)}><Settings2 aria-hidden/>{isTv && <span>Tracks</span>}</button>
            <button className="player-icon" title={fullscreenLabel} aria-label={fullscreenLabel} onClick={toggleFullscreen}>
              {fullscreen ? <Minimize aria-hidden/> : <Maximize aria-hidden/>}</button>
          </div>
        </div>
      </div>

      {inIntro && !showNext && <button className="skip-intro" autoFocus={isTv} onClick={() => intro && seekTo(intro.end)}>Skip intro</button>}

      {inCredits && (credits?.end != null || total > 0 || nextEpisode) && <button className={showNext ? 'skip-intro above-up-next' : 'skip-intro'} onClick={skipOutro}>Skip outro</button>}

      {showNext && nextEpisode && <section className="up-next" aria-label="Up next" aria-live="polite">
        <span className="up-next-art"><img src={itemArt(nextEpisode, 'Primary', 400)} alt="" onError={e => { e.currentTarget.style.visibility = 'hidden'; }}/></span>
        <span className="up-next-text">
          <small>{autoNext ? `Next episode in ${Math.max(0, countdown)}s` : 'Next episode'}</small>
          <strong>S{nextEpisode.ParentIndexNumber} · E{nextEpisode.IndexNumber}  {nextEpisode.Name}</strong>
        </span>
        <span className="actions">
          <button className="btn small primary" autoFocus={isTv} onClick={() => onNext?.(nextEpisode)}><Play fill="currentColor" aria-hidden/> Next episode</button>
          <button className="btn small" onClick={() => setDismissedNext(true)}>{autoNext ? 'Cancel' : 'Dismiss'}</button>
        </span>
      </section>}

      {showOptions && <section className="player-panel" aria-label="Playback options">
        <header><strong>Playback options</strong>
          <button className="player-icon" aria-label="Close options" onClick={() => setShowOptions(false)}><X aria-hidden/></button></header>
        <label className="field"><span><Volume2 aria-hidden/> Audio</span>
          <select value={audioChoice} onChange={e => chooseAudio(e.target.value)} disabled={!source}>
            <option value="auto">{originalAudio ? `Original · ${languageLabel(originalAudio.Language)}` : 'Default track'}</option>
            {audioTracks.map(a => <option key={a.Index} value={String(a.Index)}>
              {languageLabel(a.Language)} · {a.DisplayTitle || a.Codec || 'Audio'} {a.IsDefault ? '(Default)' : ''}
            </option>)}
          </select></label>
        <label className="field"><span><Captions aria-hidden/> Subtitles</span>
          <select value={subtitleChoice} onChange={e => chooseSubtitle(e.target.value)} disabled={!source}>
            <option value="auto">{prefs.subtitleLanguage === 'off'
              ? 'Auto · subtitles off'
              : `Auto · prefer ${languageLabel(prefs.subtitleLanguage)}`}</option>
            <option value="off">Off</option>
            {subtitleTracks.map(s => <option key={s.Index} value={String(s.Index)}>
              {languageLabel(s.Language)} · {s.DisplayTitle || s.Codec || 'Subtitles'}
            </option>)}
          </select></label>
        {subtitleUnavailable && <p className="muted" role="status">Could not load the subtitles. Choose another track or use the subtitle button to retry.</p>}
        <label className="field"><span><SlidersHorizontal aria-hidden/> Quality</span>
          <select value={quality} onChange={e => setQuality(Number(e.target.value))}>
            <option value={4_000_000}>4 Mbps · Data saver</option>
            <option value={8_000_000}>8 Mbps · HD</option>
            <option value={12_000_000}>12 Mbps · Full HD</option>
            <option value={20_000_000}>20 Mbps · High</option>
          </select></label>
        {styledSubtitleIndex !== undefined ? <p className="muted">Styled subtitles use their original timing and appearance.</p> : <div className="sync">
          <div className="sync-head"><span>Subtitle timing</span><strong>{subtitleDelay > 0 ? '+' : ''}{subtitleDelay.toFixed(2)} s</strong></div>
          <label className="check"><input type="checkbox" checked={autoSync}
            onChange={e => { setAutoSync(e.target.checked); setSyncState(null); }}/><span className="box" aria-hidden>✓</span>Auto-sync to dialogue</label>
          {syncState && syncState.url === syncUrl && <small role="status">
            {alignedSubtitle ? 'Timing adjusted to the selected audio.' : 'Analyzing dialogue timing…'}</small>}
          <div className="sync-buttons">
            <button className="btn small" onClick={() => delayBy(-0.5)} title="Show captions 0.5 s earlier">− 0.5 s</button>
            <input type="range" min={-10} max={10} step={0.25} value={subtitleDelay} aria-label="Subtitle timing offset in seconds"
              style={{ '--played': `${((subtitleDelay + 10) / 20) * 100}%` } as React.CSSProperties}
              onChange={e => setSubtitleDelay(Number(e.target.value))}/>
            <button className="btn small" onClick={() => delayBy(0.5)} title="Show captions 0.5 s later">+ 0.5 s</button>
            <button className="btn small" onClick={() => setSubtitleDelay(0)}>Reset</button>
          </div>
          <small>Negative shows captions earlier, positive later. Only the display changes, not the subtitle file.</small>
        </div>}
      </section>}
    </div>
    <dialog ref={exitDialogRef} className="dialog" aria-labelledby="player-exit-title">
      <h2 id="player-exit-title">Leave playback?</h2>
      <div className="actions">
        <button className="btn" autoFocus onClick={() => exitDialogRef.current?.close()}>Keep watching</button>
        <button className="btn primary" onClick={onClose}>Back to library</button>
      </div>
    </dialog>
  </div>;
}
