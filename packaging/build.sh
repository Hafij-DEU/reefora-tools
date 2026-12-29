#!/bin/sh
# SPDX-License-Identifier: GPL-3.0-only
# Makes dist/reefora-tools-extension-VERSION.zip and dist/reefora-voice_VERSION_amd64.deb.
# usage: packaging/build.sh SPEECH_DIR WORK_DIR   (SPEECH_DIR: Piper with its voices)
set -eu
speech=$(realpath "$1"); work=$2
cd "$(dirname "$0")/.."
version=$(python3 -c 'import json; print(json.load(open("extension/manifest.json"))["version"])')
newest=$(python3 -c 'import json; print(json.load(open("extension/changelog.json"))["releases"][0]["version"])')
[ "$version" = "$newest" ] || { echo "changelog.json has no entry for $version" >&2; exit 1; }
voice=$(sed -n 's/^version = "\(.*\)"/\1/p' voice/Cargo.toml | head -1)
mkdir -p dist "$work"
CARGO_TARGET_DIR="$work/target" nice cargo build --release -q -j 11 --manifest-path voice/Cargo.toml
rm -f "dist/reefora-tools-extension-$version.zip"
(cd extension && python3 -m zipfile -c "../dist/reefora-tools-extension-$version.zip" *)

root="$work/deb"; rm -rf "$root"; umask 022
lib="$root/usr/lib/reefora-voice"; units="$root/usr/lib/systemd/user"; doc="$root/usr/share/doc/reefora-voice"
mkdir -p "$root/DEBIAN" "$lib" "$units/sockets.target.wants" "$doc"
cp -a "$speech/." "$lib/"
install -m755 "$work/target/release/reefora-voice" "$lib/"
install -m644 packaging/reefora-voice.socket packaging/reefora-voice.service "$units/"
ln -s ../reefora-voice.socket "$units/sockets.target.wants/"
install -m644 LICENSE "$doc/copyright"
[ -d packaging/licences ] && cp -r packaging/licences "$doc/"
cat > "$root/DEBIAN/control" <<C
Package: reefora-voice
Version: $voice
Architecture: amd64
Maintainer: Reefora project <reefora@localhost>
Depends: libc6, libstdc++6, libgcc-s1
Section: sound
Priority: optional
Installed-Size: $(du -sk "$root/usr" | cut -f1)
Description: Natural voices for the Reefora Tools extension
 Reads text aloud with the voices Amy and Ryan. Works on this computer only,
 starts when it is needed and stops by itself.
C
cat > "$root/DEBIAN/postinst" <<'P'
#!/bin/sh
# Ready at once, without signing in again.
for user in $(loginctl list-users --no-legend 2>/dev/null | awk '$1 >= 1000 { print $2 }'); do
  systemctl --user -M "$user@" daemon-reload 2>/dev/null || true
  systemctl --user -M "$user@" restart reefora-voice.socket 2>/dev/null || true
done
exit 0
P
cat > "$root/DEBIAN/prerm" <<'P'
#!/bin/sh
for user in $(loginctl list-users --no-legend 2>/dev/null | awk '$1 >= 1000 { print $2 }'); do
  systemctl --user -M "$user@" stop reefora-voice.socket reefora-voice.service 2>/dev/null || true
done
exit 0
P
chmod -R u=rwX,go=rX "$root"; chmod 755 "$root/DEBIAN/postinst" "$root/DEBIAN/prerm" "$lib/piper" "$lib/reefora-voice"
nice dpkg-deb --root-owner-group -Zxz -z1 --threads-max=11 --build "$root" "dist/reefora-voice_${voice}_amd64.deb" >/dev/null
(cd dist && sha256sum "reefora-voice_${voice}_amd64.deb" > "reefora-voice_${voice}_amd64.deb.sha256")
ls -la dist
