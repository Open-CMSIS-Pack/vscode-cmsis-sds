# SDS timeline profile

This profile maps SDS recordings to the reusable timeline. The [extension backend contract](SDS_BACKEND_SPECIFICATION.md) and [Data view specification](SDS_VIEW_SPECIFICATION.md) describe Arm SDS support. The [reference demo](https://github.com/Open-CMSIS-Pack/cmsis-timeline-ui/blob/199fe7d69d46f934add36e12d9c7302eff67a1cc/extensions/sds-viewer/README.md) also illustrates editable tags, persistent project state, comparison and a pause control. These demo features are outside the current read-only extension workflow.

## SDS Viewer profile

### SDS layout and controls

| Element | SDS profile |
| --- | --- |
| Layout | Top ruler, sidebar minimum 80 px, one panel per displayed stream. Show the catalogue label once in its full-width heading. To the right show `<description> blocks: <count> size: <bytes> bytes`, using the catalogue count and selected inspection payload size (— if unknown). Omit absent description. The status bar shows the recording label, visible interval, cursor wall-clock time, active stream’s original block timeslot when available, and loading or validation status. |
| Default toolbar | **Displayed Streams** (`list-selection`), **Zoom In** (`zoom-in`), **Zoom Out** (`zoom-out`), **Zoom to Fit** (`screen-full`), **Previous Block** (`arrow-left`), **Next Block** (`arrow-right`), **Add Data Tag File** (`new-file`). Use Codicons and tooltips. Zoom at center. Fit displayed streams and applicable tags. Changing selection preserves the recording label and viewport. |
| Tags | Place one tag lane below the ruler when an applicable file exists, including an empty file. [Scope and labels](#data-tags) |
| Media | Sidebar shows image format, dimensions and proportional preview, or the [audio layout](https://github.com/Open-CMSIS-Pack/cmsis-timeline-ui/blob/199fe7d69d46f934add36e12d9c7302eff67a1cc/GuiSpec.md#audio). The right pane shows a filmstrip or waveform. Double-click a frame in the filmstrip to open the full-size image. Both media panels omit scalar checkboxes. |
| Values | Use the [XY group layout](https://github.com/Open-CMSIS-Pack/cmsis-timeline-ui/blob/199fe7d69d46f934add36e12d9c7302eff67a1cc/GuiSpec.md#xygraph-group-layout) for scalar streams and comparisons, with one stacked lane per enabled signal. Header fields appear once per block, content records in full in a table. Show class values as `2 (car)` or `7 (?)` in tables/tooltips and plot their numeric index. Unknown labels leave the block valid. |

For the SDS layout, the host passes `rulerPosition:"top"`, `zoomAnchor:"center"`, `fitScope:"displayed"` and `visibleActions:["streams","in","out","fit","prev","next","addTag"]`. Offer tag creation for sources with the `addTagFile` capability in editable views. [Mount options](https://github.com/Open-CMSIS-Pack/cmsis-timeline-ui/blob/199fe7d69d46f934add36e12d9c7302eff67a1cc/GuiSpec.md#host-options)

Only the SDS demo's VS Code host adds `pauseUpdates` to `visibleActions` for recording panels. Comparisons, HTML reports and other shipped hosts omit it. This opt-in uses the host configuration and requires no backend capability or new RPC. **Pause Viewport Updates** holds the panel's cached graphs and ranges while the user zooms or pans. **Resume Viewport Updates** requests the visible lanes at the current zoom. [SDS demo verification](https://github.com/Open-CMSIS-Pack/cmsis-timeline-ui/blob/199fe7d69d46f934add36e12d9c7302eff67a1cc/SdsTimelineRendering.md#audio-zoom-while-a-reply-is-pending)

### SDS time-slot display

The SDS backend declares an [InfoLane](https://github.com/Open-CMSIS-Pack/cmsis-timeline-ui/blob/199fe7d69d46f934add36e12d9c7302eff67a1cc/GuiSpec.md#infolane) labelled **Info** for a stream once it has at least one indexed block. In an SDS comparison, label each eligible substream's row `Info · <source name>`. Display the declared rows directly below the expanded group heading.

Bind the lane directly to its scope and draw the declared `0x17` range type using the common [point and interval styles](https://github.com/Open-CMSIS-Pack/cmsis-timeline-ui/blob/199fe7d69d46f934add36e12d9c7302eff67a1cc/GuiSpec.md#shared-timeline-ranges). Leave gaps clear. Request ranges when the lane is visible in the viewport, including when all signal curves are unchecked. Recreate the lane from the source catalogue when reopening a desktop view or HTML report. [SDS intervals](#sds-time-slot-boxes)

When the speech example supplies word intervals, draw their **Slices** signal in the audio group's **Info** row alongside the slot boundaries. The colored stroke before each word marks its clip start and the translucent area extends to the clip end. Clicking the word selects the underlying time slot. [SDS speech prompts](#sds-speech-prompts)

When enabled for a signal lane, draw time-slot boxes behind waveform and XY graphs and above filmstrip pixels. The optional audio overlay fills the inspected block in `#aaaaaa30` during ordinary marker inspection. Suppress that inspection fill while the group's slot lane is selected or a slot in the group is highlighted. Use the same per-lane overlay settings in focused windows. [Time-slot selection](https://github.com/Open-CMSIS-Pack/cmsis-timeline-ui/blob/199fe7d69d46f934add36e12d9c7302eff67a1cc/GuiSpec.md#time-slot-selection)

### Data tags

Show recording-wide tags for every selection and stream tags for visible streams. Label stream tags `<streamId> · <text>` and recording tags with their text. Distinguish points and intervals by extent. **Add Data Tag File** selects a scope. In the [YAML fixture](#sds-tag-files), draw **A · trigger** at 10 and **A · gate, open** at 25, highlighting columns 25–39.

### Restoring a view

Restore stream and signal visibility, derived views and layers. Before the first viewport, restore finite start and positive finite span in matching units, otherwise Fit. Later indexing preserves a restored interval. Restore the paused marker, then focus and scroll after row creation. Legacy XY overview focus maps to the enabled `focus.signal` lane or the group heading. Report an unreadable/unsupported companion and allow viewing. Divider width is session-local. [State storage](#project-state-and-lifecycle)

### Recording comparison

SDS Compare aligns starts or corresponding events to zero for one numeric signal per recording from two recordings with matching units. Stack lanes on one Y scale. Preserve source identity, caches, annotations and routing for inspection and export. [Comparison adapter](https://github.com/Open-CMSIS-Pack/cmsis-timeline-ui/blob/199fe7d69d46f934add36e12d9c7302eff67a1cc/BackendExampleSpec.md#recording-comparison)

## SDS recording adapter

The following sections describe the reference Node adapter. Check the [extension reader](../../src/backend/sdsSource.ts) and [local contract](SDS_BACKEND_SPECIFICATION.md) for supported inputs and differences.

Pass a path or `{path,projectPath?,directory?,label?,variant?,files?,waitForIndex?}` to `examples/backends/sds-backend`. Publish indexing progress per stream. With `waitForIndex:true`, await indexing before registration. Watch selected files/metadata. Retain old readers until in-flight reads finish. [Adapter](https://github.com/Open-CMSIS-Pack/cmsis-timeline-ui/blob/199fe7d69d46f934add36e12d9c7302eff67a1cc/examples/backends/sds-backend/index.js) · [Reload](https://github.com/Open-CMSIS-Pack/cmsis-timeline-ui/blob/199fe7d69d46f934add36e12d9c7302eff67a1cc/examples/backends/sds-backend/live.js)

### SDS recording inputs

Open `<stream>.<label>[.p].sds` with matching `<stream>.sds.yml` or `.yaml`. Projects (`*.sdsio.yml/.yaml`) declare unique `sdsio.streams[].name`. Resolve `workdir` and `metadir` relative to the project (defaults `.` and `workdir`), playback `recdir` relative to `workdir`. Group by directory, label and recording/playback variant. Offer separate sets where both variants exist, falling back to available files for other streams. Let the user resolve ambiguity. Standalone recordings use adjacent metadata.

### SDS block layout and time mapping

Each block is little-endian `u32 timeslot, u32 payloadBytes` followed by exactly that many bytes. Index empty blocks (zero samples). A nonempty payload contains one optional packed header and whole packed records. Reject truncation, unsupported layouts and partial records per stream.

| Metadata | Decode and catalogue |
| --- | --- |
| Values | Read `sds.header[]` then repeated `sds.content[]` in declaration order, little-endian without padding. Each `value` names a field unique within the stream. Types are `intN_t,uintN_t` (N = 8, 16, 32, 64), `float` (32-bit) and `double` (64-bit). `dim-x,dim-y` default to 1. Arrays are row-major. Scalar readings use `raw × scale + offset` (defaults 1, 0) and optional unit. Class values plot the raw index and display its label from `sds.classes[].values`. Retain arrays for inspection and exact raw integers for export. |
| Audio | `sds.content[0].audio` declares PCM `format,bit-depth,channels`. Generate channel field names and signal labels from `Channel 1` onward. `sds.sample-frequency` supplies Hz. One frame holds one little-endian sample per channel. Read unsigned 8-bit centered at 128 or signed 16/24/32-bit. Legacy PCM uses the scalar `value` names. |
| Image | `sds.content[0].image` defines `pixel_format,width,height` and `stride_bytes` or per-plane strides. Preserve row padding. Support RAW8/10, RGB565/888, YUYV, UYVY, YUV444, NV12/21/16/61, I420, YUV422P and YUV444P. RAW10 uses low 10 bits of little-endian u16, RGB565 uses R5:G6:B5 and packed YUV444 uses the low three nibbles of little-endian u16 in Y,U,V order. Decode YUV using limited-range BT.601. Media layouts have no separate value header. |
| Mapping | Use stream name as stream ID/label. Scalar header/content fields and PCM channels each get one XY signal. Array fields omit `signalId`. Images get one Filmstrip signal. SDS signal IDs are JSON-serialized `[streamId,section,fieldName]` (image: `[streamId,"image","frame"]`). Give each ready stream its own range scope with `blockTimeSlots:true`. Publish readiness/errors independently, plus description, metadata, counts and units. |

| Source time | Conversion in the SDS worker |
| --- | --- |
| Block ticks | `tick-frequency` defaults to 1000 Hz. Extend a backward u32 jump greater than half the range by one wrap epoch. For a smaller backward jump compensate the difference to keep time monotonic and mark subsequent time unreliable. Preserve original ticks. |
| Recording set | For each tick frequency, unwrap first ticks relative to the first stream at that rate using the signed 32-bit difference. Convert to ns by `ticks × 1e9 / tickFrequency` and subtract the earliest first-block time across the set, including hidden streams. Independent clock origins require an owner-supplied anchor. |
| Records | For `n>0` samples with frequency `f`, `period=min(1e9/f, (nextBlockTime−blockTime)/n)` in ns (next time defaults to infinity). Sample `i` is at `blockTime+i×period`. Use `sample-frequency` or legacy `frequency`. Without a rate, collections share the block time. Use declared explicit timestamps when available. Application-specific timestamp fields require an owner-supplied unit/origin mapping. |

[SDS block layout implementation](https://github.com/Open-CMSIS-Pack/cmsis-timeline-ui/blob/199fe7d69d46f934add36e12d9c7302eff67a1cc/examples/backends/sds-backend/layout.js) · [SDS reader](https://github.com/Open-CMSIS-Pack/cmsis-timeline-ui/blob/199fe7d69d46f934add36e12d9c7302eff67a1cc/examples/backends/sds-backend/stream.js)

### SDS vector view

The SDS adapter accepts `vector-3d: {fields: [Gyro X, Gyro Y, Gyro Z], label: 3D angular velocity}` on a project stream in `sdsio.streams[]`. Resolve the three distinct scalar fields with matching units in the declared axis order. Publish their signal IDs as `stream.vector3D.inputs`. Omit the view when the project has no declaration. Report invalid declarations as catalogue diagnostics. Preserve valid declarations in captures. [Gyroscope project](https://github.com/Open-CMSIS-Pack/cmsis-timeline-ui/blob/199fe7d69d46f934add36e12d9c7302eff67a1cc/examples/gyroscope/gyroscope.sdsio.yml) · [Catalogue fields](https://github.com/Open-CMSIS-Pack/cmsis-timeline-ui/blob/199fe7d69d46f934add36e12d9c7302eff67a1cc/InterfaceSpec.md#source-catalogue-and-view-configuration)

### SDS time-slot boxes

Every ready stream advertises `blockTimeSlots:true` on its range scope, including empty streams. Declare `infoLane` on the scope while the stream has at least one indexed block. Use the stable row ID `timeslots:<scopeId>`, label **Info** and `rangeTypes:[23]`. A block with zero payload bytes qualifies as a point slot. Publish a catalogue update when the first block is indexed or the stream becomes empty again. [Catalogue declaration](https://github.com/Open-CMSIS-Pack/cmsis-timeline-ui/blob/199fe7d69d46f934add36e12d9c7302eff67a1cc/InterfaceSpec.md#source-catalogue-and-view-configuration)

When time slots are enabled, emit `0x17` for blocks that intersect the visible interval `[start,end)` in a requested scope. Use the snapshot's data revision, including for requests with an empty trace list. End at `start + recordCount × effectivePeriod`, capped at the next anchor. Images use indexed duration. Zero duration is a point. Leave gaps unboxed. Floor start, ceil exclusive end, clip to raster, deduplicate identical records per scope and preserve touching boxes. SDSIO playback steps form a separate sequence. [SDS time-slot lanes](#sds-time-slot-display)

Advertise `timeSlot` and resolve hits (`at`) and strict steps (`previous`, `next`) against the indexed blocks of the requested scope. Return exact `{time,end}` in recording time, including for a block narrower than one display column. For coincident starts, return the last block at that time. [Time-slot lookup](https://github.com/Open-CMSIS-Pack/cmsis-timeline-ui/blob/199fe7d69d46f934add36e12d9c7302eff67a1cc/InterfaceSpec.md#time-slot-lookup)

For offline replay carry each eligible scope’s `blockTimeSlots:true` and any InfoLane declaration in the capture catalogue. Resolve the same queries from `stream.blocks[]` or comparison `stream.timeSlotsByScope[scopeId]` on the aligned clock. Set `end` to `time` for point slots.

### SDS speech prompts

For an indexed project PCM stream, read the optional UTF-8 `sessions.tsv` beside its recording. Match exactly one row by the recording basename in column `sds`. Read `voice`, the whitespace-separated words in `prompt_order` and the pause duration `silence_ms` by column name. For each word, read the frame count from `<metadir>/tts-model-vocab/<voice>/<word>/<voice>_nohash_0.wav`. Resolve each clip inside the vocabulary directory and require its PCM format, channel count and sample rate to match the stream.

Place a pause of `silence_ms × sampleRate / 1000` whole frames before the first word and after each clip. Convert each clip's first and exclusive end frame to the recording clock as `stream.start + frame × 1e9 / sampleRate` ns. In the speech example's `AudioIn.1.sds`, the 500 ms lead-in and the 12,494-frame `zero` clip at 16 kHz give the word interval `[0.500000,1.280875)` s. `ModelOut` carries the separate timestamped classification results.

Require the computed session length to match contiguous, reliable SDS blocks, allowing zero padding shorter than the last block. If the manifest, clips or recording fail these checks, omit the word signal and keep the audio and its time-slot boxes available. [Speech prompt reader](https://github.com/Open-CMSIS-Pack/cmsis-timeline-ui/blob/199fe7d69d46f934add36e12d9c7302eff67a1cc/examples/backends/sds-backend/speech-prompts.js)

Publish one **Spoken words** signal with the JSON-serialized ID `[streamId,"info","speech-prompts"]`, graph type `Slices` (handle 3) and `infoOnly:true`. Bind it to the audio scope through `infoLane.signalIds` so a group or audio-channel assignment includes it in the same **Info** row. Preserve its `{kind:"interval",time,end,display}` samples in a full capture. `display` contains the original prompt word. [InfoLane](https://github.com/Open-CMSIS-Pack/cmsis-timeline-ui/blob/199fe7d69d46f934add36e12d9c7302eff67a1cc/GuiSpec.md#infolane)

### SDS inspection

Inspect the last block at or before the cursor, including empty blocks, or return `null` before the first. Return requested header, all records or image, metadata and extent. Plot header fields once per block, content per record. Full-frame reads return the original image at the selected time. Cursor lookup searches observations.

### SDS tag files

For label `demo` find `demo.sds-tag.yml` (recording) and `<stream>.demo.sds-tag.yml` (stream) in the set directory or beside data files. For a new scope create `sds-tag: {tags: []}`. Preserve existing files, watch edits and republish catalogue/data. Publish validation errors in catalogue diagnostics. [Tag display](#data-tags)

```yaml
sds-tag:
  tags:
    - timeslot: 110
      value: trigger
    - timeslot: 125
      end-timeslot: 140
      value: [gate, open]
```

`timeslot` and optional `end-timeslot` are u32 ticks. Omit the end for a point. For an interval the converted end must follow the start. `value` accepts a number, boolean, string or nonempty list of distinct such values. Join lists with a comma followed by a space. Optional `class` references declared labels and constrains the values. Use the stream’s tick clock for stream tags. A nonempty recording-wide file currently requires a common tick frequency across contributing streams with data.

For `A.demo.sds-tag.yml`, tick 100 at wall-clock zero, 1000 Hz, `T0=0`, `Δt=1 ms`, `W=40` gives `(x,x2,text) = (10,10,"trigger"), (25,40,"gate, open")`. Both carry `scope:"stream", streamId:"A"`. Return `{x1:25,x2:40,what:16}` separately. [Expected drawing](#data-tags)

### SDS backend integration

Index each recording once. Store offset, size, raw tick, mapped time and record count per block for viewport, media, inspection, Fit and export. Publish per-stream readiness/errors.

Cache decoded PCM pages per stream and snapshot, bounded to 4 MiB of sample/extrema arrays and 4,096 entries. Store min/max per complete group of 32 frames per channel. When a group fits in one raster column, reduce its min, max and last frame directly. Reduce split groups sample by sample. Cold and cached paths must produce identical XY bytes.

For XY reduction, order timestamp ties by file order. For a constant `v` in Auto, pad each side by `max(10⁻¹², 0.01 × abs(v))`. Transition Snap breaks equal-distance ties toward the earlier transition. Session Fit uses selected streams and applicable tags. [Common reduction](https://github.com/Open-CMSIS-Pack/cmsis-timeline-ui/blob/199fe7d69d46f934add36e12d9c7302eff67a1cc/InterfaceSpec.md#reduction-and-coordinates) · [Selection queries](https://github.com/Open-CMSIS-Pack/cmsis-timeline-ui/blob/199fe7d69d46f934add36e12d9c7302eff67a1cc/InterfaceSpec.md#source-queries)

**Tag files.** The editable profile’s `addTag` action sends `addTagFile` with `{streams:[{id,label}]}` via worker to host. Return `addTagFile` via worker with `{}` (recording) or `{streamId}`. The GUI calls the same-named RPC with that scope, gets `{file,path}` and receives a catalogue update. The host may handle the action directly. [Event delivery](https://github.com/Open-CMSIS-Pack/cmsis-timeline-ui/blob/199fe7d69d46f934add36e12d9c7302eff67a1cc/InterfaceSpec.md#session-ui-events)

**Full export.** Preserve the metadata text in `stream.sdsMetadata`, optional project `stream.sdsView`, and original block `timeslot,size`. Preserve value/image payload bytes in `block.sdsPayloadBase64`. Audio carries its original PCM in WAV. Map streams, samples, tags and quality into the [portable capture](https://github.com/Open-CMSIS-Pack/cmsis-timeline-ui/blob/199fe7d69d46f934add36e12d9c7302eff67a1cc/InterfaceSpec.md#create-and-reopen-an-interactive-html-report).

### Project state and lifecycle

| Storage | Contents |
| --- | --- |
| Project `*.sdsio.yml` | Under `sdsio.streams[]`, set `display: hide` for hidden streams and list hidden fields in `hide-values`. Remove overrides when selected. Both default to selected. Merge only the changed field. Keep `*.sds.yml` source metadata read-only. |
| `<project>.sdsio.yml.view.json` or `<recording>.sds.view.json` | Top-level `{"version":1,"views":{}}`. Recording keys are JSON-serialized `[projectOrRecordingPath, recordingDirectory, label, variant]`, with paths relative to the companion using `/`. Recording and playback variants are independent. Comparison keys start with `"comparison"` followed by ordered tuples of recording key array, signal ID and synchronization time. Store beside the first source. |
| View entry | Use [presentation state](https://github.com/Open-CMSIS-Pack/cmsis-timeline-ui/blob/199fe7d69d46f934add36e12d9c7302eff67a1cc/InterfaceSpec.md#presentation-state) for time, cursor, scroll, focus, presentations and layers. Omit `focus.lane` unless a specific lane has focus. Standalone and comparison entries also store `streams,signals` visibility maps. |
| Open panel / HTML | VS Code serializes a static panel ID, source and optional focused presentation at bootstrap. Restore the latest state for that panel ID, accepting legacy serialized state. Fresh panels use the recording’s saved view. Each open panel and separate signal window owns its state. HTML embeds its initial state. |

<a id="saving-project-state"></a>

Update memory on input. Coalesce writes after 200 ms idle. Reopen from pending state and flush on close/deactivation. Under lock, reread, merge the changed field or view entry and replace the file atomically, preserving other windows’ choices. Passive opens and playback ticks never write defaults.

## Proposed slot labels in the Info row

The SDS block header supplies the original unsigned 32-bit tick. Inspection, cursor reads and capture exports preserve it. The status bar shows the inspected tick. A `timeSlot` lookup returns the time interval. Each viewport range carries only its column bounds and type.

**Proposed transport.** Bind an `infoOnly` Slices signal to the existing Info row, as for spoken words. A block with tick `217700700` projected to columns `[7, 107)` would supply `{x:7, x2:107, text:"217700700"}` through the existing item transport. Preserve tick zero and the original value after counter wrap. [SDS slot display](#sds-time-slot-display) · [Range format](https://github.com/Open-CMSIS-Pack/cmsis-timeline-ui/blob/199fe7d69d46f934add36e12d9c7302eff67a1cc/InterfaceSpec.md#common-timeline-range-packet)

### Placement and clipping

| Layout option | Placement |
| --- | --- |
| Single line | Show the word and number side by side when both fit. Give the word priority on overlap. |
| Stacked | Put the word on the upper line and the number in the lower-left corner of the box. |

For either option, clip each text overlay to the visible box interior, ending before the next box. Restore the clip for the next overlay. Show the number only when one block owns the box and all digits fit. Skip point slots. Word shading spans the full word interval. Verify with a long word beside a labelled box while panning and zooming.

## Verification

### Viewer checks

| Exercise | Expected |
| --- | --- |
| Open the gyro fixture in a light theme with cursor readouts off, then enable its declared 3D view, X spectrogram and custom angular speed | All three XY lanes show their upper and lower limits in the theme foreground. The fixture has 96 × 32 float32 XYZ samples at 256 Hz (12 s). X has 16 Hz and is 60 deg/s at 3 s. Z has 32 Hz. Each view can detach. [Fixture generator](https://github.com/Open-CMSIS-Pack/cmsis-timeline-ui/blob/199fe7d69d46f934add36e12d9c7302eff67a1cc/examples/gyroscope/generate.py) |
| Open speech recording 1 on desktop and offline. Zoom across the first two words. | The orange stroke before `zero` in **Info** marks its clip start at 0.500 s. The translucent orange interval ends at 1.280875 s. Slot boundaries continue through the pause until `one` starts at 1.780875 s. The PCM channel is the audio group's only waveform. |
| Open an SDS audio recording with a tag file, then clear every selectable curve in an SDS group and pan. | **Data tags** appears below the ruler. The backend-declared **Info** lanes keep showing ranges. A visible lane can request ranges with an empty trace list. |
| Open an empty SDS stream, append a complete block with zero payload bytes, then empty the stream again. | The scope advertises support throughout. The **Info** lane appears with the point slot and is removed when the stream becomes empty. |
| Compare two recordings with different SDS block boundaries and select a slot in the first recording's **Info** row. | Each row identifies its source and shows its own boundaries. Shading follows the first source's interval on its InfoLane and on both data lanes. |

### SDS bytes to pixels

Use `Probe.sds.yml` and `Probe.demo.sds` in one directory. The hex dump contains two consecutive storage blocks.

```yaml
sds:
  name: Probe
  tick-frequency: 1000
  sample-frequency: 1000
  content: [{value: level, type: uint16_t}]
```

```hex
0A 00 00 00 02 00 00 00 03 00
0E 00 00 00 02 00 00 00 09 00
```

Expect `level=3` at 0 ms and `level=9` at 4 ms. Use `t0=0 ns`, `dt=1000000 ns`, `width=5`, fixed limits `[0,15]`, lane height 30 CSS px. The XY payload after the 64-byte header is `01 00 33 83 05 00 99 89`. With overlays off, Steps paints row 19 in columns 0–3 and rows 13–19 in column 4. Discrete paints only `(0,19)` and `(4,13)`. At 3 ms, cursor lookup returns the observation at 0 ms with value 3. Inspect selects tick 10, payload size 2. Export from a zoomed view and repeat both queries offline.

#### Signal ends and time slots

With 1 ms per column, use audio samples at 0, 1 and 6 ms. Blocks cover `[0,2)` and `[6,7)` ms. At 6 ms place an empty block before the sampled block. Add two empty blocks at 9 ms. Enable **Time-slot boxes**.

| Viewport | Expected |
| --- | --- |
| `[0,10)` | XY ends at column 6. Return `(0,2,0x17)`, `(6,6,0x17)`, `(6,7,0x17)` and one `(9,9,0x17)` for the InfoLane. A `timeSlot` query at 6 ms returns `{time:6000000,end:7000000}`. |
| `[3,6)` | A left carry plus `0xC040` holds across all three columns. |
| `[7,11)` | Empty XY and a point slot at column 2. Cursor lookup at 10 ms still returns the 6 ms observation. |
| `[7,11)`, scope only | A request with `traces:[]` returns the same point slot for the InfoLane on desktop and offline. |
| Pan/zoom while pending | Keep the final vertical. Bound a confirmed hold by the reprojected original raster edge. Reversing a pan restores cached data until its replacement is ready. |

For a 1 kHz audio stream starting at 5 ms, use two two-frame prompt clips, `one` and `two`, with a 2 ms pause before, between and after them. The shared Info row must show `one` over `[7,9)` ms and `two` over `[11,13)` ms. Query the gap and repeat after HTML export. Both workers must return time slots for the recorded audio and no word in the gap. [SDS integration test](https://github.com/Open-CMSIS-Pack/cmsis-timeline-ui/blob/199fe7d69d46f934add36e12d9c7302eff67a1cc/examples/backends/sds-backend/test/recording.test.js)
