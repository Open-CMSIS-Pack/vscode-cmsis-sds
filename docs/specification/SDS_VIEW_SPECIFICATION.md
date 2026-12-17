<!-- markdownlint-configure-file {"MD024": {"siblings_only": true}} -->

# SDS Data view specification

<!-- markdownlint-disable MD013 -->
<!-- markdownlint-disable MD060 -->

## Scope

This document preserves the SDS Data view design and diagnostic guidance. It describes the target experience, including proposed features. For the controls shipped by the shared viewer, see the [SDS Viewer profile](https://github.com/Open-CMSIS-Pack/cmsis-timeline-ui/blob/199fe7d69d46f934add36e12d9c7302eff67a1cc/GuiSpec.md#sds-viewer-profile), [toolbar](https://github.com/Open-CMSIS-Pack/cmsis-timeline-ui/blob/199fe7d69d46f934add36e12d9c7302eff67a1cc/GuiSpec.md#toolbar) and [graph types](https://github.com/Open-CMSIS-Pack/cmsis-timeline-ui/blob/199fe7d69d46f934add36e12d9c7302eff67a1cc/GuiSpec.md#graph-types).

**Current extension behavior.** Arm SDS opens matching streams on one timeline. Presentation choices last for the session. Tag-file actions and persistent SDSIO selections remain [deferred](TODO.md#deferred-scope-and-unresolved-upstream-policies). The [local backend contract](SDS_BACKEND_SPECIFICATION.md#host-distribution-and-binding) governs read-only operation.

## Viewer ownership and embedding

Use the shared viewer for every SDS opening command. The extension handles file selection, [authorized bindings](SDS_BACKEND_SPECIFICATION.md#host-distribution-and-binding), diagnostics and native file actions. The viewer owns layout, media controls, interaction and presentation state. Keep media in the shared panel and keep each window's presentation independent.

The [standalone host](../../examples/system-analyzer/README.md) must support multiple independently bound viewers outside VS Code. Each instance must resize, interact and dispose independently. The viewer must work without extension commands, workspace state, SDS file paths or Node APIs. On disposal, release listeners, observers, renderers, audio resources and the binding.

Hosts that provide custom views must bundle imports and precompile transformations before calling `registerViewModule`. Preserve the input signal order and follow the [custom view API](https://github.com/Open-CMSIS-Pack/cmsis-timeline-ui/blob/199fe7d69d46f934add36e12d9c7302eff67a1cc/GuiSpec.md#custom-view-api). Apply the [export safety rules](SDS_BACKEND_SPECIFICATION.md#offline-execution-and-export-safety) to every registered module.

## Terminology

Term                    | Meaning
:-----------------------|:--------------------------------------------------------------
**Recording set**       | SDS data files with one `<label>` that are opened together.
**Workspace**           | Synchronized editor area containing the time ruler, optional tag lane, and stream panels.
**Time cursor**         | Shared position used to inspect all streams and tags at one timeslot.
**Data tag lane**       | Conditional time-based display of all applicable point or interval data tags.
**Stream panel**        | Container representing one selected SDS stream.
**Stream heading**      | Stream name taken from `sdsio.streams[].name`.
**Stream statistics**   | Stream description, total data-block count, and selected data-block size in bytes.
**Stream content**      | Type-specific information and controls for the selected data block.
**Stream viewer area**  | Type-specific graphical representation of stream data.

## Input files

See [recording sets and metadata](SDS_BACKEND_SPECIFICATION.md#recording-sets-and-metadata) for sibling discovery, playback suffixes and metadata lookup. A stream without optional metadata can still show payload size. A missing explicitly configured metadata file produces a diagnostic.

The design also allows stream and recording tag files. See the [reference tag schema](https://github.com/Open-CMSIS-Pack/cmsis-timeline-ui/blob/199fe7d69d46f934add36e12d9c7302eff67a1cc/BackendExampleSpec.md#sds-tag-files) and [tag controls](https://github.com/Open-CMSIS-Pack/cmsis-timeline-ui/blob/199fe7d69d46f934add36e12d9c7302eff67a1cc/GuiSpec.md#data-tags). The tag lane described below is a design requirement for future integration.

## Viewer configuration

The [reference host](https://github.com/Open-CMSIS-Pack/cmsis-timeline-ui/blob/199fe7d69d46f934add36e12d9c7302eff67a1cc/BackendExampleSpec.md#project-state-and-lifecycle) stores visibility choices in `sdsio.streams[]` using `display: hide` and `hide-values`. The Arm SDS extension keeps these choices in memory. Restoring a panel uses the [bootstrap descriptor](../../src/viewer/systemAnalyzerHtml.ts) to open a fresh session. Exported reports carry their own [presentation state](https://github.com/Open-CMSIS-Pack/cmsis-timeline-ui/blob/199fe7d69d46f934add36e12d9c7302eff67a1cc/InterfaceSpec.md#presentation-state).

## Overall screen layout

Opening a recording from the SDS Data view launches the System Analyzer editor with a toolbar, a shared time ruler, and stream panels. When an applicable `*.sds-tag.yml` file is present, one data tag lane is shown below the time ruler. The time ruler, optional tag lane, and stream viewer areas use the same horizontal time scale and are a synchronized viewing space. A shared time cursor extends through the tag lane, when present, and all stream viewers.

The workspace scrolls vertically when the selected stream panels do not fit. Horizontal navigation changes the visible time range for all time-based lanes and stream viewer areas together.

The left column containing the stream heading and stream content can be resized but cannot be collapsed completely. Its minimum width is 80 px. The stream viewer areas use the remaining horizontal space and are the primary viewing area.

```txt
+---------------------------------------------------------------------------------------+
| Toolbar                                                                               |
+------------------------+--------------------------------------------------------------+
|                        | Time ruler                                                   |
|                        | Data Tag lane (only when tag file is present)                |
+------------------------+--------------------------------------------------------------+
| Stream heading         | Stream statistics                                            |
| Stream content         | Stream viewer area                                           |
+------------------------+--------------------------------------------------------------+
| Stream heading         | Stream statistics                                            |
| Stream content         | Stream viewer area                                           |
+------------------------+--------------------------------------------------------------+
| Statusbar                                                                             |
+---------------------------------------------------------------------------------------+
```

### Toolbar

The toolbar contains commands that affect the complete view, including navigation, timeline zoom, and stream selection. Toolbar buttons use icons from the [Visual Studio Code Codicon library](https://microsoft.github.io/vscode-codicons/dist/codicon.html) and provide a text tooltip with the control name and description.

The following controls are required:

Control             | Control type           | VS Code Codicon | Feature
:-------------------|:-----------------------|:-----------------|:-------------------------------
**Displayed Streams** | Multi-select drop-down | `list-selection` | Lists the entries from `sdsio.streams` and controls which stream panels are displayed. Checked entries are visible; unchecked entries are hidden. The selection is stored as described in [Viewer configuration](#viewer-configuration).
**Zoom In**         | Button                 | `zoom-in`        | Reduces the visible time range while preserving its center position. This changes the SDS timeline scale, not the VS Code window zoom.
**Zoom Out**        | Button                 | `zoom-out`       | Increases the visible time range while preserving its center position. This changes the SDS timeline scale, not the VS Code window zoom.
**Zoom to Fit**     | Button                 | `screen-full`     | Adjusts the visible time range to show the complete time span of all displayed streams and applicable data tags.
**Previous Block**  | Button                 | `arrow-left`      | Moves the shared time cursor to the previous timeslot containing a data block in any displayed stream.
**Next Block**      | Button                 | `arrow-right`     | Moves the shared time cursor to the next timeslot containing a data block in any displayed stream.
**Add Data Tag File** | Button                 | `new-file`       | Opens a selection for a stream-specific or sensor-fusion tag file and creates the applicable `*.sds-tag.yml` file for the selected recording label. The new file contains an empty `tags:` list.

Changing the displayed-stream selection updates the stream panels without changing the selected recording label or the current time range.

### Time ruler

The time ruler shows the visible time range and provides the common horizontal reference for tags and stream data. Timeslot values are converted to time using the stream `tick-frequency`.

### Data Tag lane

A single data tag lane appears directly below the time ruler only when an applicable `*.sds-tag.yml` file is present. It displays all applicable data tags along the common time axis. Point tags mark one timeslot and interval tags span their start and stop timeslots. When no applicable data tag file is present, the data tag lane is omitted and consumes no screen space.

After an empty data tag file is created, the data tag lane is visible but does
not contain any tag markers.

Sensor-fusion and stream-specific tags share this lane. Their visual presentation identifies tag type and scope without adding another tag lane.

### Stream panel

A stream panel is the visual container for one selected SDS stream. Stream panels are arranged vertically and remain aligned to the common time axis.

Each stream panel contains:

- A **stream heading** that identifies the stream.
- **Stream statistics** that show the stream description, total data-block count, and selected data-block size.
- **Stream content** that presents type-specific information and controls for the selected data block.
- A **stream viewer area** that presents the type-specific graphical view.

The stream name appears only once, in the stream heading.

### Stream heading

The stream heading shows the `name:` of the corresponding entry in `sdsio.streams`. It contains no second copy of the stream name from the SDS metadata or data filename.

### Stream statistics

Stream statistics contain the stream description, total number of data blocks in the stream, and selected data-block size, using this format:

```txt
<description> blocks: <number> size: <bytes> bytes
```

`<description>` is the optional `sds.description` value from the stream metadata. It is omitted when the metadata does not provide a description.

`blocks:` reports the total number of data blocks in the stream. `size:` reports the size of the currently selected data block.

#### Diagnostic indication

Severity             | Location                    | VS Code icon | Behavior
:--------------------|:----------------------------|:-------------|:-------------------------------
Error                | Affected stream statistics  | `error`      | The stream panel remains visible. Reliably decoded content before the error may be shown, but decoding stops at an uncertain record boundary.
Warning              | Affected stream statistics  | `warning`    | The stream remains usable and unaffected content continues to be displayed.
Cross-stream warning | View-level status bar       | `warning`    | Selecting the indicator lists the affected streams or tags.
Normal state         | No diagnostic indicator     | None         | The viewer presents the defined empty, absent, or unmapped state without reporting a problem.

The diagnostic icon appears at the end of the applicable diagnostics line. For
a stream-local diagnostic, this is the stream statistics line. For a
cross-stream diagnostic, this is the view-level status-bar line.

Stream-local diagnostics appear in the affected stream's statistics. An error
indicator is used when the stream cannot be decoded reliably:

- Its metadata or data file is missing or unreadable.
- Its metadata does not conform to `sds.schema.json`.
- A record header or payload is truncated, or its block size extends beyond the
  data file.
- A value-list block is smaller than its fixed header, or the remaining bytes
  are not a multiple of the content-record size.
- An audio or image block size is incompatible with its metadata.

Selecting the indicator shows the severity, a concise description, the file,
and the affected timeslot or byte offset when known. A panel with an error
remains visible; content before the error may be shown when it was decoded
reliably, but content at and after an uncertain record boundary is not decoded.

Warnings that concern one stream also appear in that stream's statistics. A
structured-output header count that differs from the decoded content-record
count and a `hide-values:` name that is absent from the metadata are warnings.
The latter does not prevent the remaining values from being displayed.

Cross-stream and annotation warnings appear once in the view-level status bar,
where selecting the warning lists the affected streams or tags. These include:

- incompatible `tick-frequency` values or timeslot domains among streams that
  are expected to be synchronized;
- displayed stream time ranges that do not overlap;
- no matching timeslots in an overlapping range;
- a tag outside every applicable stream's time range;
- an unresolved class reference, conflicting definitions of a global class,
  or a classified tag value absent from its class.

"No matching timeslots" means that no pair of displayed stream blocks has the
same exact timeslot in their overlapping range. It is informational timing
guidance, not a decoding error. No tolerance is inferred: asynchronous streams
are allowed, and the absence of a block at any particular cursor position is a
normal state.

The following states do not display an error or warning by themselves:

- no stream block at the current time cursor;
- a valid zero-size data block;
- no applicable data tag file, or an applicable file with `tags: []`;
- a stored class index without a mapped label (displayed as `?`).

A zero-size block retains its position on the shared time scale. Its stream
content is empty: a value or audio graph shows a gap, and an image stream shows
no frame for that timeslot. The block remains selectable so that its timeslot
can still be correlated with other streams.

#### Diagnostic guidance

Selecting a diagnostic indicator shows the corrective guidance applicable to
that condition:

Condition                                  | Suggested correction
:-------------------------------------------|:-------------------------------
Metadata or data file missing or unreadable | Check the configured `workdir:`, `metadir:`, stream name, recording label, file permissions, and file location.
Metadata schema validation failed           | Correct the metadata at the reported YAML path using `sds.schema.json` as the format reference.
Truncated record or invalid block boundary  | Recreate or recapture the recording and check the data-transfer path. Do not decode records after the uncertain boundary.
Value-list block has an incompatible size   | Check the declared header and content data types against the binary producer layout.
Audio or image block has an incompatible size | Check its format, dimensions, channels, bit depth, stride, and plane layout against the producer.
Structured header count mismatch            | Correct the producer's header count or the metadata so that it matches the number of content records derived from the block size.
Stale `hide-values:` entry                   | Remove or rename the entry in `*.sdsio.yml` to match a value in the stream metadata.
Incompatible timeslot domains or `tick-frequency` values | Use the same timeslot origin and `tick-frequency` for streams that are expected to be synchronized.
Displayed stream ranges do not overlap      | Check that the streams use the intended recording label and were captured from the same operation.
No matching timeslots in an overlapping range | Confirm whether the streams are intentionally asynchronous; otherwise check their timeslot generation.
Tag outside the applicable recording        | Check the data tag filename scope and its `timeslot:` and `end-timeslot:` values.
Unresolved or conflicting class definition  | Define the class in an applicable stream and ensure every definition of that global class has the same mapping and selection behavior.
Classified tag value absent from its class   | Correct the tag label or add the corresponding label to the applicable class definition.

Normal states do not have a diagnostic indicator. An unmapped stored class
index remains valid and is displayed with `?`; add its integer-to-label mapping
only when a label is required.

### Stream content

Stream content occupies the left side of a stream panel below the stream heading. Its information and controls depend on whether the stream is an [image stream](#image-stream), [audio stream](#audio-stream), or [value-list stream](#value-list-stream).

### Stream viewer area

The stream viewer area occupies the right side of a stream panel. It presents an image, audio waveform, or selected value plots as specified by the stream type. Time-based views use the shared horizontal time scale and remain aligned with the time ruler, the data tag lane when present, and other stream panels.

### Status bar

The status bar reports the recording label, visible time range, cursor timeslot, and loading or validation status.

## Image stream

An image stream is identified by an `image:` entry in `sds.content`.

### Stream content

The stream content area shows the image format and dimensions from the stream metadata:

- `pixel_format`
- `width` × `height`

The content area does not provide graphical-value checkboxes for an image stream.

### Stream viewer area

The stream viewer area displays the decoded image from the data block selected by the shared time cursor. Moving to another data block updates the displayed image. The image is scaled to fit the available viewer area while preserving its aspect ratio.

## Audio stream

An audio stream is identified by an `audio:` entry in `sds.content`.

### Stream content

The stream content area shows the audio format from the stream metadata:

- `format`
- `bit-depth`
- `channels`
- `sample-frequency`

The content area does not provide graphical-value checkboxes for an audio stream.

### Stream viewer area

The stream viewer area displays the audio samples as a waveform on the shared time axis. The data block selected by the shared time cursor is visually distinguishable from the other audio data.

## Value-list stream

A value-list stream is identified by one or more `value:` entries in `sds.content`. It can also contain the optional `sds.header` values defined for each data block.

### Stream content

The stream content area shows the value names from the metadata and the decoded values from the data block selected by the shared time cursor.

The stream content uses a table in which the decoded values are shown beside
their signal names. The table contains the selection controls, signal names,
and decoded values; it does not add data-format or other metadata columns.

Each graphically selectable scalar value has a row containing:

- A checkbox that controls whether the value is shown in the stream viewer area.
- A color indicator that is shown only when the checkbox is selected. Its color
  matches the color used to represent that value in the stream viewer area.
- The value name from the corresponding `sds.header[].value` or `sds.content[].value` entry.
- The decoded value from the selected data block.

When a value references a class definition, the decoded value is shown as the
stored numeric index followed by its class label, for example `2 (car)`. The
same representation is used in value tooltips. An unmapped index is shown with
`?` in place of a label, for example `7 (?)`, and does not make the data block
invalid. The checkbox selects the complete value, not individual class labels.

When a data block contains a header, its values are shown once. When it contains multiple content records, the repeated values are shown for every record in a table.

Changing a checkbox affects only the graphical representation. Unselected values remain visible in the stream content area. Value selections apply to the complete stream, are stored in the SDSIO configuration file as described in [Viewer configuration](#viewer-configuration), and are not changed when another data block is selected.

### Stream viewer area

The stream viewer area plots only the values selected by the stream-content
checkboxes. Each selected scalar value has a separate graphical signal lane
and uses the color shown by its indicator in the stream content area. All
signal lanes use the shared time axis and remain horizontally aligned.

Header values are plotted once per data block. Content values are plotted according to their record and sampling semantics. Variable-length records remain available in the stream-content table even when they cannot be represented as a time-based plot.

For a value that references a class, the graph plots its stored numeric index.
The class label is descriptive and does not replace the numeric plot value.
