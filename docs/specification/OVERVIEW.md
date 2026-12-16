# System Analyzer integration in Arm SDS

The extension opens live and recorded SDS data in the shared `cmsis-timeline-ui` viewer. This overview maps the components and defines integration goals for desktop, standalone and offline use. See [integration status](TODO.md) for implemented features and remaining checks.

## Which specification to use

The upstream links target [cmsis-timeline-ui](https://github.com/Open-CMSIS-Pack/cmsis-timeline-ui/releases), pinned in [package provenance](../system-analyzer-provenance.json). The upstream examples illustrate one implementation. The [local backend specification](SDS_BACKEND_SPECIFICATION.md) governs SDS file handling, timing, permissions and resource limits.

| Implementation question | Shared specification | Arm SDS implementation |
| --- | --- | --- |
| Who owns the viewer, session and worker? | [System architecture][upstream-spec] and [controller lifecycle](https://github.com/Open-CMSIS-Pack/cmsis-timeline-ui/blob/199fe7d69d46f934add36e12d9c7302eff67a1cc/SystemSpec.md#controller-and-backend-sessions) | [Backend owner](../../src/backend/systemAnalyzer.ts) |
| How does the host mount and control the viewer? | [Host and viewer API](https://github.com/Open-CMSIS-Pack/cmsis-timeline-ui/blob/199fe7d69d46f934add36e12d9c7302eff67a1cc/GuiSpec.md#host-and-viewer-api), [host options](https://github.com/Open-CMSIS-Pack/cmsis-timeline-ui/blob/199fe7d69d46f934add36e12d9c7302eff67a1cc/GuiSpec.md#host-options) and [SDS controls](https://github.com/Open-CMSIS-Pack/cmsis-timeline-ui/blob/199fe7d69d46f934add36e12d9c7302eff67a1cc/GuiSpec.md#sds-viewer-profile) | [Webview bootstrap](../../src/viewer/systemAnalyzerHtml.ts) |
| How do the UI and backend communicate? | [Binding][backend-interface], [control messages](https://github.com/Open-CMSIS-Pack/cmsis-timeline-ui/blob/199fe7d69d46f934add36e12d9c7302eff67a1cc/InterfaceSpec.md#desktop-binding-and-control-messages), [RPCs](https://github.com/Open-CMSIS-Pack/cmsis-timeline-ui/blob/199fe7d69d46f934add36e12d9c7302eff67a1cc/InterfaceSpec.md#rpc-parameters-and-results) and [UI events](https://github.com/Open-CMSIS-Pack/cmsis-timeline-ui/blob/199fe7d69d46f934add36e12d9c7302eff67a1cc/InterfaceSpec.md#session-ui-events) | [Session](../../src/backend/viewer-rpc/session.js) and [event flow](../../src/backend/viewer-rpc/boundedEvents.js) |
| How are data and ranges requested and encoded? | [Catalogue](https://github.com/Open-CMSIS-Pack/cmsis-timeline-ui/blob/199fe7d69d46f934add36e12d9c7302eff67a1cc/InterfaceSpec.md#source-catalogue-and-view-configuration), [viewport protocol](https://github.com/Open-CMSIS-Pack/cmsis-timeline-ui/blob/199fe7d69d46f934add36e12d9c7302eff67a1cc/InterfaceSpec.md#viewport-protocol) and [binary header](https://github.com/Open-CMSIS-Pack/cmsis-timeline-ui/blob/199fe7d69d46f934add36e12d9c7302eff67a1cc/InterfaceSpec.md#common-graph-block-header) | [SDS reads](SDS_BACKEND_SPECIFICATION.md#sds-bytes-time-and-source-reads) and [range scopes](SDS_BACKEND_SPECIFICATION.md#viewports-and-range-scopes) |
| How does a backend implement an SDS source? | [Node adapter interface](https://github.com/Open-CMSIS-Pack/cmsis-timeline-ui/blob/199fe7d69d46f934add36e12d9c7302eff67a1cc/InterfaceSpec.md#reference-node-integration), [reference controller](https://github.com/Open-CMSIS-Pack/cmsis-timeline-ui/blob/199fe7d69d46f934add36e12d9c7302eff67a1cc/BackendExampleSpec.md#reference-node-controller) and [example SDS adapter](https://github.com/Open-CMSIS-Pack/cmsis-timeline-ui/blob/199fe7d69d46f934add36e12d9c7302eff67a1cc/BackendExampleSpec.md#sds-recording-adapter) | [Recording sets](../../src/backend/sdsSetSource.ts) and [individual streams](../../src/backend/sdsSource.ts) |
| How does an offline report reuse the viewer? | [Capture and view state](https://github.com/Open-CMSIS-Pack/cmsis-timeline-ui/blob/199fe7d69d46f934add36e12d9c7302eff67a1cc/InterfaceSpec.md#portable-capture-and-view-state) and [HTML report example](https://github.com/Open-CMSIS-Pack/cmsis-timeline-ui/blob/199fe7d69d46f934add36e12d9c7302eff67a1cc/BackendExampleSpec.md#html-report-integration) | [Report service](SDS_BACKEND_SPECIFICATION.md#portable-reports) and [offline runtime](../../src/backend/report-runtime/) |

For differences between the reference host and this extension, see [compatibility notes](SDS_BACKEND_SPECIFICATION.md#compatibility-with-the-supplied-specifications). The [SDS view design](SDS_VIEW_SPECIFICATION.md) records product requirements, including deferred features.

## 1. Deliverables and ownership

| Component | Owner and required result |
| --- | --- |
| Arm SDS extension | **This repository.** Handle backend/file control (SDS, YAML, settings), start the UI's RPC server, prepare data and answer requests. Retain sidebar/file-management, configuration, SDSIO services and distribution. Supply only minimal mounting/connection glue, not viewer interaction logic. |
| Shared UI | **[CMSIS Timeline UI](https://github.com/Open-CMSIS-Pack/cmsis-timeline-ui).** Consume the versioned `cmsis-timeline-ui` package. It owns all viewer presentation, interaction and UI state for VS Code, third-party applications and exported HTML. There are no separate extension-owned media viewers. |
| RPC backend | **This repository.** Build the production SDS backend, reusing applicable upstream controller, worker, session, protocol/encoder, clock and PCM/filmstrip/analysis components. Upstream examples are references, not required final-build packages. Resolve shared events through the UI package's public `cmsis-timeline-ui/ui-events` export. |
| SDS source adapter | **This repository.** Connect the reused backend to existing parser/decoder and metadata services. Preserve local timing, file resolution, validation and error behavior. |
| Host integration | Each host supplies source selection, authorized bindings, mounting and connection lifecycle. The SDS host handles only file/settings/export operations beyond that bootstrap; the upstream UI owns layout, media and presentation state. |
| Portable export/report integration | Reuse/adapt the upstream [report writer and browser launcher][report] and browser worker. This repository supplies SDS snapshots and backend export/report file services. The upstream UI presents report actions and content; third-party hosts can reuse the same integration. |

Third-party hosting and single-file HTML are **required shared-system capabilities**. They are not optional alternative renderers or screenshot exports. The initial SDS viewer migration is one delivery phase; it does not complete this overall specification without the portable export/report path.

## 2. Runtime architecture

```text
Connected application (SDS extension or third-party host)
  owner -> controller -> worker -> source adapter -> recording/live source
  host  -> ViewerUI <------ authenticated WebSocket ------> worker

Single exported HTML file
  embedded capture -> browser worker <--- worker messages ---> same ViewerUI
  embedded narrative/evidence links ------------------------> cursor/navigation
```

The backend owner chooses sources and assignments and disposes resources after the last connection reference. Generic protocol sessions remain isolated, including when third-party hosts use multiple instances; this is not a requirement for multiple SDS media viewers. The SDS extension does not synchronize presentation between windows.

The worker owns source access, indexing, clock conversion, reduction, codecs and supported inspection, statistics, export and playback. The UI owns layout, interactions, cached redraw and presentation. Keep VS Code APIs out of the reusable UI and source worker. A third-party backend may use any language if it implements the protocol; the reusable Node backend is an implementation option, not a UI dependency.

## 3. Shared UI requirements

The shared viewer owns [layout and interactions][gui], [graph rendering][graphs] and [timeline alignment](https://github.com/Open-CMSIS-Pack/cmsis-timeline-ui/blob/199fe7d69d46f934add36e12d9c7302eff67a1cc/GuiSpec.md#timeline-time-grid). Use the [SDS Viewer profile](https://github.com/Open-CMSIS-Pack/cmsis-timeline-ui/blob/199fe7d69d46f934add36e12d9c7302eff67a1cc/GuiSpec.md#sds-viewer-profile) for toolbar, time-slot and tag controls. The [rendering notes](https://github.com/Open-CMSIS-Pack/cmsis-timeline-ui/blob/199fe7d69d46f934add36e12d9c7302eff67a1cc/SdsTimelineRendering.md) describe grid alignment, pending audio requests and open layout questions. The extension mounts the viewer with `profile: 'sds'`, `hostEvents: true` and `readOnly: true`. It keeps presentation choices in the session and does not write them to SDSIO files. See [host policy](SDS_BACKEND_SPECIFICATION.md#host-distribution-and-binding).

Use the [custom view API](https://github.com/Open-CMSIS-Pack/cmsis-timeline-ui/blob/199fe7d69d46f934add36e12d9c7302eff67a1cc/GuiSpec.md#custom-view-api) for drawing callbacks and [renderer registration](https://github.com/Open-CMSIS-Pack/cmsis-timeline-ui/blob/199fe7d69d46f934add36e12d9c7302eff67a1cc/GuiSpec.md#renderer-registration) for graph types.

Custom scripts use `registerView(definition)` with `version: 1`, a unique ID/label, signal/group placement, `match` and `draw` callbacks, and optional spacing of 8-512 CSS pixels. Inputs are 1-8 distinct assigned signal IDs; preserve their order. Follow the [custom-view types][custom-types]. Desktop hosts can use `registerViewModule(id, javascript)`; imports must be bundled and transformations precompiled. Include registered modules and required codecs in reports, including hidden views that users can re-enable.

## 4. Backend and data contract

The [wire protocol][wire] defines the exchanges between the viewer and a backend in any language. Start with the [minimal XY exchange](https://github.com/Open-CMSIS-Pack/cmsis-timeline-ui/blob/199fe7d69d46f934add36e12d9c7302eff67a1cc/InterfaceSpec.md#minimal-xy-backend-profile) to test a new implementation. The upstream [Node backend][backend] is a reference implementation.

For Arm SDS, follow the [session and adapter contract](SDS_BACKEND_SPECIFICATION.md#session-and-adapter-interface). It defines how requests reach the local reader and how the extension handles grouped recordings, cancellation and source revisions.

## 5. Third-party UI distribution and embedding

Run [the setup procedure](../../CONTRIBUTING.md) to install the release identified by [package provenance](../system-analyzer-provenance.json). The extension bundles its browser assets directly. The [package README][ui-package] lists supported entry points.

Follow [mounting the browser viewer](https://github.com/Open-CMSIS-Pack/cmsis-timeline-ui/blob/199fe7d69d46f934add36e12d9c7302eff67a1cc/GuiSpec.md#mounting-the-browser-viewer) for imports, styles, binding options and disposal. The [standalone example](../../examples/system-analyzer/README.md) mounts two independent instances outside VS Code.

A third-party application must be able to mount, resize, independently bind multiple instances and dispose them **without VS Code or the SDS extension**. This reusable-package capability does not introduce separate SDS media viewers. The application supplies a conforming backend or the embedded-worker integration below. The UI must not assume SDS file paths, extension commands, workspace state or Node APIs. Include the applicable licenses and notices when redistributing the package.

## 6. Single-file interactive HTML and evidence reports

### 6.1 Portable artifact contract

An export is **one `.html` file** that can be opened directly in a supported browser with networking disabled. It must require no extension, backend process, local HTTP server, sibling files, CDN, installed package or source recording. The same packaged viewer must be usable both as the whole page and inside an interactive figure embedded in a larger report.

Embed all required JavaScript, CSS, icon/font data, graph renderers/decoders, registered custom scripts, browser-worker code, capture metadata, source observations, media and initial view state. Data/blob URLs and in-document payloads are allowed; runtime imports or fetches of external resources are not. An export is not complete if only the current reduced viewport, a screenshot or links to original media were saved.

Desktop HTML and analysis-report commands call `exportCapture({})`: capture the **whole opened recording**, all streams/signals (including hidden ones), and the full retained interval. GUI selection, visible interval and layers initialize presentation only; they never filter the capture. Comparisons include every configured input over its full aligned extent. Only an explicit programmatic `streamIds` argument may restrict streams.

Include all source information needed for navigation, exact inspection, ranges, playback, statistics and eligible derived views: original observations, equal-time order, exact integers, analysis samples, original PCM/images, blocks, tags/quality and per-frame brightness. Preserve metadata text, original timeslots, sizes/payloads and applicable transformed-inspection provenance. Wait for indexing; an unreadable required stream fails with `readFailed`, and sampled-only backends omit export capability. A live export captures the whole retained acquisition at one consistent revision, including records not yet displayed; it does not keep recording.

The POC restores the selection, interval, marker, enabled views and layer overrides supplied by the shared UI's export action. A hidden eligible view can be restored offline. The embedded UI can inspect values, play audio and display filmstrips from the report alone. Inline focus, dedicated media details and restoration of the full layout, focus and scroll remain upstream requirements.

### 6.2 Reuse and implementation boundary

The [local report runtime](../../src/backend/report-runtime/) adapts these components from the [upstream report example][report].

| Entry | Contract |
| --- | --- |
| `index.js` | `writeHtml(destination, assetsDirectory, capture, options)` and `evidence(capture)`. Options include `state`, `viewerOptions`, `narrative`, `sourceReferences`, registered `modules` and abort `signal`. Writes through a temporary file before publishing the completed destination. |
| `browser.js` | Mounts the same `ViewerUI` with `transport: () => new LocalConnection()`, a host bridge and read-only source mode. Creates a Blob-backed worker, sends embedded capture initialization, routes messages, restores state and handles evidence/media/export actions. |
| `offline-worker.js` | Serves the viewport/RPC contract over worker messages, reusing protocol encoders, analysis and playback helpers. No WebSocket server is required. |
| [RecordingSnapshot][snapshot] | Defines the embedded capture representation and source operations. Adapt local SDS data to this representation; do not use it as the live SDS parser. |

Provide local `exportCapture` support through the source/controller boundary. Use the pinned snapshot representation (`catalogue`, `streams`, signal samples, blocks and applicable tags/media), preserving local time semantics rather than adopting the upstream SDS decoder. Test live adapter and exported snapshot queries for equivalent results. Export limits or unsupported data must fail explicitly, never silently truncate or omit required media/fields.

The UI tarball alone does **not** provide this report service. Package the writer and its dependencies separately. Build the browser launcher and worker into standalone browser bundles, as in the upstream [build script][build-script]. The writer expects `viewer.js`, `viewer.css`, `offline-worker.js`, `report-browser.js` and `codicons/{codicon.css,codicon.ttf}` in its assets directory. Include custom renderer dependencies as well; missing assets are a packaging error.

### 6.3 Evidence report and application API

The shared UI exposes **Export Interactive HTML** and **Generate Analysis Report**, backed by file-generation services without replacing existing CSV export. The first exports the portable viewer; the second adds narrative, evidence and interactive figures using that viewer. The SDS extension supplies data, validates requests and writes output; it does not implement report presentation or viewer controls.

The extension exposes `createReport` through its [activation API](../../src/extension.ts). The [local report contract](SDS_BACKEND_SPECIFICATION.md#portable-reports) describes capture scope and output guarantees. Use [ReportOptions](../../src/backend/reportService.ts) for the complete signature, including cancellation and optional presentation state.

The shared report integration supports locally computed analysis and narratives supplied by an application or external analysis agent, including an explicitly user-selected VS Code language model where the host offers it. The SDS file-generation service accepts the narrative; model selection/orchestration is not an additional SDS viewer responsibility. Model access must not be required for local HTML/report generation. Do not automatically send recordings, supplied source or private data to external services; any model request must respect user approval and workspace policy.

Measurement references `E1`, `E2`, ... identify source-derived evidence, including exact extrema and their observation times. Source references are `{file, line, excerpt}` with a positive one-based line and supplied excerpt, cited as `S1`, `S2`, ... in input order. Render narrative as escaped text with validated references: measurement citations link to evidence entries, observation links move the viewer cursor to their times, and source citations show the embedded excerpt. Distinguish measured facts from generated interpretation and do not fabricate citations.

## 7. Local SDS integration, security and packaging

- Implement the backend/file preservation, source lifecycle, adapter, RPC and VSIX gates in [SDS_BACKEND_SPECIFICATION.md](SDS_BACKEND_SPECIFICATION.md). Keep existing configuration and `.sds`/`.sds.yml` handling. Do not introduce the upstream demonstration's YAML edits, sidecar state files, recording discovery or timestamp rebasing just to reuse its viewer.
- The upstream UI owns the presentation-state format and export state; host persistence uses public state events/options. The SDS [host and binding policy](SDS_BACKEND_SPECIFICATION.md#host-distribution-and-binding) requires read-only source/configuration handling, session-only presentation choices, and a credential-free bootstrap restoration descriptor. Upstream reference SDSIO/sidecar writes are not adopted.
- Connected local workers bind loopback on an allocated port and authorize bindings before data access. Tokens are not file paths and must not be logged or exported. Remote/webview endpoints require the reachability, origin and transport protections of the local SDS integration; do not expose an unauthenticated public listener.
- Use host-appropriate CSP and resource URIs. For exported HTML, block network connections, embed rather than remotely load resources, and permit only the embedded scripts/styles and required data/blob resources. Safely encode JSON/script boundaries and escape labels, narrative and source excerpts. Treat custom scripts as trusted executable code requiring explicit approval, not as recording metadata to auto-execute.
- Pin UI, backend and report integration to compatible revisions; record artifact hashes, licenses and build provenance. Acquire dependencies at build time. Installed viewers and HTML generation must work without GitHub credentials, npm or a sibling checkout. Preserve worker/dynamic-adapter paths and include every runtime asset in the VSIX.
- Cancel superseded work; surface startup, decode, worker, storage and export errors. The backend disposes sockets, workers, watches and timers; the upstream UI disposes audio and browser resources. Make resource limits explicit and reject oversized/unsupported exports instead of producing plausible but incomplete reports.

## 8. Integration acceptance

Run the following checks on packaged outputs. See [backend acceptance](SDS_BACKEND_SPECIFICATION.md#acceptance) for SDS-specific fixtures and [integration status](TODO.md) for outstanding work.

| Check | Required evidence |
| --- | --- |
| SDS services | Sidebar/file actions, backend/file settings, SDSIO and file workflows still work; viewing does not mutate inputs. Run the data/protocol and service checks in [the backend acceptance checks](SDS_BACKEND_SPECIFICATION.md#acceptance). No extension-owned media viewers or cross-view presentation synchronization are introduced. |
| Protocol/rendering | Pass upstream byte/pixel, reduction, time-slot, navigation, media, state and layer vectors from [verification][verification], adapted only for the documented local time profile. Test empty/error results, delayed traces, cancellation and stale responses. |
| Backend session isolation | Exercise two protocol clients against one source; reassign/close one while the other requests data. Verify authorization, no cross-session cancellation and final cleanup without introducing multiple SDS media viewers. |
| Third-party application | Build a host outside VS Code from the UI artifact, mount at least two independently bound instances, resize/interact/dispose, and verify that no VS Code/SDS extension API is accessed. |
| Single HTML | Export, copy **only the HTML file** to an unrelated directory/machine without the source or extension, open via `file:` with networking disabled, and verify zero external requests/dependencies. Repeat as an embedded figure in a narrative report. |
| Offline parity | For the same included observations, compare connected and HTML instances of the upstream UI: Fit/extents, cursor values, exact record inspection, gap behavior, navigation, audio/video, registered renderers and derived recomputation. Restore hidden views/layers and inspect signal/media details within the embedded UI. |
| Evidence/API | Generate a local report and a report through `createReport`; validate `E`/`S` references, exact observation navigation and embedded excerpts. Exercise model opt-in separately; absence/refusal of a model must not prevent local reports. |
| Robustness/security | Test malformed captures, hostile label/script-boundary text, missing assets, rejected scripts, unavailable codecs, export cancellation, unwritable destinations and oversized inputs. No silent truncation, secret leakage, orphan resources or incomplete success output. |
| Distribution | Inspect/install the VSIX and run without the upstream checkout or network. Verify frontend, controller/worker/adapter, report browser bundles, media/font assets and notices are present. |

Use upstream `npm test` for the reused components and the documented local commands for extension changes. Record exact commands/results and browser versions used for offline acceptance. A successful package build alone does not establish runtime or offline compatibility.

## 9. Remaining upstream decisions

Consult the [system](https://github.com/Open-CMSIS-Pack/cmsis-timeline-ui/blob/199fe7d69d46f934add36e12d9c7302eff67a1cc/SystemSpec.md#open-questions), [interface](https://github.com/Open-CMSIS-Pack/cmsis-timeline-ui/blob/199fe7d69d46f934add36e12d9c7302eff67a1cc/InterfaceSpec.md#interface-open-questions) and [GUI](https://github.com/Open-CMSIS-Pack/cmsis-timeline-ui/blob/199fe7d69d46f934add36e12d9c7302eff67a1cc/GuiSpec.md#gui-open-questions) open questions before extending the shared protocol. Track local adoption in [deferred scope](TODO.md#deferred-scope-and-unresolved-upstream-policies).

[upstream-spec]: https://github.com/Open-CMSIS-Pack/cmsis-timeline-ui/blob/199fe7d69d46f934add36e12d9c7302eff67a1cc/SystemSpec.md
[gui]: https://github.com/Open-CMSIS-Pack/cmsis-timeline-ui/blob/199fe7d69d46f934add36e12d9c7302eff67a1cc/GuiSpec.md#gui-behavior
[graphs]: https://github.com/Open-CMSIS-Pack/cmsis-timeline-ui/blob/199fe7d69d46f934add36e12d9c7302eff67a1cc/GuiSpec.md#graph-types
[backend-interface]: https://github.com/Open-CMSIS-Pack/cmsis-timeline-ui/blob/199fe7d69d46f934add36e12d9c7302eff67a1cc/InterfaceSpec.md#viewer-creation-and-backend-binding
[wire]: https://github.com/Open-CMSIS-Pack/cmsis-timeline-ui/blob/199fe7d69d46f934add36e12d9c7302eff67a1cc/InterfaceSpec.md#protocol-reference
[verification]: https://github.com/Open-CMSIS-Pack/cmsis-timeline-ui/blob/199fe7d69d46f934add36e12d9c7302eff67a1cc/SystemSpec.md#verification
[ui-package]: https://github.com/Open-CMSIS-Pack/cmsis-timeline-ui/blob/199fe7d69d46f934add36e12d9c7302eff67a1cc/packages/viewer-ui/README.md
[custom-types]: https://github.com/Open-CMSIS-Pack/cmsis-timeline-ui/blob/199fe7d69d46f934add36e12d9c7302eff67a1cc/packages/viewer-ui/custom-view.d.ts
[backend]: https://github.com/Open-CMSIS-Pack/cmsis-timeline-ui/tree/199fe7d69d46f934add36e12d9c7302eff67a1cc/examples/backends/viewer-backend
[report]: https://github.com/Open-CMSIS-Pack/cmsis-timeline-ui/tree/199fe7d69d46f934add36e12d9c7302eff67a1cc/examples/integrations/viewer-report
[snapshot]: https://github.com/Open-CMSIS-Pack/cmsis-timeline-ui/blob/199fe7d69d46f934add36e12d9c7302eff67a1cc/examples/backends/viewer-backend/recording.js
[build-script]: https://github.com/Open-CMSIS-Pack/cmsis-timeline-ui/blob/199fe7d69d46f934add36e12d9c7302eff67a1cc/scripts/build.js
