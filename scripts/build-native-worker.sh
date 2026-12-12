#!/usr/bin/env bash
# Build the native worker (dsh-ops-worker.exe) for Windows x64.
#
# The toolchain is a VS Build Tools install plus the Windows SDK *libraries* (um/x64 and
# ucrt/x64). Only the libraries are needed to link; they live outside the repository so a
# checkout stays small.
#
# Override the two roots if your machine keeps them elsewhere:
#   DSH_OPS_MSVC_ROOT  directory holding VC/Tools/MSVC/<version>   (default: /e/VS/BuildTools)
#   DSH_OPS_SDK_LIBS   directory holding "Windows Kits/10/Lib"     (default: /e/VS/sdk-libs)
set -euo pipefail

MSVC_ROOT="${DSH_OPS_MSVC_ROOT:-/e/VS/BuildTools}"
SDK_LIBS="${DSH_OPS_SDK_LIBS:-/e/VS/sdk-libs}"

newest_dir() {
    # Sort by version, highest last; pick it.
    find "$1" -mindepth 1 -maxdepth 1 -type d -printf '%f\n' 2>/dev/null | sort -V | tail -1
}

MSVC_BIN_ROOT="$MSVC_ROOT/VC/Tools/MSVC"
[ -d "$MSVC_BIN_ROOT" ] || { echo "build-native-worker: no MSVC under $MSVC_BIN_ROOT (set DSH_OPS_MSVC_ROOT)" >&2; exit 2; }
MSVC_VERSION="$(newest_dir "$MSVC_BIN_ROOT")"
MSVC="$MSVC_BIN_ROOT/$MSVC_VERSION"
[ -x "$MSVC/bin/Hostx64/x64/link.exe" ] || { echo "build-native-worker: link.exe missing under $MSVC" >&2; exit 2; }

LIB_ROOT="$SDK_LIBS/Windows Kits/10/Lib"
[ -d "$LIB_ROOT" ] || { echo "build-native-worker: no SDK libraries under $LIB_ROOT (set DSH_OPS_SDK_LIBS)" >&2; exit 2; }
UM_VERSION="$(newest_dir "$LIB_ROOT")"
UM_X64="$LIB_ROOT/$UM_VERSION/um/x64"
[ -d "$UM_X64" ] || { echo "build-native-worker: no um/x64 under $LIB_ROOT/$UM_VERSION" >&2; exit 2; }
# The universal CRT ships under its own version (22621 in the payload this repo was built with).
UCRT_DIR_CANDIDATES="$(ls -d "$LIB_ROOT"/*/ucrt/x64 2>/dev/null | sort -V || true)"
[ -n "$UCRT_DIR_CANDIDATES" ] || { echo "build-native-worker: no ucrt/x64 under $LIB_ROOT" >&2; exit 2; }
UCRT_X64="$(printf '%s\n' "$UCRT_DIR_CANDIDATES" | tail -1)"

export PATH="$MSVC/bin/Hostx64/x64:$PATH"
export LIB="$(cygpath -w "$UM_X64");$(cygpath -w "$UCRT_X64");$(cygpath -w "$MSVC/lib/x64")"
export CARGO_TARGET_X86_64_PC_WINDOWS_MSVC_LINKER="$(cygpath -w "$MSVC/bin/Hostx64/x64/link.exe")"

repo_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

# link.exe writes its temp files where TEMP points. Under the DSH file sandbox that is
# %LOCALAPPDATA%\Temp, which child processes cannot write: the build then dies with
# LINK : fatal error LNK1104: cannot open file '...\Temp\lnk{...}.tmp'. Probe first and
# fall back to a directory inside the checkout.
if [ -z "${TEMP:-}" ] || ! ( : > "${TEMP}/.dsh-ops-link-probe" && rm -f "${TEMP}/.dsh-ops-link-probe" ) 2>/dev/null; then
    build_tmp="$repo_root/native/target/build-tmp"
    mkdir -p "$build_tmp"
    export TMPDIR="$build_tmp"
    export TEMP="$(cygpath -w "$build_tmp")"
    export TMP="$TEMP"
    echo "build-native-worker: TEMP is not writable, linking with $build_tmp"
fi

cd "$repo_root/native"

echo "build-native-worker: MSVC $MSVC_VERSION, um $UM_VERSION, ucrt $(basename "$(dirname "$(dirname "$UCRT_X64")")")"

# `bash scripts/build-native-worker.sh test [crate|--all]` runs the Rust suite with the
# same toolchain. Without it the tests are unreachable from a Git Bash shell: a bare
# `cargo test` picks up Git's `link` and fails with "link: extra operand".
if [ "${1:-}" = "test" ]; then
    shift
    if [ "${1:-}" = "--all" ] || [ "$#" -eq 0 ]; then
        cargo test --release --offline
    else
        args=()
        for crate in "$@"; do args+=("-p" "$crate"); done
        cargo test --release --offline "${args[@]}"
    fi
    exit $?
fi

# install: build (unless DSH_OPS_SKIP_BUILD=1), copy the payload into runtime/win32-x64 and
# PROVE the copy landed. A receipt naming a hash the payload does not have is how a missing
# payload survives every suite run: the doctor check reads the receipt, not the file (2026-12-12).
install=0
if [ "${1:-}" = "install" ]; then install=1; shift; fi

if [ "${DSH_OPS_SKIP_BUILD:-0}" = "1" ]; then
    echo "build-native-worker: reusing the existing binary (DSH_OPS_SKIP_BUILD=1)"
else
    cargo build --release
fi

binary="target/release/dsh-ops-worker.exe"
[ -f "$binary" ] || { echo "build-native-worker: no binary at $binary" >&2; exit 1; }
built_sha="$(sha256sum "$binary" | cut -d' ' -f1)"
echo "build-native-worker: $binary $(stat -c %s "$binary") bytes"
echo "build-native-worker: sha256 $built_sha"

if [ "$install" = "0" ]; then
    echo "build-native-worker: copy it over runtime/win32-x64/dsh-ops-worker.exe and update provenance.json, or run: bash scripts/build-native-worker.sh install"
    exit 0
fi

runtime_dir="$repo_root/runtime/win32-x64"
target="$runtime_dir/dsh-ops-worker.exe"
receipt="${DSH_OPS_PROVENANCE:-$runtime_dir/provenance.json}"

# Keep the payload that is already installed: if the receipt disagrees with the new build,
# the tree is put back exactly as it was instead of being left with a hash the receipt denies.
backup="$target.install-bak"
had_payload=0
if [ -f "$target" ]; then
    cp -f "$target" "$backup" && had_payload=1
fi
restore_payload() {
    if [ "$had_payload" = "1" ]; then
        mv -f "$backup" "$target"
    else
        rm -f "$target"
    fi
}

cp -f "$binary" "$target" || {
    echo "build-native-worker: cannot write $target" >&2
    echo "build-native-worker: a resident worker usually holds it; run: taskkill /IM dsh-ops-worker.exe /F, then retry" >&2
    exit 4
}
landed_sha="$(sha256sum "$target" | cut -d' ' -f1)"
[ "$landed_sha" = "$built_sha" ] || {
    echo "build-native-worker: the copy landed as $landed_sha, the build is $built_sha" >&2
    exit 5
}
[ -f "$receipt" ] || {
    echo "build-native-worker: no receipt at $receipt; write one whose sha256 is $landed_sha" >&2
    exit 6
}
receipt_sha="$(node -e 'const fs=require("node:fs");const j=JSON.parse(fs.readFileSync(process.argv[1],"utf8"));process.stdout.write(String(j.sha256||""))' "$(cygpath -w "$receipt")")"
if [ "$receipt_sha" != "$landed_sha" ]; then
    restore_payload
    echo "build-native-worker: the build is $landed_sha but $receipt names ${receipt_sha:-nothing}" >&2
    echo "build-native-worker: the installed payload was left as it was; update the receipt (sha256, note, toolchain) first" >&2
    echo "build-native-worker: or pass DSH_OPS_PROVENANCE=<file> when the receipt lives elsewhere" >&2
    exit 3
fi
rm -f "$backup"
echo "build-native-worker: installed $target ($landed_sha); the receipt agrees"
