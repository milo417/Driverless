# HIDAPI public headers

Unmodified public API declarations from installed Homebrew HIDAPI **0.15.0** (`/opt/homebrew/opt/hidapi/include/hidapi`). No HIDAPI implementation or binary is vendored. The native inspector implementation is independent.

Upstream: [libusb/hidapi, release hidapi-0.15.0](https://github.com/libusb/hidapi/tree/hidapi-0.15.0). Header version macros and the installed `hidapi.pc` both report 0.15.0. The vendored files match the installed headers byte for byte:

| File              | SHA-256                                                            |
| ----------------- | ------------------------------------------------------------------ |
| `hidapi.h`        | `c9cef28c53a13a9403e54d5a8a099d51afff119ab04094df89356df0833a822e` |
| `hidapi_darwin.h` | `48854f6f6b612a90291c3de83a5755c2ed8642da173151a41377090821c39187` |

These headers are used only when compiling the strict test fake. Production compilation uses HIDAPI 0.15 or newer headers and dynamically links the corresponding library; the linker must resolve the inspector's needed symbols. The default developer build finds an existing installation. The build API and folder packager also accept an explicit matching include directory and library, as shown in the [fixed-source local build recipe](../../native/hidapi-build.md). Both headers match that pinned 0.15.0 source. Neither compilation path executes HID access.

HIDAPI permits a choice among BSD, GPLv3, or the original HIDAPI license. This project uses the BSD option. The original header copyright notices and all four corresponding upstream license files are preserved here: `LICENSE.txt`, `LICENSE-bsd.txt`, `LICENSE-gpl3.txt`, and `LICENSE-orig.txt`.
