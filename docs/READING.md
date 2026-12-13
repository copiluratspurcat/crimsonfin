# Reading library

The Books tab contains Books, Comics and Manga shelves. FileList search supports
Movie, Show, Book, Manga and Comic Book. Reading categories are FileList 29 (Books)
and 16 (Docs); FileList does not expose separate comic/manga categories, so use a
title or author to narrow results. The chosen type controls storage. Cartoons and
anime are included in both movie/show searches because those categories mix formats.

Configure comma-separated paths in `MEDIA_BOOK_DIRS`, `MEDIA_COMIC_DIRS`, and
`MEDIA_MANGA_DIRS`. Like video destinations, these must be writable directories on
mounted `/mnt/<drive>/...` media drives. Reading content is shared by signed-in
CrimsonFin users. Administrators alone queue downloads; members can submit requests.
Completed files appear automatically, without a Jellyfin scan. Archives containing
only a generic ZIP/RAR bundle must be unpacked by the administrator; downloads accept
PDF, EPUB, CBZ, CBR, MOBI and AZW3 plus harmless text/image metadata, not executables.

The embedded reader supports chapter/page selection, font size, night mode for
reflowable text, reading direction controls for comics, and reading position saved
per account and title on the gateway. Progress and Continue reading synchronize across devices using the same account. Existing browser bookmarks import once when no server bookmark exists; open the updated app on the original device to import them.
PDF pages render as images; text search/selection is not implemented. Files over
512 MB, encrypted/DRM books, and oversized archives are rejected by the reader.
MOBI/AZW3 are supported by the upstream engine but have not been tested with live
tracker files. The browser test generates original EPUB, PDF, CBZ and CBR fixtures.

## Open-source components

- Foliate-js (MIT), pinned to `78914aef4466eb960965702401634c2cb348e9b1`:
  https://github.com/johnfactotum/foliate-js
- PDF.js (Apache-2.0), zip.js (BSD-3-Clause), fflate (MIT), node-unrar-js
  (MIT plus the bundled UnRAR restriction against developing a RAR archiver).
  Exact npm versions are pinned in package.json/package-lock.json. License texts
  ship at `/licenses/` with the web client.

Local Foliate patches: npm imports for zip.js/fflate; archive entry/size limits;
`allow-scripts` removed from both frame renderers; PDF adapter replaced by lazy
canvas rendering without PDF scripting or external links. Keep those changes when
updating the vendored engine. Chromium-based clients are the tested target; removing
`allow-scripts` can affect older WebKit implementations.

The gateway requires authentication for catalog/files, serves only catalog IDs and
reading formats, blocks symlinks, skips incomplete downloads, and does not expose
filesystem paths. Content is served as attachment bytes and rendered in sandboxed
frames. Keep the main CSP, including no blob/inline script permission. WASM is
allowed for the bundled CBR decoder, not JavaScript eval.

Verification: `npm test`, `python3 -m unittest discover -s tests -p 'test_*.py'`,
`npm run typecheck`, `npm run build`, `npm run test:visual`, and
`node tests/visual/reading.mjs` with `CRIMSONFIN_BROWSER` set to Chromium.

## Covers and reader controls
PDF pages and comics have 50–400% page zoom and a reset-to-fit button. Night mode
changes the reader background while preserving comic page colors. EPUB text keeps
font-size controls and a dark background.

PDF artwork uses exact normalized-title Open Library matches, which may represent
another edition. EPUB/CBZ covers use existing embedded artwork. Missing covers keep
the format placeholder; no first-page PDF fallback or AI-generated artwork is used.
Cover extraction requires Python 3 and ImageMagick; PDF reading requires Poppler.
Tests discover Python 3 and installed/cached Chromium automatically.

## Website downloads and series grouping (2.5.34)
The Books sidebar embeds chapter lookup and download controls for the unmodified
[Manga Downloader CLI v28.2.0](https://github.com/elboletaire/manga-downloader/releases/tag/v28.2.0)
(AGPL-3.0). It supports manga and image-based comics, with CBZ, PDF or EPUB output.
It does not search for prose books; use the existing FileList search for those.
The old purchase/catalog links have been removed.

Install the upstream CLI separately and set `MANGA_DOWNLOADER_BIN` to its absolute
executable path. Optionally set `MANGA_DOWNLOADER_HOME` to an isolated writable
configuration directory. On hoesmad these are `~/.local/lib/manga-downloader/manga-downloader`
and `~/.local/state/crimsonfin-manga-downloader`. The Linux amd64 v28.2.0 archive
SHA-256 is `564bdff809f40a217151203055c807b63e470d18fdd99ef378c21d19b5dfb529`.
The CLI remains outside gateway updates. Its LICENSE ships beside the executable;
the UI links to upstream source. The supported-host JSON comes from that version's
README table; update it alongside future CLI upgrades.

Administrators paste a supported HTTPS series URL, look up chapters, select a range
(such as `1-10,12` or `all`), and choose Manga/Comics and a file format. Locked chapters
are skipped. Source availability and browser challenges can prevent downloads.
One lookup/download runs at a time; previews are bound to the signed-in account.
Inputs are validated, source hosts are allowlisted and DNS is checked for public
addresses before launching the CLI without shell interpolation. The upstream CLI's
subsequent redirects/image requests are not isolated by a network sandbox.

Files stage in hidden directories under configured media roots and appear only after
the command succeeds. A disk-space guard stops downloads below 1 GiB free; jobs time
out after one hour. Retrying an identical completed selection is rejected. Different
overlapping chapter ranges can produce duplicates. Restarted downloads are marked
interrupted; their hidden `.reading-download-*` directories may require administrator
cleanup once no jobs are active. A failed command removes its staging directory.

Numbered comic issues and explicit volume/chapter markers group under one expandable
series card, sorted numerically. Files and IDs remain unchanged, preserving bookmarks.
Unnumbered titles remain separate; this is filename-based grouping, not metadata lookup.
Continue reading shows the most recently read volume of each series.

Verified: live Webtoon chapter listing and one CBZ download with valid ZIP contents; fake-subprocess staging/storage and permission
tests; PC/TV lookup, queue, series expansion, reader opening and account resume tests.
