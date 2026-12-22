# SDS timeline profile

The [SDS reader](../../src/backend/sdsSource.ts) maps decoded blocks to the
[Timeline UI catalogue](https://github.com/Open-CMSIS-Pack/cmsis-timeline-ui/blob/c8fea647652a0874384cdbed125f80138534486d/InterfaceSpec.md#source-catalogue-and-view-configuration).
The [backend specification](SDS_BACKEND_SPECIFICATION.md) defines file selection, decoding, clocks and transport.

## Viewer integration

Use the [block recording layout](https://github.com/Open-CMSIS-Pack/cmsis-timeline-ui/blob/c8fea647652a0874384cdbed125f80138534486d/GuiSpec.md#block-recording-layout) with
`blockLayout: true`, `rulerPosition: "top"`, `zoomAnchor: "center"`, `fitScope: "displayed"`
and `statusBar: false`. Supply stream visibility and tag lanes through `presentation`.
The extension handles `onBlockAction` events and updates the viewer with `setPresentation`.
Call `closeFrame(id)` when the corresponding image window closes.

## Streams and signals

Each opened file contributes a stream, a tree group and a range scope. Keep the group even
when empty or in error. Publish its label, description, block count, extent, status and field or
media descriptors. The combined range is the union of valid extents in seconds (`unit:"s", origin:0`).

The [set adapter](../../src/backend/sdsSetSource.ts) derives each stream ID from the canonical file path,
prefixes local signal IDs with `<streamId>:` and assigns a unique nonzero u32 scope ID.
Remap field references, vector inputs and speech prompt signals together. Route queries back to the owning
source and its local scope `1`. Clients treat IDs as opaque.

| Decoded input | Timeline representation |
| --- | --- |
| Scalar | XyGraph (1), `header:<name>` once per nonempty block or `content:<name>` per record. Preserve field order and units. Plot class indices and return labels for inspection, including `?` for unknown indices. |
| Fixed array | Return values as a flat array or rows for two-dimensional data. Omit the field's `signalId`. |
| No optional metadata | XyGraph (1), `data_size` in bytes at block time. |
| PCM | One XyGraph (1) per channel, starting with `audio:0` labelled **Channel 1**. Playback uses the original PCM. |
| Image or raw video | One Filmstrip (4) signal, `image`. Supply format, width, height, frame intervals and previews. |
| [Speech prompts](SDS_BACKEND_SPECIFICATION.md#speech-prompts) | **Spoken words**, `info:speech-prompts`, Slices (3). Keep `infoOnly:true`. Exclude from tree leaves and analysis. |

Scalar and PCM signals provide scalar analysis samples. Images provide luma. Include the content
sample rate or video frame rate when available. For scalar fields named X, Y and Z (case-insensitive)
with matching `deg/s` or `rad/s` units, publish `stream.vector3D.inputs` in axis order and label it
**3D angular velocity**.

## Time ruler and grid lines

Compute one set of [ruler ticks](SDS_DATA_VIEW_SPECIFICATION.md#time-ruler) from
the visible time range and plot width. Use the same horizontal positions for
[grid lines](SDS_DATA_VIEW_SPECIFICATION.md#grid-lines) across all visible
[data tag lanes](SDS_DATA_VIEW_SPECIFICATION.md#data-tag-lanes) and stream viewer areas.
Place each time label immediately to the right of its line on the ruler.

Recalculate tick positions when the range or plot width changes. Increase the
tick interval until adjacent lines are at least 50 px apart. Keep each label
paired with its line. Grid spacing is independent of data-block boundaries.

## Time slots

Advertise `blockTimeSlots:true` even on empty streams. Include zero-byte blocks.
Omit `infoLane` from stream scopes. Keep all time slots available for navigation
and inspection regardless of the grid interval.

- Use [block times](SDS_BACKEND_SPECIFICATION.md#sds-bytes-time-and-source-reads) from one snapshot.
  Numeric slots end at the last sample, PCM and video at the exclusive frame end, still images at
  the end of their coverage. Equal endpoints define a point.
- For each requested scope, including `traces:[]`, emit `{x1,x2,what:0x17}` for visible slots.
  Include left overlaps, floor starts, ceil exclusive ends and clip to the raster. Keep points at
  `x1 == x2`, deduplicate identical boxes and preserve touching boxes. `includeTimeSlots:false`
  suppresses slots but keeps gaps (`0x01`).
- `timeSlot` returns exact `{time,end}` or `null`. Use the last block at a tied start.
  `previous` and `next` step strictly by start time. On an `at` miss with pixel bounds,
  choose the nearest intersecting block, preferring the earlier one on ties.

## Inspection and replay

Use the [marker and cursor](SDS_DATA_VIEW_SPECIFICATION.md#marker-and-cursor) independently.
At the marker time, call `inspect` for each displayed stream to select its current
block, including a zero-byte block. At the pointer time, use `cursor` to read a
scalar observation without changing the block selection.
Supply each stream's `tickFrequency`. Return the original tick as `timeslot`, the one-based
`blockNumber`, total `blockCount` when known, payload `size` in bytes and `byteOffset`.
See [query semantics](SDS_BACKEND_SPECIFICATION.md#session-and-adapter-interface) for paging and media.

Preserve the original words and their time intervals. Gaps between words do not interrupt audio slots.

Verify [group routing and ranges](../../test/unit/sds-set-source.test.ts) and
[speech intervals](../../test/unit/sds-speech-integration.test.ts).
