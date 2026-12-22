#!/usr/bin/env bash
# Copyright 2026 Arm Limited
# SPDX-License-Identifier: Apache-2.0
# Generated with AI

# Run on the target OS. The VS Code CLI installs into an isolated profile.
set -euo pipefail
target=${1:?Expected a VSIX target}
vsix=${2:?Expected a VSIX path}
root=$(mktemp -d "${RUNNER_TEMP:-${TMPDIR:-/tmp}}/sds-vsix.XXXXXX")
case "$target" in
    linux-x64|linux-arm64) archive=tar.gz ;;
    win32-x64|darwin-arm64) archive=zip ;;
    *) echo "Unsupported target $target" >&2; exit 1 ;;
esac
curl -fsSL --retry 3 "https://update.code.visualstudio.com/1.151.0/server-$target/stable" -o "$root/server.$archive"
if [[ "$target" == win32-x64 ]]; then
    vsix=$(cygpath -aw "$vsix")
    python -m zipfile -e "$root/server.zip" "$root"
elif [[ "$archive" == zip ]]; then
    unzip -q "$root/server.zip" -d "$root"
else
    tar -xzf "$root/server.tar.gz" -C "$root"
fi
cli=$(find "$root" -path '*/out/server-main.js' -print -quit)
test -f "$cli"
node "$cli" --server-data-dir "$root/profile" --extensions-dir "$root/installed" \
    --install-extension "$vsix" --do-not-include-pack-dependencies
suffix=''
if [[ "$target" == win32-x64 ]]; then suffix=.exe; fi
for tool in sds-check sds-convert sdsio-server; do
    echo "Checking $tool on $target"
    "$root"/installed/arm.cmsis-sds-*/tools/"$tool$suffix" --help
done
