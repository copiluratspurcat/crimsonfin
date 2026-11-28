#!/usr/bin/env bash
set -euo pipefail

app=$(realpath "${1:?Pass the build/jtplay_app0 directory}")
output=$(realpath "${2:?Pass the output directory}")
sdk=${PS4_HOMEBREW_SDK:?Set the pacbrew SDK directory}
pkgtool=$(realpath "${PS4_PKGTOOL:?Set the path to PkgTool.Core}")
content=IV0000-CRFN02521_00-CRIMSONFIN000000
stage=$(mktemp -d)
trap 'rm -r "$stage"' EXIT
cp -a "$app/." "$stage/"
cd "$stage"
"$sdk/bin/orbis-mksfo" -i APP_TYPE=1 -i ATTRIBUTE=2 -i SYSTEM_VER=0 -i DOWNLOAD_DATA_SIZE=0 \
  -s4 CATEGORY=gd -s128 TITLE=CrimsonFin -s12 TITLE_ID=CRFN02521 -s48 CONTENT_ID="$content" \
  -s8 APP_VER=1.01 -s8 VERSION=1.01 sce_sys/param.sfo
convert sce_sys/icon0.png -background '#181017' -alpha remove -alpha off -strip PNG24:icon0.png
mv icon0.png sce_sys/icon0.png

python3 - <<'PY'
from pathlib import PurePosixPath
from xml.etree import ElementTree as ET

project = ET.parse("jtplay.gp4")
root = project.find("rootdir")
root.clear()
for file in project.findall("files/file"):
    parent = root
    for part in PurePosixPath(file.attrib["targ_path"]).parts[:-1]:
        child = parent.find(f"dir[@targ_name='{part}']")
        if child is None:
            child = ET.SubElement(parent, "dir", targ_name=part)
        parent = child
project.write("compat.gp4", encoding="utf-8", xml_declaration=True)
PY

mkdir package
export DOTNET_SYSTEM_GLOBALIZATION_INVARIANT=1
"$pkgtool" pkg_build "$stage/compat.gp4" "$stage/package"
"$pkgtool" pkg_validate "$stage/package/$content.pkg" | tee validation.log
if grep -Eq '\[(FAIL|ERROR)\]' validation.log; then exit 1; fi
cp "$stage/package/$content.pkg" "$output/CrimsonFin-PS4-compat.pkg"
