# CrimsonFin for PS4 preview

Install `CrimsonFin-PS4-preview2.pkg` using Package Installer on a PS4 that
already runs your GoldHEN setup. Launch **CrimsonFin** and enter your
CrimsonFin credentials in **Settings → CrimsonFin**, then open **Sources →
CrimsonFin**. Use a regular viewer account. The account password is masked
in the UI and saved in the console app's local settings.

| DualShock 4 | Action |
|---|---|
| D-pad | Move focus. Left and right seek during fullscreen playback. |
| Cross | Open, play, or select. Shows playback buttons during fullscreen playback. |
| Circle | Go back or dismiss a menu. Hold to stop playback. |
| Square | Play or pause during playback. |
| Triangle | Open menus while the video keeps playing. |
| Options | Open the options or playback menu. |
| L1 / R1 | Page through lists or jump to the previous or next chapter or item. |

The preview uses the existing CrimsonFin gateway for sign-in, Movies, Shows,
episodes, search, the Favorites listing and the Continue Watching listing.
It sends the gateway session cookie on stream requests. The native player
provides fullscreen playback, subtitle and audio track controls, seeking,
local resume, and next/previous within a playback queue. Its local resume
does not update the server. CrimsonFin's custom intro/outro markers,
localized title switch, subtitle alignment, media requests, admin tools,
and app updates still need native UI work.

## Build

Use the [pacbrew SDK v0.9.1](https://github.com/ps4-homebrew-dev/pacbrew/releases/tag/v0.9.1),
LLVM/Clang/LLD 21, CMake, Git, Python 3, and ImageMagick. Set
`PS4_HOMEBREW_SDK` to the SDK directory. If you unpack the SDK in a
non-default location, normalize hardcoded library paths in the SDK's
pkg-config files to `/usr/lib/` so pkg-config can apply the sysroot.

    bash ps4/build.sh

The build uses [jtplay](https://github.com/ps4-homebrew-dev/jtplay) at
`54dd2759f5f8bd1dc4f473fbdb49418567a11ec1` under GPL-3.0. The script
applies CrimsonFin branding and adds its gateway integration. SDK and
dep­endency sources are available through the pacbrew release repository.

### Compatibility package

After the default build, set `PS4_PKGTOOL` to the path to the Linux
PkgTool.Core 0.2.231 binary from LibOrbisPkg and run:

    bash ps4/repack.sh releases/ps4-build/build/jtplay_app0 releases/ps4-build

The older PkgTool runtime needs OpenSSL 1.1 available to that process.
The alternate package uses game metadata with default attributes, a 24-bit
icon, and LibOrbisPkg packaging and validation. The build is an install
candidate. It has passed offline package validation and extraction.
