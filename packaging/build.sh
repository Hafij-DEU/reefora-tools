#!/bin/sh
# SPDX-License-Identifier: GPL-3.0-only
# Makes dist/reefora-tools-extension-VERSION.zip.
set -eu
cd "$(dirname "$0")/.."
version=$(python3 -c 'import json; print(json.load(open("extension/manifest.json"))["version"])')
newest=$(python3 -c 'import json; print(json.load(open("extension/changelog.json"))["releases"][0]["version"])')
[ "$version" = "$newest" ] || { echo "changelog.json has no entry for $version" >&2; exit 1; }
mkdir -p dist
rm -f "dist/reefora-tools-extension-$version.zip"
(cd extension && python3 -m zipfile -c "../dist/reefora-tools-extension-$version.zip" *)
(cd dist && sha256sum "reefora-tools-extension-$version.zip" | tee SHA256SUMS)
