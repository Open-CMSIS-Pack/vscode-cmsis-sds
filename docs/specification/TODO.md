# SDS Data view integration status

See the [specification map](OVERVIEW.md#which-specification-to-use) for the shared viewer and protocol, and [package provenance](../system-analyzer-provenance.json) for the installed release.

The [SDS Data view specification](SDS_DATA_VIEW_SPECIFICATION.md) defines the required viewer behavior.
The [backend specification](SDS_BACKEND_SPECIFICATION.md) defines file handling and timing.

## SDS Data view gaps

| Requirement | Current behavior and remaining work |
| --- | --- |
| [View layout](SDS_DATA_VIEW_SPECIFICATION.md#overall-screen-layout) | Remove the in-view status bar. Move warnings to the toolbar, time readouts to the ruler and the recording label to the tab. Use VS Code progress indicators and notifications. |
| [Separate image window](SDS_DATA_VIEW_SPECIFICATION.md#separate-image-window) | The extension rejects `openMedia`. Open the full-resolution image on thumbnail click and keep it synchronized with the marker. |
| [Stream heading menu](SDS_DATA_VIEW_SPECIFICATION.md#stream-heading-menu) | Add the **Recording set** checkbox and **Add stream tag file** command to each stream heading. |
| [View lifecycle](SDS_DATA_VIEW_SPECIFICATION.md#view-lifecycle) | The extension currently closes only affected views and also reacts to stream name changes. Apply the specified close-all behavior. |
| [Viewer configuration](SDS_DATA_VIEW_SPECIFICATION.md#viewer-configuration) | Visibility changes last only for the session. Save and restore the YML nodes `sdsio.streams.display` and `sdsio.streams.hide-values`. Preserve unrelated settings. |
| [Grid lines](SDS_DATA_VIEW_SPECIFICATION.md#grid-lines) | Verify right-hand label placement and the 50 px minimum spacing. Remove the separate Info lane while retaining block navigation and speech prompts. |
| [Data tag lanes](SDS_DATA_VIEW_SPECIFICATION.md#data-tag-lanes) | Tag files are not yet loaded or created. Show global and stream lanes independently when their files exist, including empty tag lists, and use the toolbar **Add Data Tag File** button only for the global file. |
| [Diagnostic indication](SDS_DATA_VIEW_SPECIFICATION.md#diagnostic-indication) | The extension reports diagnostics in the Arm SDS output channel. Complete the in-view indicators, corrective guidance, cross-stream checks and tag class validation. |

## Implemented topics

| Topic | Implementation and evidence |
| --- | --- |
| POC cutover | All numeric and media recordings in the SDS Data view open System Analyzer. File-menu and Quick Open commands use the same path; former viewer command IDs forward for compatibility. Deprecated panel implementations, webview messaging, React/Ant Design UI, settings and bundles are removed. Activation/file/explorer regression tests cover every route and retained services. |
| [Recording sets](SDS_DATA_VIEW_SPECIFICATION.md#recording-set) | Configured streams with the same directory and complete label open together. Unlisted streams open alone. [A1, A1a and A1b](TEST_SPECIFICATION.md#acceptance-tests) cover membership, standalone opening and playback variants. |
| U1 playback and live lifecycle | The backend supplies original PCM, clipped playback, gaps, seeking, live catalogue changes and source retirement. The shared UI uses the interval selected when playback starts. |
| U2 presentation/action ownership | The shared UI renders signal lanes, audio and filmstrips. Desktop file actions go through the host. Production requirements for inline focus, native-action gating and in-panel video remain open. |
| U3 / R1 connection and state | Authenticated WebSocket carries data and UI events. Presentation choices remain session-only; restore state contains only version, source/configuration paths and live mode. Reconnect creates a new session; disposal revokes the binding. Endpoint forwarding and strict CSP are tested in the browser/host contract. Installed environment acceptance is listed separately below. |
| U4 portable export | Full opened recording capture preserves all signals, original samples/PCM/images, YAML, raw payloads, block order/timeslots, exact inspection and gap semantics. GUI state only initializes display, including visible streams, signals, interval, layers and marker. Single-file HTML and narrative reports open directly offline after source removal. Programmatic createReport supports explicit stream restriction, supplied source references and cancellation. |
| L1 catalogue/inspection | The catalogue supplies metadata, timing, header and content fields, class labels, fixed arrays and media descriptors. Backend clients can request bounded record pages and byte offsets. The packaged inspector uses unpaged requests. |
| L1 diagnostics | The backend reports locations and corrective guidance to Arm SDS diagnostics. The shared UI receives summaries through its existing catalogue fields. Detailed diagnostic controls remain an upstream requirement. |
| L2 media | Local decoder timing and supported PCM/raster formats retained, with exact byte/pixel fixtures, bounded WAV/PNG/filmstrip requests and original-sample brightness. No timestamp rebasing. |
| L3 lifecycle | Static identity/integrity guards, bounded live prefix verification, partial-tail retry, replacement/reset and selected metadata refresh. Host-only explicit finalization never infers completion from idle time. Request cancellation and worker startup/shutdown have finite budgets. |
| L4 settings/files | Existing configuration, SDSIO, CSV, metadata and file actions retained. Obsolete viewer-only settings removed. Native exports use fixed format allowlists and host file dialogs; normal viewing does not write inputs or sidecars. |
| L5 resource limits | Finite index, payload, observation, decoded-pixel, inspection, capture, RPC/viewport/event queue and lifetime budgets. Cancelled work retains reservations until settled. Explicit overflow errors, no silent truncation. Reproducible benchmark script records fixture, latency, response size and memory. |
| L6 distribution | The shared UI archive, lockfile hash and bundled notices; bundled local controller/worker/adapter/report runtime. Packaging rejects missing/stale assets, compile-only extension output, deprecated bundles and private scratch/diagnostic files. No upstream example package is a runtime requirement. |
| R4 metadata availability | Missing optional metadata exposes data_size. Missing/invalid explicitly configured metadata reports an error and never silently falls back. Discovery precedence and live-path stability are tested. |
| Original analysis | Bounded original-sample reads and exact-observation statistics; scalar and luma descriptors drive Spectrogram, Vector3D and SampleVectors. Connected/offline parity checks use original values rather than screen quantization. |
| Custom views | Explicit host registration accepts bounded bundled scripts through the shared registerView API. Mounts and exports snapshot modules; hidden views can be re-enabled offline. No recording/configuration script auto-loading. |
| Third-party embedding | Standalone example mounts two independent instances using only the UI package and generic backend. Browser acceptance exercises resize, navigation, disposal and binding revocation outside VS Code. |

## File framing clarification

The [SDS reader contract](SDS_BACKEND_SPECIFICATION.md#sds-bytes-time-and-source-reads) defines block framing, record counts and zero-byte blocks. See the [SDS file format](https://arm-software.github.io/SDS-Framework/main/theory.html#file-format) for the on-disk fields.

## Remaining production environment checks

- [ ] Verify builds on each supported platform in CI.
- [ ] Complete installed remote extension-host forwarding/CSP acceptance. Automated forwarding tests do not substitute for a real remote host.
- [ ] Verify the release toolbox binaries in each platform VSIX. The Windows nightly checks below cover a separate build.
- [ ] Establish production latency/memory thresholds on representative hardware and recordings. The included benchmark is reproducible measurement, not an approved performance SLA.

## Deferred scope and unresolved upstream policies

Track tag support and cross-stream diagnostics in [SDS Data view gaps](#sds-data-view-gaps).

Cross-device drift, dense-slice loss reporting, colliding tag labels and additional XY annotations/Line modes remain upstream decisions. No unsupported protocol behavior is invented for them.

## Packaged integration checks

Run these checks on installed or exported artifacts in addition to the [backend fixtures](SDS_BACKEND_SPECIFICATION.md#acceptance) and [shared integration checks](https://github.com/Open-CMSIS-Pack/cmsis-timeline-ui/blob/199fe7d69d46f934add36e12d9c7302eff67a1cc/SystemSpec.md#integration-checks). These are acceptance criteria. Record results separately for each tested build.

| Area | Pass criteria |
| --- | --- |
| Installed extension | Inspect the VSIX against the [runtime packaging requirements](SDS_BACKEND_SPECIFICATION.md#runtime-packaging). Install it without the upstream checkout, disconnect the network and open a recording. Check commands in the SDS Data view and file menus, settings, SDSIO workflows and export. Verify that viewing leaves input files unchanged. |
| Protocol and rendering | Run the shared byte, pixel, reduction, time-slot, navigation and layer fixtures with the documented SDS time mapping. Verify empty and error results, delayed traces, cancellation and rejection of stale replies. |
| Independent hosts | Mount two instances in the [standalone example](../../examples/system-analyzer/README.md). Resize and navigate independently. Reassign or close one during a request on the other. Verify authorization, uninterrupted requests and cleanup after the last owner closes. |
| Portable HTML | Copy only the HTML file to an unrelated directory or machine. Open it directly with networking disabled and verify zero external requests. Repeat with an interactive figure in a narrative report. |
| Offline parity | Compare connected and offline extents, exact cursor and inspection values, navigation, gaps, audio and video for the same observations. Restore hidden views and layers, then check custom rendering and derived calculations. |
| Evidence and privacy | Generate reports through the UI and `createReport`. Follow measurement links to the correct observations and source links to the supplied excerpts. Where model integration exists, test opt-in, refusal and unavailable models against the [privacy requirements](SDS_BACKEND_SPECIFICATION.md#evidence-and-optional-model-use). |
| Failure handling | Exercise malformed captures, hostile labels and script delimiters, missing assets, rejected scripts, unavailable codecs, oversized input, cancellation and unwritable destinations. Verify explicit failure or safe rendering, no leaked credentials, no orphaned workers and no partial output. |

For each run, record the extension and UI revisions, platform, browser and version, fixture, exact commands, results and skipped checks. Include upstream `npm test` results when validating reused components. A successful build alone does not establish offline or installed behavior.

## Validation

The original POC passed 516 unit tests and 72 Playwright tests. These results predate the current UI pin. Browser checks covered mixed ordinary and playback siblings, group queries and offline reopening after removing source files. For the current release, follow [the development and test instructions](../../CONTRIBUTING.md) and [backend acceptance checks](SDS_BACKEND_SPECIFICATION.md#acceptance).

`npx tsx scripts/benchmark-system-analyzer.ts` measured a 4 MiB/128-block live fixture with 2,096,640 observations, 20 refresh/request cycles, a 0.1-second viewport and 1,024 CSS pixels: open 13.55 ms, median viewport 1.70 ms, maximum 6.23 ms, maximum adapter JSON 4,268 bytes, peak RSS 101,842,944 bytes (growth 26,013,696), peak heap 12,221,368 bytes (growth 3,325,568). These measurements describe this fixture/environment and do not establish production performance thresholds.

## Windows POC toolbox

The Windows POC bundles the explicitly selected nightly toolbox `v3.1.0-35-g49b798a`. The toolbox came from workflow `build_sds-toolbox.yml`, run `47003356989` (31), commit `49b798a80b51235e1104e835023ecd8c89edf931`, artifact `15671251253`. Its archive digest and four executable hashes are recorded in [toolbox provenance](../toolbox-poc-provenance.json). The stable release manifest pin is retained; the release `3.2.0` was not available during this POC validation.

Packaging checks require the Analyzer, report and worker bundles, fonts and licenses. Windows packages include all four nightly executables.
