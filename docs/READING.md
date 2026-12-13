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

## Covers and reader controls (2.5.31)
PDF pages and comics have 50–400% page zoom and a reset-to-fit button. PDF pages
are displayed individually. Night mode darkens raster pages; EPUB text keeps
font-size controls and a dark background.

The gateway caches PDF first-page thumbnails and raster covers from EPUB/CBZ
archives in `data/reading-covers`. It uses `pdftoppm`, Python 3 and ImageMagick
`convert`. Cover failures retain the format placeholder; no remote title match
is guessed. The endpoint requires the same login as the reading library.

Manga discovery links include MangaKatana's public directory and GlobalComix's
PDF download catalog. These links do not automatically download chapters.
Eligible GlobalComix PDFs can be placed in a configured Manga folder.

Tests discover Python 3 and an installed/cached Chromium browser automatically.
Override the latter with `CRIMSONFIN_BROWSER` if needed.

- PDF artwork now first uses a rate-limited, exact normalized-title Open Library search and caches a matching cover. Matching is at work/title level, so the cover may depict a different edition. Falls back to the first PDF page. Verified Metro 2034 artwork.
