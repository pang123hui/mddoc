# ExternalLinkPolicy pure tests

Recorded 2026-11-09. This module validates a proposed external URL only. It never launches a browser, resolves DNS, performs a request, accesses the clipboard or shows a GUI. Passing validation is not user approval.

## API

`ExternalLinkPolicy.Validate(string input)` returns `ApprovedExternalLink(string Url, string Host)`, or throws `IOException` for invalid input. `MaxLength` is 4096 UTF-16 characters and applies to both input and canonical output.

The host must display the returned **Url** in a native confirmation with cancel as default, then pass that exact same **Url** to its fixed default-browser launcher only after approval. Host is the normalized hostname, without port/userinfo, for an additional prominent destination label. Never display the input while launching a different canonical value. No generic shell/command launcher is authorized by this API. Renderer `isTrusted` is only a UI filter and cannot replace native confirmation.

## Canonicalization and rejection

- Only explicit `http://` or `https://`, case-insensitive; nonempty host required.
- DNS names use ASCII/punycode, lowercased, with strict labels; a valid terminal DNS dot is retained. IDN lookalikes are not presented as Unicode hostnames. Unicode paths become escaped UTF-8.
- IPv6 is bracketed and normalized; scope/zone identifiers are rejected. IPv4 must already be ordinary canonical dotted decimal: shortened, integer, hex, octal and leading-zero aliases are rejected.
- Ports must be ASCII decimal 1–65535, at most five digits. Default ports are removed; nondefault ports remain in Url. Empty explicit port is rejected.
- Userinfo, percent-encoded authority, raw backslashes, raw double quotes/angle brackets/backticks, raw whitespace/control/format characters and malformed Unicode are rejected. No trimming silently changes the requested destination.
- Percent escapes must be complete hex triplets with valid UTF-8. Escaped controls including CR/LF/NUL/DEL, escaped Unicode format/direction characters, non-ASCII whitespace, and escaped backslashes are rejected. Escaped ASCII space `%20` is permitted and remains escaped. Escaped reserved punctuation is data in the URL, never a shell argument.
- Percent decoding is performed once for validation. `%250A` remains literal `%250A` in the displayed/launched URL; it is not changed to `%0A` or a newline. The receiving website may choose its own additional decoding, which this local policy cannot control.
- URI dot segments and default ports may normalize. The confirmation always shows the actual normalized destination. Empty query/fragment are preserved. No raw-input “friendly” link text may replace the confirmed Url.
- Localhost/private network hosts are not blocked: this is explicit user-confirmed navigation, not an automatic network fetch. The host still requires confirmation for each launch. This policy makes no claim that a domain is trustworthy, that a destination has no redirects, or that DNS content is safe.

## Run

Use an existing SDK from the repository root:

    powershell -File prototypes/webview2-link-tests/run.ps1 -Dotnet SDK_PATH

The script disables certificate generation, first-run experience and telemetry, and isolates CLI/build outputs under test-output/webview2-link-tests. It installs no system component. The test project targets net8.0 and links only ExternalLinkPolicy.cs.

Final result: build succeeded with 0 warnings/errors; 31 tests passed, including 10,000 deterministic randomized malformed-input probes. Initial strict Uri.IsWellFormedOriginalString validation rejected an otherwise safe non-BMP Unicode path; the final policy validates raw characters/authority/escapes explicitly and canonicalizes that path, with the regression test retained.

Coverage: schemes/hosts, Unicode IDNs and lookalikes, IPv4 aliases, IPv6 and zones, default/explicit port boundaries, userinfo, escaped authority, DNS labels, raw/escaped controls and direction markers, malformed escapes/UTF-8, raw separator ambiguity, ordinary escaped space, nested encoding, unpaired surrogates, input/canonical expansion limits, empty query/fragment, path normalization, canonical idempotence and randomized inputs.

These are pure policy results, not verification of native confirmation, cancel behavior, Source/main-frame validation, navigation races, launcher failure handling, or actual system-browser navigation. Those remain host integration and native-interaction acceptance work.