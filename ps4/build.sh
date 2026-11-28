#!/usr/bin/env bash
set -euo pipefail

root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
sdk=${PS4_HOMEBREW_SDK:?Set PS4_HOMEBREW_SDK to the pacbrew SDK directory}
work=${1:-"$root/releases/ps4-build"}
mkdir -p "$work"
work=$(cd -- "$work" && pwd)
source="$work/jtplay"
revision=54dd2759f5f8bd1dc4f473fbdb49418567a11ec1
if [[ ! -d "$source/.git" ]]; then
  git init --quiet "$source"
  git -C "$source" fetch --depth 1 https://github.com/ps4-homebrew-dev/jtplay.git "$revision"
  git -C "$source" checkout --quiet --detach FETCH_HEAD
fi
test "$(git -C "$source" rev-parse HEAD)" = "$revision"

python3 - "$root" "$source" <<'PY'
import json
import subprocess
import sys
from pathlib import Path
from urllib.parse import urlsplit

root, source = map(Path, sys.argv[1:])
gateway = json.loads((root / "desktop/release-target.json").read_text())["url"].rstrip("/")
url = urlsplit(gateway)
if url.scheme != "https" or not url.hostname or url.path or url.username or url.password or url.query or url.fragment:
    raise SystemExit("Expected a CrimsonFin HTTPS origin")

plugins = source / "plugins"
for plugin in plugins.glob("*.js"):
    plugin.unlink()
plugin = (root / "ps4/crimsonfin.js").read_text().replace('"__CRIMSONFIN_GATEWAY__"', json.dumps(gateway))
(plugins / "crimsonfin.js").write_text(plugin)
cmake = source / "CMakeLists.txt"
original = subprocess.check_output(["git", "show", "HEAD:CMakeLists.txt"], cwd=source, text=True)
cmake.write_text(original.replace("TITLE jtplay", "TITLE CrimsonFin")
    .replace("TITLE_ID BREW04327", "TITLE_ID CRFN02521")
    .replace("IV0000-BREW04327_00-JTPLAY0000000000", "IV0000-CRFN02521_00-CRIMSONFIN000000"))
player = source / "src/player.cpp"
original_player = subprocess.check_output(["git", "show", "HEAD:src/player.cpp"], cwd=source, text=True)
needle = '    {"network-timeout", "30", false},'
assert needle in original_player
player.write_text(original_player.replace(needle, needle + '\n    {"tls-verify", "yes", false},', 1))
subprocess.run(["convert", str(root / "build/icon.png"), "-resize", "512x512", "PNG32:" + str(source / "sce_sys/icon0.png")], check=True)
subprocess.run(["convert", str(root / "build/icon.png"), "-resize", "480x480",
    "-background", "#181017", "-gravity", "center", "-flatten", "-extent", "1920x1080",
    "PNG24:" + str(source / "sce_sys/pic1.png")], check=True)
PY
cmake -S "$source" -B "$work/build" -DCMAKE_TOOLCHAIN_FILE="$sdk/toolchain/orbis.cmake" -DJTPLAY_WERROR=OFF -DCMAKE_BUILD_TYPE=Release
cmake --build "$work/build" --parallel "${PS4_BUILD_JOBS:-4}"
cp "$work/build/IV0000-CRFN02521_00-CRIMSONFIN000000.pkg" "$work/CrimsonFin-PS4-preview2.pkg"
