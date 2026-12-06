## 0.8 update
32 tests now pass. JPEG EXIF orientations 1-8 are validated and normalized to PNG; 5-8 swap output dimensions. Duplicate EXIF segments/tags, malformed orientation fields and invalid offsets are rejected. Four-corner non-square fixtures cover all eight transforms and big/little endian data. Other historical format/ICC limitations remain.

# ImageCodec pure tests

Recorded 2026-11-09. Windows-only .NET 8 test executable using the existing System.Drawing implementation, no third-party packages and no GUI windows. It links only ../webview2/ImageCodec.cs. All images are generated synthetic bytes in memory.

Run from the repository with an existing SDK:

    powershell -File prototypes/webview2-image-tests/run.ps1 -Dotnet SDK_PATH

The script isolates build/CLI outputs under test-output/webview2-image-tests, disables first-run certificate generation and telemetry, and does not install a runtime or modify certificates. Final recorded run: build succeeded with 0 warnings/errors; 28 tests passed. Console PASS lines identify each case. Re-run on a new machine; this record is not a promise of identical codec behavior on every Windows version.

## API and budgets

- ImageCodec.Inspect(byte[]) returns ImageInfo(Width, Height, IsPng) after bounded structure checks, without creating a bitmap. Hosts should apply remaining batch pixel budgets before Decode.
- ImageCodec.Decode(byte[]) revalidates and returns DecodedImage(Png, Width, Height).
- Input and encoded output each <=4 MiB, each edge <=4096, pixels <=16,000,000. A stream enforces output size during native encoding, not after unlimited allocation. Host owns batch count/byte/pixel and filesystem limits.

## Supported stage

Static PNG (including Adam7) and 8-bit baseline/progressive grayscale or three-component JPEG. PNG chunk boundaries/order/critical types/CRC, exact bounded scanline lengths/filter bytes and Adler32 are checked before native decode. JPEG segment boundaries, SOF/SOS/EOI, DQT/DHT/DRI structure and scan parameters are checked. Dimensions are rechecked after native decode and drawing forces pixel decode into a fresh bitmap. Metadata is stripped before native decode to avoid expanding unneeded text/ICC payloads; validated JFIF/Adobe color indicators are retained. PNG output comes from a new bitmap.

APNG, GIF, SVG, JPEG MPF/multi-picture, non-baseline/progressive JPEG coding, four-component/CMYK JPEG and PNG eXIf are rejected. JPEG EXIF orientation 1 is allowed and stripped; rotated orientations 2–8 or malformed orientation metadata are explicitly rejected. Users must normalize orientation before import. ICC/color metadata is removed; color-managed fidelity is not promised.

## Limits of validation

System.Drawing/GDI+ can tolerate some corrupt JPEG entropy data. This implementation performs structural checks and forced decoding, not a full independent Huffman/arithmetic image decoder or a forensic corruption validator. PNG Deflate uses the platform implementation with exact geometry and checksum verification; it is not an independent proof of canonical compressed-bitstream consumption. Do not claim every malformed bitstream is rejected. No GUI/visual fidelity acceptance is provided here. A positive progressive-JPEG fixture remains to be added; its parser path exists but this suite generates baseline JPEG only.

## Coverage

Valid PNG/JPEG roundtrip, Inspect dimensions, unsupported formats, null/short/oversized input, PNG CRC/chunk/truncation/trailing data, dimension bombs, filters/decompressed size, duplicate header/unknown critical chunk, APNG/eXIf, invalid palette/transparency, metadata removal, compressed checksum, JPEG EOI/segment/entropy/dimension errors, EXIF/MPF rejection, DHT/DQT/DRI errors, valid Adam7, stream limits and actual noisy-JPEG-to-PNG output overflow, equal read/write budgets, repeated decode disposal (GDI handle count).

The handle-count check covers unmanaged GDI handles in this process, not a complete heap or long-duration memory benchmark. Output-overflow testing uses only generated noise and never writes images to a user directory.