# System Analyzer Viewer: Overall Specification

**Status:** Implementation draft. This document defines the complete system: the reusable UI and backend, their integration into the existing Arm SDS extension, third-party hosting, and self-contained interactive HTML/report export. It specifies required behavior, not a claim that this repository already implements it.

**Authority:** [SDS_BACKEND_SPECIFICATION.md](SDS_BACKEND_SPECIFICATION.md) links the current shared system and interface specifications at revision `6a32fa2e8833cacbb500f2efe1920a795e39561d`, defines local backend/file semantics and records compatibility gaps. Its local rules take precedence for SDS integration policy. The older [CMSIS-SystemAnalyzer: specification-and-implementation.md][upstream-spec], reviewed at commit `6113591e8f9a0e953f9b395e5cfe73c617c8a6cc` on 2026-12-01, remains the historical reference for the baseline links below. Current UI distribution follows [package provenance](../system-analyzer-provenance.json). Local viewer code and behavior are not references: that UI is discarded completely. [TODO.md](TODO.md) records reviewed/tested contracts and unresolved differences, including installed-host release gates and deferred tag policy; a reviewed pin is not an integration-ready release. The extension uses the CMSIS Timeline UI release package unchanged. Package limitations are tracked in [TODO.md](TODO.md).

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

The following describes the **upstream UI's responsibilities**, not UI code to implement in the SDS extension. It applies in connected hosts and, for included data, exported HTML. Detailed defaults, gestures, pixel rules and result schemas are defined by the upstream [GUI behavior][gui], [graph types][graphs] and [backend interface][backend-interface] sections. In the SDS integration, media and signal details stay within the shared UI; host callbacks must not require extension-owned detail windows.

| Area | Required behavior |
| --- | --- |
| Layout and state | Synchronized sidebar tree, common ruler and timeline; draggable divider and lane heights; responsive, keyboard-accessible menus/toolbars. Present data/media details within the shared UI. Expansion uses group IDs; row pinning is unavailable at this revision. The UI defines state for selection, wall-clock viewport, paused marker, layers, row focus and scroll; the host supplies approved persistence/restoration, not a private schema. |
| Scalar groups | One selectable signal list beside a stack of enabled XY lanes, linked by signal ID. Clearing all signals keeps the list available and sends no XY requests for that group. |
| Navigation | Primary click places the marker/seeks; horizontal drag pans; vertical scrolling changes visible rows; secondary drag fits an interval; wheel zoom is pointer-anchored. Cancelled gestures and stationary timeline right-click do not move the marker. Provide Fit, transitions and applicable block navigation. The marker is navigation state, not an annotation: its cursor-state events and data requests never edit tag files. |
| Host options | Ordered toolbar/configuration actions, ruler position, sidebar minimum, zoom anchor, Fit scope, status and profile are configurable through the documented host options. Apply the local SDS profile without hard-coding it into the shared package. |
| Responsiveness | Immediately redraw cached data during pan, zoom and resize. Replace each trace independently when its matching response is drawable. Delayed/failed lanes must not block the rest. Request only visible data-bearing lanes, except the shared-scale comparison rule. |
| XY and ranges | Support Steps and Discrete; preserve extrema, outgoing hold, carry-in, gaps and final-sample bounds. Reduce to CSS-pixel columns, not every-Nth samples. Render independent range scopes, including errors, gaps and time slots. Distinguish unknown/failed coverage from confirmed empty data. |
| Presentation layers | Derive controls from registered graphs, views, ranges and capabilities. Preserve `shownViews` and `timelineLayers`. Time-slot boxes, horizontal guides and derived lanes start off; raw XY starts on. |
| Cursors and inspection | Primary marker and floating cursor use source-precision values. Lookup is the last observation at/before a time, unavailable before the first; snap is nearest, previous/next strictly earlier/later. Ignore superseded replies. Detail tables retain all returned fields, including unplotted and variable-length records. |
| Tags and slices | Support point/interval tags and slice lanes, applicable ranges and inspection. Registration is source-independent. The pinned UI renders tags and can request an empty tag file; it has no dedicated individual-tag creation, selection, deletion, movement or resize contract. Do not infer annotation edits from pointer events or add local editing controls. [Backend compatibility notes](SDS_BACKEND_SPECIFICATION.md#compatibility-with-the-supplied-specifications) describe deferred tag adoption. Label collision and dense slice policies remain upstream open decisions, not invented wire formats. |
| Audio | Waveform plus bounded PCM playback against the backend clock, with silence for source gaps. Play/pause/seek ordering is latest-command-wins. Cancel old scheduled audio on seek and align replacement samples with the acknowledged clock and rate. |
| Images/video | Timestamped filmstrip, proportional sidebar preview and independently loaded original frames. Fetch only visible crops plus the specified edge reserve. Swap painted bitmap and hit regions together; stale decodes never replace newer frames. Preview follows the cursor; a still retains its selected frame. |
| Analysis and comparison | Statistics and derived views consume source-precision samples, never quantized viewport data. Support Spectrogram, Vector3D and SampleVectors when inputs qualify. Comparisons align starts or selected events, retain provenance and share Y limits across all enabled group signals, including offscreen members. |
| Extensibility | Register custom graph renderers/codecs with `ViewerUI.registerRenderer(name, renderer, decoder)`. Support custom view scripts, deterministic presentation identities, isolated draw errors and disposal. Only mutually supported graphs/operations are advertised. |

Custom scripts use `registerView(definition)` with `version: 1`, a unique ID/label, signal/group placement, `match` and `draw` callbacks, and optional spacing of 8-512 CSS pixels. Inputs are 1-8 distinct assigned signal IDs; preserve their order. Follow the [custom-view types][custom-types]. Desktop hosts can use `registerViewModule(id, javascript)`; imports must be bundled and transformations precompiled. Include registered modules and required codecs in reports, including hidden views that users can re-enable.

## 4. Backend and data contract

Use the [generic backend][backend] as reference/reusable code and the local adapter signatures in [the session and adapter contract](SDS_BACKEND_SPECIFICATION.md#session-and-adapter-interface). No standalone upstream example-backend archive is required. Do not reimplement the protocol solely to obtain TypeScript.

1. The reference owner creates `BackendController({adapterPath, sourceOptions})`. `openView({signalIds?, groupIds?})` returns `{url, sourceId, token}`; `assignTree` changes bindings, `closeView(token)` releases them, and `dispose()` ends source ownership.
2. The worker calls `openSource(sourceOptions, {notify, signal, registry})`. The adapter supplies the catalogue, per-trace viewport data, ranges and supported RPCs. Source updates notify sessions; each viewport uses one coherent source revision/snapshot.
3. Protocol `1.0` uses JSON control and binary viewport blocks. Implement the exact registration, capability, cancellation, failure and binary contracts in the upstream [protocol reference][wire]. Stable source/signal/stream IDs are opaque; session/request/revision IDs follow the positive-u32 contract. Do not substitute label identity.
4. Times are finite binary64 wall-clock values in the advertised unit/origin; optional source cycles retain signed-int64 precision. The upstream default is nanoseconds. **This SDS integration uses seconds, origin zero and the existing decoder's times**, as specified by its local profile; portable snapshots must preserve that interpretation.
5. Base XY backends implement `fit`, `cursor` and `inspect`, even with an empty optional-capability list. Advertise transition, media, navigation, statistics, calibration/filter, freeze/resume, selection and export operations only when implemented. Match graph names/versions/codecs to registrations; do not guess numeric payload layouts.
6. Requests carry time bounds, raster and revisions. Return viewport-sized data, independently deliver traces/ranges and reject stale/cancelled results. Report malformed requests, read failures and unsupported operations explicitly, without success-shaped empty fallbacks.
7. Inspection, statistics, playback, export and `readAnalysisSamples` use full source precision. Retain original sample/record/block provenance and gap information across reduction, live updates and snapshot export.
8. Desktop GUI events, state and native actions use the same authenticated WebSocket, not VS Code webview messages. Negotiate `uiEventVersion:1`/`eventFlow:1`; reuse `SessionEvents` and controller `onViewEvent`/`sendViewEvent`. One unacknowledged event per direction/session and latest-pending-per-key coalescing bound event delivery; acknowledge after handler completion, not merely arrival. RPC, cancellation and binary responses remain independent. Finite payload, queue, decoded-data and lifecycle limits are defined in the backend [resource limits](SDS_BACKEND_SPECIFICATION.md#resource-limits) and [binding contract](SDS_BACKEND_SPECIFICATION.md#host-distribution-and-binding).

The same boundary supports the upstream SDS, ctrace CSV/live, Eclipse Trace Server/TSP and ULINKplus profiles. Their source-specific acquisition/decoder endpoints, provider-sampled provenance, filters, calibration and freeze recomputation remain adapter responsibilities. They are examples of reusable-system scope, not a requirement to add unrelated acquisition services to this SDS extension.

## 5. Third-party UI distribution and embedding

The extension installs the pinned [CMSIS Timeline UI release](https://github.com/Open-CMSIS-Pack/cmsis-timeline-ui/releases/tag/0.1.0) using `npm run setup`. The extension build copies its browser assets directly. [The distribution contract](SDS_BACKEND_SPECIFICATION.md#host-distribution-and-binding) identifies the archive and its checksum.

The [package README][ui-package] defines the public embedding API:

```javascript
import ViewerUI from 'cmsis-timeline-ui';
import 'cmsis-timeline-ui/assets/viewer.css';
import 'cmsis-timeline-ui/assets/codicons/codicon.css';

const viewer = ViewerUI.mount(container, {
  endpoint: binding.url,
  sourceId: binding.sourceId,
  token: binding.token,
});

// When the host removes this view:
viewer.dispose();
```

The host supplies `container` and an authorized backend binding. For a non-bundled browser or webview, load `assets/viewer.js` to obtain global `ViewerUI`, plus the stylesheets; keep `codicon.ttf` reachable relative to its stylesheet. Resolve package exports rather than reading a sibling checkout. Pass documented host callbacks/options for native actions; unsupported host actions must not appear functional.

`ViewerUI.GetApiVersion()` and the mounted instance's `GetApiVersion()` return `0x0100`, distinct from protocol/codec/custom-view versions. Public object classes are `ViewerObject` and `TimelineRenderer`; renderer subclasses implement `draw(ctx, block, width, height, palette, lane)`. DOM/CSS internals, row collections and transient fields are private. Mount once per container; dispose before remounting and release listeners/renderers/observers/session resources. The package exports `./ui-events` for shared event handling. Desktop uses `hostEvents:true`; browser hosts may use `onAction` for synchronous native popup actions. The [standalone embedding example](../../examples/system-analyzer/README.md) exercises independent instances without VS Code.

A third-party application must be able to mount, resize, independently bind multiple instances and dispose them **without VS Code or the SDS extension**. This reusable-package capability does not introduce separate SDS media viewers. The application supplies a conforming backend or the embedded-worker integration below. The UI must not assume SDS file paths, extension commands, workspace state or Node APIs. Ship the applicable licenses/notices; obtain permission before redistributing private-source artifacts.

## 6. Single-file interactive HTML and evidence reports

### 6.1 Portable artifact contract

An export is **one `.html` file** that can be opened directly in a supported browser with networking disabled. It must require no extension, backend process, local HTTP server, sibling files, CDN, installed package or source recording. The same packaged viewer must be usable both as the whole page and inside an interactive figure embedded in a larger report.

Embed all required JavaScript, CSS, icon/font data, graph renderers/decoders, registered custom scripts, browser-worker code, capture metadata, source observations, media and initial view state. Data/blob URLs and in-document payloads are allowed; runtime imports or fetches of external resources are not. An export is not complete if only the current reduced viewport, a screenshot or links to original media were saved.

Desktop HTML and analysis-report commands call `exportCapture({})`: capture the **whole opened recording**, all streams/signals (including hidden ones), and the full retained interval. GUI selection, visible interval and layers initialize presentation only; they never filter the capture. Comparisons include every configured input over its full aligned extent. Only an explicit programmatic `streamIds` argument may restrict streams.

Include all source information needed for navigation, exact inspection, ranges, playback, statistics and eligible derived views: original observations, equal-time order, exact integers, analysis samples, original PCM/images, blocks, tags/quality and per-frame brightness. Preserve metadata text, original timeslots, sizes/payloads and applicable transformed-inspection provenance. Wait for indexing; an unreadable required stream fails with `readFailed`, and sampled-only backends omit export capability. A live export captures the whole retained acquisition at one consistent revision, including records not yet displayed; it does not keep recording.

The POC restores the selection, interval, marker, enabled views and layer overrides supplied by the original UI's export action. A hidden eligible view can be restored offline. The embedded UI can inspect values, play audio and display filmstrips from the report alone. Inline focus, dedicated media details and restoration of the full layout, focus and scroll remain upstream requirements.

### 6.2 Reuse and implementation boundary

The upstream [report integration][report] supplies:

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

Expose an asynchronous programmatic report service matching the upstream reference API:

```typescript
interface ReportService {
  createReport(options: {
    recording: string;
    output: string;
    narrative?: string;
    streamIds?: string[];
    sourceReferences?: { file: string; line: number; excerpt: string }[];
  }): Promise<string>;
}
```

This is a host/extension API, **not an export from the UI package**. `recording` and `output` are local file paths; `streamIds` restricts exported streams. Return the output path only after successful completion; report failures explicitly and dispose temporary controllers/resources. Host UI cancellation must leave no incomplete destination.

The shared report integration supports locally computed analysis and narratives supplied by an application or external analysis agent, including an explicitly user-selected VS Code language model where the host offers it. The SDS file-generation service accepts the narrative; model selection/orchestration is not an additional SDS viewer responsibility. Model access must not be required for local HTML/report generation. Do not automatically send recordings, supplied source or private data to external services; any model request must respect user approval and workspace policy.

Measurement references `E1`, `E2`, ... identify source-derived evidence, including exact extrema and their observation times. Source references are `{file, line, excerpt}` with a positive one-based line and supplied excerpt, cited as `S1`, `S2`, ... in input order. Render narrative as escaped text with validated references: measurement citations link to evidence entries, observation links move the viewer cursor to their times, and source citations show the embedded excerpt. Distinguish measured facts from generated interpretation and do not fabricate citations.

## 7. Local SDS integration, security and packaging

- Implement the backend/file preservation, source lifecycle, adapter, RPC and VSIX gates in [SDS_BACKEND_SPECIFICATION.md](SDS_BACKEND_SPECIFICATION.md). Keep existing configuration and `.sds`/`.sds.yml` handling. Do not introduce the upstream demonstration's YAML edits, sidecar state files, recording discovery or timestamp rebasing just to reuse its viewer.
- The upstream UI owns the presentation-state format and export state; host persistence uses public state events/options. The SDS [host and binding policy](SDS_BACKEND_SPECIFICATION.md#host-distribution-and-binding) requires read-only source/configuration handling, session-only presentation choices, and a credential-free bootstrap restoration descriptor. Upstream reference SDSIO/sidecar writes are not adopted. Report/custom/analysis capabilities may follow the initial integration, but remain part of the overall contract.
- Connected local workers bind loopback on an allocated port and authorize bindings before data access. Tokens are not file paths and must not be logged or exported. Remote/webview endpoints require the reachability, origin and transport protections of the local SDS integration; do not expose an unauthenticated public listener.
- Use host-appropriate CSP and resource URIs. For exported HTML, block network connections, embed rather than remotely load resources, and permit only the embedded scripts/styles and required data/blob resources. Safely encode JSON/script boundaries and escape labels, narrative and source excerpts. Treat custom scripts as trusted executable code requiring explicit approval, not as recording metadata to auto-execute.
- Pin UI, backend and report integration to compatible revisions; record artifact hashes, licenses and build provenance. Acquire dependencies at build time. Installed viewers and HTML generation must work without GitHub credentials, npm or a sibling checkout. Preserve worker/dynamic-adapter paths and include every runtime asset in the VSIX.
- Cancel superseded work; surface startup, decode, worker, storage and export errors. The backend disposes sockets, workers, watches and timers; the upstream UI disposes audio and browser resources. Make resource limits explicit and reject oversized/unsupported exports instead of producing plausible but incomplete reports.

## 8. Implementation order and acceptance

1. Pin and package the UI, build the production SDS backend and prepare report integration for its delivery phase; verify exported APIs, licenses and final asset layout without requiring upstream example packages.
2. Implement the local source adapter, RPC server and minimal connection bootstrap. Remove the discarded viewer implementation and UI-only contributions; validate backend/file regressions and the upstream UI contract, not presentation compatibility.
3. Supply a third-party embedding example using the published package and no extension dependency.
4. Add snapshot conversion, browser bundles, HTML/report actions and the programmatic report service. Connect supported custom/derived views and their portable assets.
5. Run the following acceptance matrix against packaged outputs, not only source checkouts. The overall work is complete only when every applicable row passes.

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

The upstream specification leaves cross-device synchronization/drift, dense slice reduction/hit testing/loss reporting, colliding tag labels, state-statistics denominators/precision, quantitative performance budgets and additional XY annotations/Line modes unresolved. Do not silently invent interoperable behavior for them. Use the specified Steps/Discrete and supported capabilities; settle and test any open behavior needed by an enabled feature before release. These open points do not relax third-party embedding or single-file HTML requirements.

[upstream-spec]: https://github.com/thorstendb-ARM/CMSIS-SystemAnalyzer/blob/6113591e8f9a0e953f9b395e5cfe73c617c8a6cc/specification-and-implementation.md
[gui]: https://github.com/thorstendb-ARM/CMSIS-SystemAnalyzer/blob/6113591e8f9a0e953f9b395e5cfe73c617c8a6cc/specification-and-implementation.md#gui-behavior
[graphs]: https://github.com/thorstendb-ARM/CMSIS-SystemAnalyzer/blob/6113591e8f9a0e953f9b395e5cfe73c617c8a6cc/specification-and-implementation.md#graph-types
[backend-interface]: https://github.com/thorstendb-ARM/CMSIS-SystemAnalyzer/blob/6113591e8f9a0e953f9b395e5cfe73c617c8a6cc/specification-and-implementation.md#backend-interface
[wire]: https://github.com/thorstendb-ARM/CMSIS-SystemAnalyzer/blob/6113591e8f9a0e953f9b395e5cfe73c617c8a6cc/specification-and-implementation.md#protocol-reference
[verification]: https://github.com/thorstendb-ARM/CMSIS-SystemAnalyzer/blob/6113591e8f9a0e953f9b395e5cfe73c617c8a6cc/specification-and-implementation.md#verification-and-open-decisions
[ui-package]: https://github.com/thorstendb-ARM/CMSIS-SystemAnalyzer/blob/6113591e8f9a0e953f9b395e5cfe73c617c8a6cc/packages/viewer-ui/README.md
[custom-types]: https://github.com/thorstendb-ARM/CMSIS-SystemAnalyzer/blob/6113591e8f9a0e953f9b395e5cfe73c617c8a6cc/packages/viewer-ui/custom-view.d.ts
[backend]: https://github.com/thorstendb-ARM/CMSIS-SystemAnalyzer/tree/6113591e8f9a0e953f9b395e5cfe73c617c8a6cc/examples/backends/viewer-backend
[report]: https://github.com/thorstendb-ARM/CMSIS-SystemAnalyzer/tree/6113591e8f9a0e953f9b395e5cfe73c617c8a6cc/examples/integrations/viewer-report
[snapshot]: https://github.com/thorstendb-ARM/CMSIS-SystemAnalyzer/blob/6113591e8f9a0e953f9b395e5cfe73c617c8a6cc/examples/backends/viewer-backend/recording.js
[build-script]: https://github.com/thorstendb-ARM/CMSIS-SystemAnalyzer/blob/6113591e8f9a0e953f9b395e5cfe73c617c8a6cc/scripts/build.js
