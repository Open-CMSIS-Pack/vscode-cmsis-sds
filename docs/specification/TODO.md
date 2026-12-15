# SDS Viewer Integration Status

**Updated 2026-12-03.** All SDS views mount the unmodified [CMSIS Timeline UI 0.1.0 release](https://github.com/Open-CMSIS-Pack/cmsis-timeline-ui/releases/tag/0.1.0). The extension supplies channel discovery and the SDS backend. The package owns the UI.

[SDS_BACKEND_SPECIFICATION.md](SDS_BACKEND_SPECIFICATION.md) remains authoritative for local file, timing, read-only and lifecycle policy. [OVERVIEW.md](OVERVIEW.md) defines the broader embedding/report scope. This status distinguishes implemented POC functionality from external release checks, known specification differences and deferred tag work.

## Implemented topics

| Topic | Implementation and evidence |
| --- | --- |
| POC cutover | All numeric/media sidebar items open System Analyzer. File-menu and Quick Open commands use the same path; former viewer command IDs forward for compatibility. Deprecated panel implementations, webview messaging, React/Ant Design UI, settings and bundles are removed. Activation/file/explorer regression tests cover every route and retained services. |
| Recording sets | Opening a channel discovers same-directory members with the same complete label, including ordinary recordings and files recorded during playback. The shared catalogue presents a channel group per member. Fit, navigation, per-stream inspection, live updates and offline capture use that set. |
| U1 playback and live lifecycle | The backend supplies original PCM, clipped playback, gaps, seeking, live catalogue changes and source retirement. The original UI uses the interval selected when playback starts. |
| U2 presentation/action ownership | The original UI renders signal lanes, audio and filmstrips. Desktop file actions go through the host. Production requirements for inline focus, native-action gating and in-panel video remain open. |
| U3 / R1 connection and state | Authenticated WebSocket carries data and UI events. Presentation choices remain session-only; restore state contains only version, source/configuration paths and live mode. Reconnect creates a new session; disposal revokes the binding. Endpoint forwarding and strict CSP are tested in the browser/host contract. Installed environment acceptance is listed separately below. |
| U4 portable export | Full opened recording capture preserves all signals, original samples/PCM/images, YAML, raw payloads, block order/timeslots, exact inspection and gap semantics. GUI state only initializes display, including visible streams, signals, interval, layers and marker. Single-file HTML and narrative reports open directly offline after source removal. Programmatic createReport supports explicit stream restriction, supplied source references and cancellation. |
| L1 catalogue/inspection | The catalogue supplies metadata, timing, header and content fields, class labels, fixed arrays and media descriptors. Backend clients can request bounded record pages and byte offsets. The packaged inspector uses unpaged requests. |
| L1 diagnostics | The backend reports locations and corrective guidance to Arm SDS diagnostics. The original UI receives summaries through its existing catalogue fields. Detailed diagnostic controls remain an upstream requirement. |
| L2 media | Local decoder timing and supported PCM/raster formats retained, with exact byte/pixel fixtures, bounded WAV/PNG/filmstrip requests and original-sample brightness. No timestamp rebasing. |
| L3 lifecycle | Static identity/integrity guards, bounded live prefix verification, partial-tail retry, replacement/reset and selected metadata refresh. Host-only explicit finalization never infers completion from idle time. Request cancellation and worker startup/shutdown have finite budgets. |
| L4 settings/files | Existing configuration, SDSIO, CSV, metadata and file actions retained. Obsolete viewer-only settings removed. Native exports use fixed format allowlists and host file dialogs; normal viewing does not write inputs or sidecars. |
| L5 resource limits | Finite index, payload, observation, decoded-pixel, inspection, capture, RPC/viewport/event queue and lifetime budgets. Cancelled work retains reservations until settled. Explicit overflow errors, no silent truncation. Reproducible benchmark script records fixture, latency, response size and memory. |
| L6 distribution | The original UI archive, lockfile hash and bundled notices; bundled local controller/worker/adapter/report runtime. Packaging rejects missing/stale assets, compile-only extension output, deprecated bundles and private scratch/diagnostic files. No upstream example package is a runtime requirement. |
| R4 metadata availability | Missing optional metadata exposes data_size. Missing/invalid explicitly configured metadata reports an error and never silently falls back. Discovery precedence and live-path stability are tested. |
| Original analysis | Bounded original-sample reads and exact-observation statistics; scalar and luma descriptors drive Spectrogram, Vector3D and SampleVectors. Connected/offline parity checks use original values rather than screen quantization. |
| Custom views | Explicit host registration accepts bounded bundled scripts through the shared registerView API. Mounts and exports snapshot modules; hidden views can be re-enabled offline. No recording/configuration script auto-loading. |
| Third-party embedding | Standalone example mounts two independent instances using only the UI package and generic backend. Browser acceptance exercises resize, navigation, disposal and binding revocation outside VS Code. |

## File framing clarification

The user confirmed that SDS is a sequence of timeslot, block size and payload repeated until EOF. The [SDS file-format documentation](https://arm-software.github.io/SDS-Framework/main/theory.html#file-format) defines the first two fields as little-endian u32 values. Block size bounds payload bytes; repeated fixed-layout content records are counted from that payload (after any explicitly declared metadata header). No separate count field or arbitrary variable-length field encoding is inferred. The former unconditional header-count warning requirement therefore does not apply to this format. Valid zero-byte blocks remain selectable and terminate prior observation/frame coverage.

## Remaining production environment checks

- [ ] Reproduce all platform builds in internal CI. A fresh isolated dependency install completed successfully after network approval; final source/package verification is recorded below.
- [ ] Complete installed remote extension-host forwarding/CSP acceptance. Automated forwarding tests do not substitute for a real remote host.
- [ ] Verify all platform SDS toolbox binaries in distributable VSIX packages. The pinned 3.2.0 release is unavailable; the user authorized the configured nightly for the Windows POC. Windows package and executable smoke checks passed using the user-selected nightly; other platforms remain CI acceptance checks.
- [ ] Establish production latency/memory thresholds on representative hardware and recordings. The included benchmark is reproducible measurement, not an approved performance SLA.

Desktop installed verification and final suite results are recorded below. POC cutover is authorized; these checks remain visible rather than being reported as completed.

## Deferred scope and unresolved upstream policies

The upstream tag schema is defined. Its local adoption, global class reconciliation, cross-stream diagnostic policies and tag-file creation remain deferred in the [backend compatibility notes](SDS_BACKEND_SPECIFICATION.md#compatibility-with-the-supplied-specifications). Tag actions are unavailable. The supplied [SDS view specification](SDS_VIEW_SPECIFICATION.md) retains its original recording-set/persistence/layout requirements as a reference; the POC follows the shared UI and local read-only policy.

Cross-device drift, dense-slice loss reporting, colliding tag labels and additional XY annotations/Line modes remain upstream decisions. No unsupported protocol behavior is invented for them.

## Validation

The production build passed all 516 unit tests and all 72 Playwright tests with the original UI. Browser coverage includes opening ordinary and playback members as one set, querying individual groups, and reopening a grouped HTML report offline after removing the source files. TypeScript, ESLint and Markdown checks passed. Windows package checks compared all 13 installed UI package files to the supplied archive, verified the bundled browser assets and checked the four nightly toolbox executables.

`npx tsx scripts/benchmark-system-analyzer.ts` measured a 4 MiB/128-block live fixture with 2,096,640 observations, 20 refresh/request cycles, a 0.1-second viewport and 1,024 CSS pixels: open 13.55 ms, median viewport 1.70 ms, maximum 6.23 ms, maximum adapter JSON 4,268 bytes, peak RSS 101,842,944 bytes (growth 26,013,696), peak heap 12,221,368 bytes (growth 3,325,568). These measurements describe this fixture/environment and do not establish production performance thresholds.

## Windows POC toolbox

The Windows POC bundles the explicitly selected nightly toolbox `v3.1.0-35-g49b798a`. The toolbox came from workflow `build_sds-toolbox.yml`, run `47003356989` (31), commit `49b798a80b51235e1104e835023ecd8c89edf931`, artifact `15671251253`. Its archive digest and four executable hashes are recorded in [toolbox provenance](../toolbox-poc-provenance.json). The stable release manifest pin is retained; the release `3.2.0` was not available during this POC validation.

Packaging checks require the Analyzer, report and worker bundles, fonts and licenses. Windows packages include all four nightly executables.
