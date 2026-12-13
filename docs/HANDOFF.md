# Handoff: current state of work

_Last updated: 2026-12-13. Update this file at the end of every work session (see `AGENTS.md`)._

## Release and deployment

The owner has authorized publishing and deploying completed CrimsonFin updates
without waiting for a separate request. Verify the change, bump the package and
lockfile versions before merging the release PR, and start deployment to
hoesmad as soon as verification passes. Main triggers the release workflow and
the server updater tracks the latest stable GitHub Release. Verify the published
tag and update assets, the deployed gateway version, and the public health
endpoint before reporting success.

## Unreleased (fix/filelist-cartoon-category)

- Include FileList category `15` (`Desene` / `Cartoons` / `Animation`) in default
  FileList search (`server/filelist-categories.mjs`) and update the FileList search
  UI copy in `web/src/requests.tsx` to mention cartoons. Deployed directly to
  `~/CrimsonFin-Client` and restarted `crimsonfin.service` on `hoesmad`.

## Release 2.5.27

CrimsonFin shows only English and Romanian subtitles in playback, settings,
and title details. A retired preference falls back to the current EN/RO
setting. Existing subtitle files are untouched. English dubs for non-English
episodes should appear as optional audio tracks, with original audio first
and only standalone audio downloaded for separate-source fallback. No
reachable standalone source for BAKI is configured.

## Release 2.5.26

The marker endpoint reads both timestamp formats from Intro Skipper, preserves
a detected opening at zero, and continues checking chapters when an optional
provider is temporarily unavailable. Chapter fallback recognizes title sequences
and common opening and ending labels across the library.

Intro Skipper 1.10.11.24 was introduced on hoesmad for Jellyfin 10.11.11.
The daily scan and automatic analysis cover openings and credits, including
first episodes and specials. The first run was started for the full library.
BAKI's “Begin! The Centennial Tournament” had no available metadata markers
before the scan and received both a detected opening and end credits.

## Release 2.5.25

The optional standalone English dub importer writes one audio-only sidecar
beside an existing movie or episode. It verifies the provider ID, episode
numbers, durations and file streams and never queues torrents. The gateway
checks recent additions and items opened in CrimsonFin when a catalog is
configured. Tested in an isolated Jellyfin 10.11.11 library with real audio
and verified that HLS played the explicitly selected sidecar. See
[DUB_AUDIO.md](DUB_AUDIO.md) for the format. AniRaws exposed
no audio download for BAKI, and the hosts for other catalog entries did not
provide a verified direct audio URL from hoesmad. No production catalog
was configured and no live library files were changed.

## Release 2.5.24

Home, movie and series details, and episode descriptions use the
selected English or Romanian TMDB overview when available. A missing
translation falls back to the Jellyfin description. Verified both
languages on Home and Details for The Six Triple Eight using the
live Jellyfin and TMDB metadata.

For automatic fulfillment of an approved exact FileList match, prefer
a seeded release of the same title, scope, edition and quality when the
listing explicitly identifies the original audio and an English dub.
The original audio plays by default when Jellyfin exposes both tracks.
The English track remains available in Audio. The choice was tested
with fixtures without creating live downloads. No separate audio
catalog is configured, and the existing library was not backfilled.

## Release 2.5.23

Jellyfin renders selected ASS and SSA subtitle tracks into the HLS video so
their positions, colors, fonts and drawings survive. Auto prefers a default
styled track in the requested language over a plain copy, while keeping
non-forced tracks first. Plain text tracks continue through WebVTT. Styled
tracks use their original timing and appearance. Jellyfin encodes them at
the selected quality.
Verified on BAKI's “Defeat” with the Mokuba Medical Center sign at 16:21
using the live Jellyfin HLS stream. The Windows and physical Android TV
installations were not exercised.

## Release 2.5.22

The chapter fallback recognizes `Ending` and `Ending Credits`. Jellyfin
reports `Ending` at 20:36.04 for BAKI's “The Real Attack” and the next
chapter at 22:07.13, so Skip outro uses that range. Episode changes keep
the fullscreen element and desktop window state while resetting playback.
Verified with the gateway and Chromium suites and the native Electron window
on Linux. The Windows installation and playback of the real file in the
player were not exercised.

## Release 2.5.21

macOS DMGs support Apple Silicon and Intel. Both builds use the existing
desktop gateway configuration and have a native menu. macOS checks for
updates and links to the release. The DMGs use ad-hoc signing and lack Apple
notarization. The release checks both architectures on macOS runners.

## Release 2.5.20

The player uses Jellyfin MediaSegments for the selected media source, with
item, legacy Intro Skipper, and explicitly named chapter fallbacks. Intro
and outro ranges appear on the seek bar. A finite outro preserves any
post-credits scene, and an open-ended outro can advance to the next episode.
Autoplay starts its countdown only at playback end. Verified with Chromium
HLS fixtures and PC and TV browser layouts. Physical TV and the specific
episode from the user's screenshot were not tested.

## Release 2.5.19

Subtitle font sizes use the displayed video's width and height, excluding
letterboxing. The player recalculates them on resize and when the video's
intrinsic dimensions change. Normal, Large and Extra large retain separate
maximum sizes. Physical TV and Windows fullscreen remain unverified.

## Release 2.5.16

TMDB title lookup uses the original title when its language matches the
requested language and the translation field is blank.

## Release 2.5.15

Continue Watching keeps the latest CrimsonFin playback per series and account,
including replays of earlier episodes. Up Next stays separate. The player shows
Skip intro and Skip outro when markers exist, and Next episode when available.
The gateway force-starts incomplete qBittorrent downloads every 15 seconds.
Set `QBIT_FORCE_START_DOWNLOADS=false` to stop applying force start. EN/RO title
translations still require `TMDB_READ_ACCESS_TOKEN`; the switch explains the
Jellyfin title fallback when it is absent.

## Release 2.5.14

Completed requests clear automatically once qBittorrent confirms completion and
the selected video files exist at the expected sizes in the correct movie or
show library. Admins can delete a request alone in Review requests. Deleting a
torrent from Downloads also clears the requests linked to its exact hash.

## Release 2.5.13

FileList search and the admin release picker show readable titles, season or
episode where known, video quality, size and seed counts. The best seeded result
gets a badge only at ten or more seeders. The original release stays available
on hover and continues to identify the same request or download.

## Release 2.5.12

Admins can delete a torrent and its downloaded files from Downloads. A
confirmation names the selected release. The gateway validates its hash and
download location and asks qBittorrent to remove it with its files. Linked
download requests remain in history and can be retried.

## Release 2.5.11

English displays Jellyfin's localized name when a TMDB translation is unavailable.
The player mounts only the selected text track, activates it by element identity,
and tries another track in the preferred language if the first cannot load.

## Shared title and subtitle preference

Selecting EN or RO in the main menu also sets the player's automatic subtitle
language. The active preference appears in the Auto option. Users can still
pick a specific subtitle track or turn subtitles off in the player.

## Release 2.5.9

Includes the English and Romanian title switch, local-only Romanian subtitle
lookup, and a display fallback for recognizable release filenames. The fallback
does not alter the matching or artwork in Jellyfin. The gateway updater does
not copy the subtitle scripts, so switching the subtitle job requires a
separate service override and a verified local index and dump.

## English and Romanian titles

The top-right EN/RO switch changes displayed movie and show names and remembers the
choice on the device. Set `TMDB_READ_ACCESS_TOKEN` in the gateway's `.env` to enable both
localized titles for items with a Jellyfin TMDB ID. When a translation is missing,
CrimsonFin uses Jellyfin's localized title. The original title is only used if Jellyfin has no display name.
Search matching and sort order still follow Jellyfin. The live TMDB configuration
and a physical TV remain unverified.

## Release 2.5.8

The live FileList API returned valid rows with English labels such as Movies HD
and TV-Series HD. The gateway now accepts those aliases alongside Romanian
labels and IDs, with the same Movies, TV Shows, and Anime allowlist.

## Release 2.5.7

The release integrates the Spotlight redesign (#4), review fixes (#5), and
handoff tools (#6). PRs #5 and #6 originally merged into intermediate branches.
The FileList scope remains Movies, TV Shows, and Anime. The release workflow
pins the tag to the commit that built the assets.

## Local-only subtitles

The subtitle audit accepts `--local-only` to disable internet providers. It
requires a configured local metadata index and at least one dump. The
`scripts/build-opensubs-index.py` helper builds a Romanian-only index from the
published compressed metadata export.

## Verified
- Automated tests: `npm test` (46 pass, 1 skipped on Windows), `npm run test:py` (16), typecheck, build.
- `npm run test:visual`: 37 checks across the PC and TV layouts against the mock gateway.
- PC layout against the owner's real gateway, through the Vite proxy: browsing, paging, details,
  card menus, playback, artwork caching. The desktop Electron app was also run against it.

## Not verified yet
- **Android TV on a real device.** The TV layout has only been tested in a desktop browser with
  the TV user agent.
- **Skip intro / credits with real data.** That needs Jellyfin 10.10+ MediaSegments or the Intro
  Skipper plugin on the server; only mock data has been used.
- **Live deployment and device upgrade.** Verify the updater logs, the gateway version and served bundle, and client installation.
- **#5 against real services:** login throttling through Funnel, and qBittorrent request
  handling (removed torrents, interrupted searches).
- **The local OpenSubtitles dataset.** It isn't downloaded on the server yet. Setup is in the
  README ("Local OpenSubtitles dataset"); it needs about 160–200 GB plus the
  `subtitles_all.db` index. Its column names come from the scraper project's scripts, not
  from a real copy.

## Decisions and why (don't undo these without asking)
- **Login is username + password**, not a profile picker. This was the owner's explicit choice.
- **Readability first.** An earlier decorative "theatre" design was rejected as hard to read.
- **Login throttling is per username plus a global cap**, because every Funnel client shares
  `127.0.0.1`. The trade-off: someone who knows a username can block that one account for 15 minutes.
- **OpenSubtitles daily limit:** solved with the offline dataset instead of the API. Don't add
  scraping or API workarounds. It's still unknown which server component was hitting the limit
  (probably Jellyfin's own OpenSubtitles plugin).
- **Subtitle job cooldowns:** online providers 7 days, local dataset 30 days, tracked separately
  so a local miss doesn't block the online providers.
- **FileList categories** stay limited to Movies, TV Shows, and Anime. Untagged RSS
  entries are omitted because their category cannot be verified.
- **FileList search** is open to all signed-in users (the Requests page uses it), so they share
  the global hourly quota.

## Subtitle cue playback (2.5.29)
- Before a WebVTT track becomes visible, the player merges duplicate and continuous
  identical cues with the same layout. Distinct dialogue, text formatting and placement
  stay intact. ASS/SSA still use Jellyfin's styled renderer.
- Manual timing offsets use the prepared cue timings. Elapsed cues are hidden and
  restored when the offset changes back. Aligned captions require an explicit apply.
- The live Romanian track for BAKI's “The Real Attack” had 242 source cues and 199 after
  cleanup. Forward and backward seeks verified one active copy and the following line.

## Full release review (2.5.28)
- CI runs a clean npm install, the Node and Python suites, TypeScript checks and the Vite build.
- Desktop update checks use the official stable release redirect when GitHub REST rate-limits
  the client. Electron navigation and privileged IPC require a trusted app origin.
- The gateway enforces byte limits while reading HLS playlists and torrent files. It times out
  stalled playlist reads and upstream media headers. Invalid session cookies can be cleared.
- Subtitle alignment requires embedded audio. Selecting an external dub keeps the original
  caption timing. Torrent releases without video are rejected before qBittorrent.
- The episode metadata repair utility pages through the entire library.

## Ideas not started
- Run the Chromium smoke tests in CI.
- Player: Jellyfin PlaybackInfo / device-profile negotiation. The player always asks for HLS with
  H.264 + AAC at a chosen bitrate (`web/src/hls-url.ts`), so Jellyfin transcodes even when the
  device could play the file directly.

## Working setup
- Copy `.env.example` to `.env`. The owner shares secrets out of band; never commit them.
- UI work without a server: `npm run build && npm run mock`.
- UI work against the real gateway: `CRIMSONFIN_GATEWAY=https://<gateway host> npm run dev`,
  then sign in with your own Jellyfin account.
- Desktop app against the dev server: `CRIMSONFIN_DEV_URL=http://127.0.0.1:5173 npm run desktop:dev`
  (only works when unpackaged).

## Reading library (2.5.30)
- Added Books, Comics and Manga shelves, in-app Foliate/PDF.js reader and five-type FileList search/request routing. See docs/READING.md for formats and limits.
- Reader progress is browser-local. FileList groups reading releases in Books/Docs; chosen type sets the destination. Live API credentials verified; no real book download was queued for testing.
- Vite replaces Emscripten dynamic function wrappers with closures so CBR works under the existing strict CSP. Reader frames cannot run scripts.
- Live reading roots configured on ADATA and WD1TBLU. Release 2.5.30 deployment requested by owner.

## Reader controls and covers (2.5.31)
- Fixed-layout documents use fit-relative page zoom (50–400%) and a reset button; reflowable books retain font size controls. Night mode now filters PDF/comic page images and applies text styles after reader initialization.
- Authenticated cover endpoint extracts and caches PDF first pages and EPUB/CBZ raster covers. Requires Poppler pdftoppm, Python3 and ImageMagick convert (installed on hoesmad). Unsupported formats fall back to the format card. Jobs are serialized, timed out and bounded; failed covers are negatively cached.
- Added GlobalComix manga download link: eligible purchases provide PDFs for manual import into Manga roots. No third-party purchase/download API integration is claimed.
- Reader visual tests now exercise zoom/reset and Night on PC/TV, alongside EPUB/PDF/CBZ/CBR opening. Live Metro PDF cover extraction checked.

- Python test runner now discovers python3/python; browser tests discover the existing Puppeteer Chrome cache. No missing runtime dependencies remain on hoesmad; Pillow is not required by the cover pipeline.
- MangaKatana directory was reachable and offers title listings; no documented API found. Added external directory discovery link, not an automated downloader.

- PDF artwork now first uses a rate-limited, exact normalized-title Open Library search and caches a matching cover. Matching is at work/title level, so the cover may depict a different edition. Falls back to the first PDF page. Verified Metro 2034 artwork.

## Published artwork and manga downloads (2.5.32)
- Removed MangaKatana from the Books UI. Verified creator-hosted downloadable manga PDFs on itch.io (Get It Together!, To: You), plus GlobalComix eligible PDF purchases. These are download links, not an automated downloader. Star Fruit Books was checked but currently puts orders on hold, so it was not added.
- No AI cover generation exists or was used. PDF covers come from Open Library; removed the first-page thumbnail fallback. Existing embedded book artwork remains supported. Missing artwork retains the plain format placeholder.

## Account reading progress (2.5.33)
- Reading locations, PDF page numbers and Continue reading are now stored in SQLite per signed-in account. Local browser progress is imported only if the account has no existing bookmark; account progress wins on a new device.
- Open the updated app once on the device used previously to import its old local bookmarks. Progress never uploaded by an old client cannot be recovered remotely.
- Authenticated mutation-checked API, bounded payload validation, serialized client saves, visible sync failures, periodic shelf refresh. Tested separate sessions and account isolation.

## Embedded website downloader and grouped series (2.5.34)
- Replaced external purchase links with admin-only Manga Downloader chapter lookup/selection and CBZ/PDF/EPUB queueing. Manga and image comics are supported; prose books retain FileList.
- Installed upstream v28.2.0 outside the live app, verified release SHA-256, and checked a live Webtoon chapter list (652 chapters) and a single CBZ archive (8 valid entries, temporary validation only). See READING.md for configuration, staging, restart cleanup and source limitations.
- Numbered volumes/issues group into expandable series cards without moving files or changing bookmark IDs. Continue reading keeps the latest volume per series.
- Account progress from 2.5.33 is already live; original devices must open the updated app once to migrate previously local-only bookmarks.
