# Build the private Bridge with HIDAPI 0.15.0

This maintainer recipe builds the unchanged upstream macOS backend as an explicit input to the existing [folder packager](README.md#foreground-folder-package). It downloads no toolchain and installs only into a new local prefix. The resulting arm64 library and worker have an inspected macOS 12.0 minimum; the supplied official Node 22.23.3 binary retains its 11.0 minimum. These static facts do not qualify execution on macOS 12 or another system.

The earlier R25/R26 private packages used a Homebrew dylib with an actual macOS 26.0 minimum. That was an input property, not a fixed HIDAPI source requirement. This recipe selects 12.0 because the current [Apple Xcode 27 system requirements](https://developer.apple.com/support/xcode/) declare that deployment minimum. It does not establish that an 11.0 build would fail.

## Fixed source and local directories

Use upstream [HIDAPI 0.15.0](https://github.com/libusb/hidapi/tree/d6b2a974608dec3b76fb1e36c189f22b9cf3650c), commit `d6b2a974608dec3b76fb1e36c189f22b9cf3650c` (annotated tag object `dbff4ea89f55a572aeb0c53a7b32ea70853ec260`). The complete archive used here is:

- URL: `https://codeload.github.com/libusb/hidapi/tar.gz/d6b2a974608dec3b76fb1e36c189f22b9cf3650c`
- SHA-256: `a93a9bfb599831b82c6cef50f42359e0f5f31abfc8f6954862c328a464cbc4d0`
- Length: 364,135 bytes; 223 archive members.

Run these blocks in one shell with `set -eu`, stopping on any failed command. From the checkout, choose a fresh, absolute evidence directory outside tracked source and existing inputs. An existing directory is refused; after a failure, inspect the logs and choose a new directory rather than continuing with stale inputs. Keep source, build and installation separate:

```sh
set -eu
hidapi_work="$PWD/output/local-hidapi-macos12"
mkdir -p "$(dirname "$hidapi_work")"
mkdir "$hidapi_work"
mkdir "$hidapi_work/downloads" "$hidapi_work/source" "$hidapi_work/logs"
hidapi_commit=d6b2a974608dec3b76fb1e36c189f22b9cf3650c
hidapi_archive="$hidapi_work/downloads/hidapi-$hidapi_commit.tar.gz"
curl --fail --location --proto '=https' --tlsv1.2 \
  "https://codeload.github.com/libusb/hidapi/tar.gz/$hidapi_commit" -o "$hidapi_archive"
```

Validate the hash and every member before extraction. Reject links, special files, duplicate or escaping paths, and an unexpected top-level directory. Save a complete source inventory, rather than checking only the two headers:

```sh
python3 - "$hidapi_archive" "$hidapi_work/source" "$hidapi_work/SOURCE-FILES.json" <<'PY'
import hashlib, json, pathlib, sys, tarfile
archive, destination, inventory = map(pathlib.Path, sys.argv[1:])
expected = 'a93a9bfb599831b82c6cef50f42359e0f5f31abfc8f6954862c328a464cbc4d0'
assert hashlib.sha256(archive.read_bytes()).hexdigest() == expected
prefix = 'hidapi-d6b2a974608dec3b76fb1e36c189f22b9cf3650c'
with tarfile.open(archive) as tar:
    members = tar.getmembers()
    seen = set()
    for member in members:
        path = pathlib.PurePosixPath(member.name)
        assert not path.is_absolute() and '..' not in path.parts
        assert '\\' not in member.name and path.parts[0] == prefix
        assert member.name not in seen and (member.isfile() or member.isdir())
        seen.add(member.name)
    assert len(members) == 223
    assert sum(member.size for member in members) < 16 * 1024 * 1024
    assert not (destination / prefix).exists()
    tar.extractall(destination, members=members)
source = destination / prefix
files = {str(path.relative_to(source)): {
    'bytes': path.stat().st_size,
    'sha256': hashlib.sha256(path.read_bytes()).hexdigest()
} for path in sorted(source.rglob('*')) if path.is_file()}
inventory.write_text(json.dumps(files, indent=2) + '\n')
PY
hidapi_source="$hidapi_work/source/hidapi-$hidapi_commit"
```

Read the pinned root, `src` and `mac` CMake files before configuring. The [upstream CMake instructions](https://github.com/libusb/hidapi/blob/d6b2a974608dec3b76fb1e36c189f22b9cf3650c/BUILD.cmake.md) describe this backend. Preserve all four source license files; supply the complete `LICENSE.txt` and BSD notice to the package.

## Compile only the library

Use the existing local CMake and the absolute compiler selected by `xcrun`. Record their versions, SDK version/path and `SDKSettings.json` hash. This run used CMake 4.3.4, Apple clang 21.0.0 (`clang-2100.3.34.2`) and the macOS 27.0 SDK. Save the command argument arrays, `CMakeCache.txt` and complete logs; the verbose compile/link commands must contain the requested architecture, SDK and deployment target.

```sh
hidapi_cmake=/opt/homebrew/bin/cmake
hidapi_compiler=$(xcrun --find clang)
hidapi_sdk=$(xcrun --show-sdk-path)
"$hidapi_compiler" --version > "$hidapi_work/logs/clang-version.log"
"$hidapi_cmake" --version > "$hidapi_work/logs/cmake-version.log"
xcrun --show-sdk-version > "$hidapi_work/logs/sdk-version.log"
shasum -a 256 "$hidapi_sdk/SDKSettings.json" > "$hidapi_work/logs/sdk-settings.log"
"$hidapi_cmake" -S "$hidapi_source" -B "$hidapi_work/build" \
  -DBUILD_SHARED_LIBS=ON -DCMAKE_BUILD_TYPE=Release \
  -DCMAKE_OSX_ARCHITECTURES=arm64 -DCMAKE_OSX_SYSROOT="$hidapi_sdk" \
  -DCMAKE_OSX_DEPLOYMENT_TARGET=12.0 \
  -DCMAKE_INSTALL_PREFIX="$hidapi_work/localprefix" \
  -DCMAKE_C_COMPILER="$hidapi_compiler" -DCMAKE_SKIP_RPATH=ON \
  -DCMAKE_FRAMEWORK=OFF -DHIDAPI_BUILD_HIDTEST=OFF \
  -DHIDAPI_WITH_TESTS=OFF -DHIDAPI_ENABLE_ASAN=OFF \
  '-DCMAKE_C_FLAGS=-Wall -Wextra -Werror=unguarded-availability -Werror=unguarded-availability-new' \
  > "$hidapi_work/logs/configure.log" 2>&1
"$hidapi_cmake" --build "$hidapi_work/build" --target hidapi_darwin --verbose \
  > "$hidapi_work/logs/build.log" 2>&1
"$hidapi_cmake" --install "$hidapi_work/build" > "$hidapi_work/logs/install.log" 2>&1
```

Check each exit status before continuing. The local prefix contains the actual `lib/libhidapi.0.15.0.dylib`, symlink names, headers and CMake/pkg-config metadata. Do not run the library, `hidtest` or any production worker/controller. Normal CMake compiler probes compile simple programs; they do not access HID.

Use `file`, `otool -l`, `otool -L`, `nm -u` and `nm -gU` to record architecture, minimum OS, dependencies, imports and exports. Require thin arm64, actual 12.0 and no `LC_RPATH`; dependencies must be system libraries/frameworks. Confirm every `hid_*` call in `native/inspector.c` is exported, including descriptor/device-info retrieval, nonexclusive opening, Input/Output and Feature functions. Strict availability diagnostics do not by themselves prove the availability of every libc or compiler-generated import on an older OS; preserve the import listing for review.

Also check the existing worker without executing it, using the same headers and generated candidate facts:

```sh
mkdir "$hidapi_work/syntax"
node --input-type=module - "$hidapi_work/syntax/native-candidates.generated.h" <<'JS'
import { writeFileSync } from 'node:fs';
import { nativeCandidatesHeader } from './native/build.mjs';
writeFileSync(process.argv[2], nativeCandidatesHeader());
JS
"$hidapi_compiler" -std=c11 -Wall -Wextra -Wpedantic -Werror \
  -Wconversion -Wshadow -Werror=unguarded-availability \
  -Werror=unguarded-availability-new -arch arm64 -isysroot "$hidapi_sdk" \
  -mmacosx-version-min=12.0 -I "$hidapi_work/syntax" \
  -I "$hidapi_work/localprefix/include/hidapi" -fsyntax-only native/inspector.c \
  > "$hidapi_work/logs/worker-strict-syntax.log" 2>&1
```

Recompute the complete source inventory after the build and compare it with the saved one. Record hashes for the actual dylib, both installed headers, all source notices, compiler/SDK facts, cache and logs in a local `HIDAPI-BUILD.json` sidecar. This evidence identifies the supplied source/build inputs; the existing packager checks input hashes and Mach-O facts, but does not independently enforce that source provenance.

## Package and verify

This recipe uses the already verified standalone official arm64 Node 22.23.3 input, its complete LICENSE and [six-field provenance JSON](README.md#foreground-folder-package). The reviewed build reused those original inputs; it did not download another runtime. The packager supports other allowed Node inputs, but their actual minimum OS may differ and the package follows the maximum component floor. Freeze source documentation before making the final package so its source hashes describe the reviewed files. Choose a new output path:

```sh
npm run bridge:package -- \
  --output "$hidapi_work/production-final" \
  --node /inputs/node-extracted/bin/node \
  --node-license /inputs/node-extracted/LICENSE \
  --node-provenance /inputs/NODE-PROVENANCE.json \
  --hidapi-include "$hidapi_work/localprefix/include/hidapi" \
  --hidapi-library "$hidapi_work/localprefix/lib/libhidapi.0.15.0.dylib" \
  --hidapi-license "$hidapi_source/LICENSE.txt" \
  --hidapi-bsd-license "$hidapi_source/LICENSE-bsd.txt"
```

Inspect the ready folder without launching it. Require its exact 14-file inventory and manifest hashes, no symlinks, Node minimum 11.0, library/worker minimum 12.0, and manifest maximum 12.0. The copied dylib ID and worker dependency must be `@loader_path/libhidapi.0.dylib`, with no RPATH and only system dependencies otherwise. Verify all three code signatures statically. The builder changes only the library copy's ID/signature, signs the worker ad hoc, and preserves the original Node signature. Recheck original source and all supplied inputs for unchanged hashes; match the sidecar's input hashes to the package manifest.

Run the existing nine strict-fake package checks with explicitly supplied runtime inputs:

```sh
DRIVERLESS_PACKAGE_INPUTS_DIR=/absolute/runtime-inputs \
  node --test tests/native-bridge-package.test.mjs
```

These checks exercise relocation, loopback HTTP and process retirement with a fake backend. They do not load the source-built library. No production protocol, candidate, descriptor gate or browser behavior changes in this recipe. macOS 12/13/14/15/26 execution, dynamic loading, physical HID GET/SET/unplug, hosted HTTPS-to-loopback permission, Finder/Gatekeeper/notarization and persistence remain unverified.
