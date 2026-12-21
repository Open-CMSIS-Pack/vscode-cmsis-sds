# SDS backend specification

The backend reads SDS recordings and supplies time-aligned data to CMSIS Timeline UI.
The [backend interface][interface] defines the communication contract.
The [SDS timeline profile](SDS_TIMELINE_PROFILE.md) defines how recordings map to signals and time slots.

## Host, distribution and binding

The [SDS Data view](SDS_DATA_VIEW_SPECIFICATION.md) opens a session for a single stream or a recording set.
Each session has independent playback and selection state.
A session may access only its assigned data. Closing it ends access and cancels pending requests.

### Runtime packaging

The installed extension must support local viewing and report generation offline.
It must include all required assets and license notices.

## Recording sets and metadata

On each open or restore, apply the [recording set rules](SDS_DATA_VIEW_SPECIFICATION.md#recording-set).
Apply project settings only within the configured recording directory.
When matching `<stream>.<label>[.p].sds`, preserve dotted labels and leading zeros.
Treat matching plain and playback files as distinct members. Open files outside
this naming convention individually.

An explicit metadata file applies only to the selected recording.
Otherwise, look for `<stream>.sds.yml` in this order:

1. The matching subdirectory under `sdsio.metadir`.
2. The root of `sdsio.metadir`.
3. The recording directory.

Keep the chosen metadata source until the recording reopens.
If optional metadata is absent, show payload size in bytes over time.

## File handling and parsing

Follow the SDS Framework [YAML definitions](https://github.com/ARM-software/SDS-Framework/blob/main/documentation/yaml.md)
and [binary file format](https://github.com/ARM-software/SDS-Framework/blob/main/documentation/theory.md#file-format).

| File | Responsibility |
| --- | --- |
| `*.sdsio.yml` | The extension reads the recording and metadata directories and identifies associated streams. |
| `*.sds.yml` | The backend reads the block layout, field types, timing, units and scaling. |
| `*.sds` | The backend reads data blocks and decodes their payloads using the available metadata. |

The backend reads these files without modifying them. The [Data view](SDS_DATA_VIEW_SPECIFICATION.md#viewer-configuration)
defines when the host saves visibility selections or creates a tag file.
Report missing explicit metadata, invalid definitions, malformed blocks and unsupported formats.
Identify the affected stream and keep valid streams available.
Include the file, byte offset, tick and corrective guidance when known.

## SDS bytes, time and source reads

### Timing

Use a common time axis in seconds. Preserve the original tick origin.
Use the declared tick frequency or 1,000 Hz if absent.
Apply the sampling rate within each block. Preserve file order for equal timestamps.
Reject decreasing ticks and samples that overlap the next block.

### Decoding and media

- **Numeric data.** Preserve field order, units and array structure. Apply scaling and offsets.
  Keep class indices available when labels are missing.
- **Audio.** Preserve the original samples and channel order. Play silence across gaps.
- **Images and video.** Return frames only within their recorded coverage.
  A still lasts until the next block. The final still lasts one sample interval or tick.
- **Empty blocks.** Keep them available for navigation and inspection. They end media coverage.

### Static and live reads

Recordings open in static mode by default. Require reopening if the source changes.

Live mode follows the files present at open. Show complete blocks as they arrive.
Keep earlier blocks readable while the final block is incomplete.
Report an incomplete tail only when recording ends.
Invalidate stale data after replacement, truncation or incompatible metadata changes.

### Speech prompts

When valid prompt information is available, align each word with the recorded audio.
Leave pauses unlabelled. Missing or inconsistent prompts must not interrupt audio playback.

## Session and adapter interface

Provide a consistent view of the requested streams for each query.
Keep stream identities stable regardless of which recording opened the set.
Discard superseded results. Distinguish an empty result from a failed read.

| Operation | Expected result |
| --- | --- |
| Fit | Combined time range of the selected streams. |
| Navigation | Nearest strictly earlier or later block start across the selection. |
| Cursor | Latest scalar observation at or before the requested time. |
| Inspection | Last block at or before the requested time, including its original tick, size and decoded contents. |
| Playback | Play, pause or seek within the viewer session independently of SDSIO target playback. |
| Analysis | Calculate statistics and derived signals from original observations. |

## Portable reports

Export all opened streams, including hidden streams and data outside the visible interval.
Preserve timing, metadata, sample order and the inputs needed for analysis.
Table exports use the selected signals and inclusive time bounds.

### Offline execution and export safety

A [portable report][capture] must work without the extension, network or source files.
Restore the saved interval, marker, visible signals and enabled views.
Exclude credentials. Never execute code supplied by a recording or its configuration.
Reject incomplete captures. Failed or cancelled exports must leave no partial report.

### Evidence and optional model use

Link measurements to their observation times and source citations to the supplied excerpts.
Distinguish measured results from interpretation. Reports must work without a language model.
Require explicit approval for assisted analysis and follow workspace privacy rules.

## Resource limits

Report exceeded limits clearly. Never silently truncate data or exports.

## Compatibility with the supplied specifications

- The local reader can miss earlier cursor values after empty blocks or in audio gaps.
- The extension infers angular velocity axes. Explicit project vector declarations are unsupported.
- Cross-recording comparison is outside the current scope. See [Data view gaps](TODO.md#sds-data-view-gaps) for pending viewer features.

## Acceptance

- Verify that an unlisted stream opens alone without forming a recording set and is excluded from configured sets.
- With no applicable YML node `sdsio.streams.name`, verify that only the requested file opens.
- Open different members of the same set. Verify identical streams, timing and metadata.
- Check empty blocks, missing metadata, gaps, live updates and malformed inputs.
- Confirm that viewing and playback leave source files unchanged.
- Reopen an exported report offline. Compare inspection, media and analysis with the original session.

[interface]: https://github.com/Open-CMSIS-Pack/cmsis-timeline-ui/blob/199fe7d69d46f934add36e12d9c7302eff67a1cc/InterfaceSpec.md
[capture]: https://github.com/Open-CMSIS-Pack/cmsis-timeline-ui/blob/199fe7d69d46f934add36e12d9c7302eff67a1cc/InterfaceSpec.md#portable-capture-and-view-state
