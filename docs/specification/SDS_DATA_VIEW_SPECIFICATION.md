# SDS Data view specification

<!-- markdownlint-disable MD013 -->
<!-- markdownlint-disable MD060 -->

## Scope

The SDS Data view lets users inspect a single stream or a [recording set](#recording-set)
along with applicable data tags on a shared timeline. Recordings and stream metadata are read-only.

This specification covers layout and user interactions. Dotted paths identify
[YML nodes](https://arm-software.github.io/SDS-Framework/main/yaml.html) within a file.

## VS Code integration

The view opens as a webview panel in the VS Code editor area. A single CMSIS
Timeline UI control fills the panel, resizes with it and provides all in-panel controls.
Use the [block recording layout](https://github.com/Open-CMSIS-Pack/cmsis-timeline-ui/blob/c8fea647652a0874384cdbed125f80138534486d/GuiSpec.md#block-recording-layout).
This specification defines the SDS-specific controls, file actions and display rules.

The extension connects the control to the SDS backend in local and remote sessions
and handles file selection, diagnostics and native file dialogs.
The extension provides [CSV and TSV exports](SDS_BACKEND_SPECIFICATION.md#csv-and-tsv-exports)
through VS Code commands. Each conversion opens a new integrated terminal
showing the `sds-convert` command and its output.

Show the recording label in the editor tab title. Use VS Code progress indicators
during loading and validation. Report connection failures and other runtime errors
through VS Code notifications and the **Arm SDS** output channel.

## Opening recordings

Open a recording from the Arm SDS sidebar, a file command or Quick Open in VS Code Desktop.
Recordings open in static mode by default.
**Open Live System Analyzer** follows new data as it arrives.

Opening another member of the same set activates the existing view when the configuration
and live mode match. If the set membership has changed, replace the view.

## Terminology

Term                    | Meaning
:-----------------------|:--------------------------------------------------------------
**Recording set**       | [Group of configured streams](#recording-set) opened together for one recording label.
**Workspace**           | Scrollable area below the toolbar.
**[Marker](#marker-and-cursor)** | Time that selects the current block in each stream.
**[Cursor](#marker-and-cursor)** | Time indicated by the mouse pointer.
**[Global Data tag lane](#global-data-tag-lane)** | Tags for the recording as a whole.
**[Stream Data tag lane](#stream-data-tag-lane)** | Tags for one stream.
**[Stream panel](#stream-panel)** | Workspace section for one selected stream.

## SDS Stream Files

### Recording set

The [YML node `sdsio.streams.name`][streams] defines which streams belong
to the same recording set.

Opening an SDS data stream file adds all streams of its recording set with the same
`<label>` to the view panel. An unlisted SDS stream file is added individually.

For example, if `sdsio.streams.name` lists only `Accel` and `Gyro`,
opening `Accel.001.sds` also opens `Gyro.001.sds` from the same directory.
Opening `Temp.001.sds` adds only that stream.

### Input files

The [SDS backend](SDS_BACKEND_SPECIFICATION.md#recording-sets-and-metadata) resolves
metadata and decodes each opened file.

- **Data** comes from one or more `<stream-name>.<label>.sds` or `<stream-name>.<label>.p.sds` files.
- **Metadata** normally comes from `<stream-name>.sds.yml`. If optional metadata is absent,
  show payload size in bytes over time. Missing explicitly configured metadata is an
  [error](#diagnostic-indication).
- **Data tags** come from [SDS data tag files][tag-files]. The filename determines
  the [lane](#data-tag-lanes) for both recorded and playback-generated data.

### Viewer configuration

Streams and graphical values are visible by default. Only visibility changes
update the following [YML nodes][streams] for the matching stream.

Selection | YML node | When cleared | When selected
:---|:---|:---|:---
Stream | `sdsio.streams.display` | Set to `hide`. | Remove the node.
Graphical value | `sdsio.streams.hide-values` | Add the value name to the list. | Remove the name from the list.

Other view state, including the visible time range, marker and cursor positions, column width
and scroll position, is transient. For recording set membership, see the [stream heading menu](#stream-heading-menu).

### View lifecycle

Changing the active `*.sdsio.yml` file or its source settings closes affected views
and prompts the user to reopen them. Visibility changes do not close the view.

When VS Code restores a view, reopen the recording with its configuration and live mode.
Start a fresh backend session and apply the saved selections. Closing the view releases
its session and associated resources.

## Overall screen layout

The time ruler, [data tag lanes](#data-tag-lanes) and time-based stream plots share
one horizontal scale. Horizontal navigation changes the visible range for the entire workspace.

Stream panels stack vertically. The workspace scrolls vertically when they do not fit.

The left column is resizable down to 80 px. The stream viewer areas occupy the remaining width.

```txt
+---------------------------------------------------------------------------------------+
| Toolbar buttons                                                  Warning (if present) |
+------------------------+--------------------------------------------------------------+
|                        | Time ruler                                                   |
|                        | Global Data tag lane (if file exists)                        |
+------------------------+--------------------------------------------------------------+
| Stream heading     ... | Stream statistics                                            |
| Stream content         | Stream Data tag lane (if file exists)                        |
|                        | Stream viewer area                                           |
+------------------------+--------------------------------------------------------------+
| Stream heading     ... | Stream statistics                                            |
| Stream content         | Stream Data tag lane (if file exists)                        |
|                        | Stream viewer area                                           |
+---------------------------------------------------------------------------------------+
```

### Toolbar

Align all toolbar buttons to the left in the order shown below.
The toolbar has no ellipsis (`...`) menu.

Toolbar buttons show the control name and description in a tooltip. Use
[VS Code Codicons](https://microsoft.github.io/vscode-codicons/dist/codicon.html)
except for **First Block** and **Last Block**, which use custom 16 × 16 px SVG
icons in the Codicon style.

Zoom In and Zoom Out
preserve the center of the visible time range and leave the VS Code window zoom unchanged.

Control             | Control type           | Icon            | Feature
:-------------------|:-----------------------|:-----------------|:-------------------------------
**Zoom In**         | Button                 | `zoom-in`        | Reduces the visible time range.
**Zoom Out**        | Button                 | `zoom-out`       | Increases the visible time range.
**Zoom to Fit**     | Button                 | `screen-full`     | Adjusts the visible time range to show the complete time span of all displayed streams and applicable data tags.
Separator           | Vertical line          |                 | Separates zoom controls from block navigation.
**First Block**     | Button                 | ⏮ (custom)       | Moves the marker to the earliest block start across all displayed streams and scrolls to the beginning.
**Previous Block**  | Button                 | `arrow-left`      | Moves the marker to the previous timeslot containing a data block in any displayed stream.
**Next Block**      | Button                 | `arrow-right`     | Moves the marker to the next timeslot containing a data block in any displayed stream.
**Last Block**      | Button                 | ⏭ (custom)       | Moves the marker to the latest block start across all displayed streams and scrolls to the end.
**Add Data Tag File** | Button                 | `new-file`       | Create the global tag file `<label>.sds-tag.yml` with an empty `sds-tag.tags` list. Show the [Global Data tag lane](#global-data-tag-lane). Disable the button if the global tag file already exists.
**Warning**         | Indicator              | `warning`        | Show a single icon at the far right of the toolbar only when [cross-stream or tag warnings](#cross-stream-and-tag-warnings) exist. Its tooltip lists the warnings, affected streams or tags, and suggested corrections.

Block navigation preserves the current zoom level and keeps the marker visible.

### Time ruler

Show the visible time range and the marker and cursor times on the ruler.
Convert timeslots to time using the YML node `sds.tick-frequency`.
Display each ruler label as `[h:][m:]s:ms[.us]`.

Show `.us` only when the tick duration (`1000 / sds.tick-frequency` milliseconds)
is not a whole number of milliseconds. Use the same precision for all labels
on the ruler.

Omit leading zero hours and minutes. Always show seconds. Use two digits
for minutes and seconds when preceded by a larger unit.
Milliseconds and microseconds need no leading zeros.

Tick frequency | Time | Ruler label
:---|:---|:---
500 Hz | 5 seconds and 12 milliseconds | `5:12`
1,000 Hz | 2 minutes and 5 seconds | `2:05:0`
2,000 Hz | 5 seconds, 12 milliseconds and 500 microseconds | `5:12.500`
1,000,000 Hz | 1 hour, 5 seconds and 3 microseconds | `1:00:05:0.3`

### Marker and cursor

A primary mouse click on the time ruler, a data tag lane or a stream viewer area
sets the **marker** at the clicked time. The **cursor** follows the mouse pointer
without moving the marker or changing the selected blocks.

Draw both as vertical lines on the time ruler and extend them through all visible
data tag lanes and stream viewer areas. Use green for the marker and red for the
cursor. Keep the marker visible when the lines coincide.

### Grid lines

Vertical grid lines extend from the time ruler ticks through all data tag lanes
and stream viewer areas. On the ruler, show the time immediately to the right
of each grid line.

Keep adjacent grid lines at least 50 px apart. If the spacing would fall below
50 px, increase the time interval between ticks to show fewer lines and labels.
Keep the grid aligned across all lanes and streams during zooming and scrolling.

### Data tag lanes

Each lane appears only when its matching file exists. An empty `sds-tag.tags`
list leaves the lane visible without tags. A missing file takes no space.

Show point tags as symbols and intervals as spans using the [SDS tag timing rules][tag-files].

#### Global Data tag lane

Show tags from `<label>.sds-tag.yml` directly below the time ruler. The filename omits
`<stream-name>` because the tags apply to the recording as a whole. Streams
sharing these tags must use the same timeslot domain and `sds.tick-frequency`.

#### Stream Data tag lane

Show tags from `<stream-name>.<label>.sds-tag.yml` only in the matching stream panel,
between the stream statistics and the viewer area.

For example, `001.sds-tag.yml` supplies the global lane and `Accel.001.sds-tag.yml`
supplies the lane in the Accel panel. Without `Gyro.001.sds-tag.yml`, the Gyro
panel has no tag lane.

### Stream panel

Each panel pairs the [stream heading](#stream-heading) with [statistics](#stream-statistics)
and the [stream content](#stream-content) with its [viewer area](#stream-viewer-area).

### Stream heading

Show the stream name once, in the heading. Use the YML node `sdsio.streams.name` when configured
and the stream name from the recording filename otherwise.

When the mouse pointer hovers over the stream heading, show the value of the
YML node `sds.description` as a tooltip. Omit the tooltip if the description is absent.

#### Stream heading menu

Each stream heading has an ellipsis (`...`) menu with two items.

Menu item | Type | Behavior
:---|:---|:---
**Recording set** | Checkbox | Checked when the stream name is listed in `sdsio.streams.name`. Check to add the stream to the [recording set](#recording-set). Uncheck to remove its entry from `sdsio.streams`.
**Add stream tag file** | Command | Create `<stream-name>.<label>.sds-tag.yml` for this stream with an empty `sds-tag.tags` list. Show the [Stream Data tag lane](#stream-data-tag-lane). Disable the command if the file already exists.

### Stream statistics

Show the statistics for the block under the marker in each stream.

```txt
[icon] slot: n block: m of t block-size: s bytes
```

Field | Meaning
:---|:---
`[icon]` | Optional [stream error icon](#diagnostic-indication).
`n` | Original timeslot value of the current block, in ticks.
`m` | Number of the current block in the stream, starting at 1.
`t` | Total number of blocks in the stream.
`s` | Payload size of the current block in bytes.

When no block is under the marker, show `-` for `n`, `m` and `s` and retain the
total block count. A zero-byte block has a valid slot and block number and shows
`block-size: 0`.

#### Diagnostic indication

For a [stream error](#stream-errors), show the standard VS Code `error` Codicon
before `slot:`. Otherwise, start the line with `slot:`.

Hovering over the icon shows the error message, affected file, timeslot or byte
offset when known, and suggested correction in a tooltip.

### Stream content

Below the heading, show information and controls for the selected block as defined
for [image](#image-stream), [audio](#audio-stream) and [value-list](#value-list-stream)
streams. Only value-list streams have graphical-value checkboxes.

### Stream viewer area

The right side of the panel shows the stream's image, waveform or value plots.

## Media playback

Each image and audio stream has a **Play/Pause** button. Selecting **Play**
makes that stream the active stream and sets the playback time range.

- **Play** (`play`) starts at the marker. If the marker is unset, use the start
  of the visible range. If the start position is outside the active stream,
  play from the beginning of that stream.
- **Pause** (`debug-pause`) stops playback and leaves the marker at the current time.

During playback, the marker advances with the active stream and updates the
selected block in every displayed stream.

- **Image:** All displayed image streams show their frames at the marker time,
  regardless of which stream started playback.
- **Audio:** Only the active audio stream plays through the speakers. Selecting
  **Play** on another audio stream switches the output to that stream. Selecting
  **Play** on an image stream silences audio.

Clicking the ruler or a lane seeks to that time. A click outside the active
stream's time range stops playback. When paused, moving the marker leaves
playback paused.

## Image stream

An image stream is identified by the YML node `sds.content.image`.

### Image content

Place the [Play/Pause](#media-playback) button before the image format and
dimensions in the stream content area. During playback, display successive
frames at their recorded times.

Read the format and dimensions from the following YML nodes.

- `sds.content.image.pixel_format`
- `sds.content.image.width` × `sds.content.image.height`

Below the format and dimensions, show a thumbnail of the frame at the marker.
The thumbnail area is 70 CSS px high and spans the available width of the left
column. Center the entire frame in this area, preserving its aspect ratio as
the column is resized. If no frame is available, leave the area blank and
ignore clicks.

### Image viewer area

The stream viewer area displays the decoded image from the data block selected by the marker. The image is scaled to fit the available viewer area while preserving its aspect ratio.

### Separate image window

A single primary mouse click on the thumbnail opens a floating VS Code window
directly. The thumbnail has no context menu.

Show the frame at its original resolution (1:1). Show scrollbars when it exceeds the
available space. The window follows the marker, including during playback.
Closing it leaves the SDS Data view open and playback unchanged.

## Audio stream

An audio stream is identified by the YML node `sds.content.audio`.
Place the [Play/Pause](#media-playback) button immediately before the stream
name in the stream heading.

### Audio content

The stream content area shows the audio format from the following YML nodes.

- `sds.content.audio.format`
- `sds.content.audio.bit-depth`
- `sds.content.audio.channels`
- `sds.sample-frequency`

### Audio viewer area

The stream viewer area displays the audio samples as a waveform on the shared time axis. The data block selected by the marker is visually distinguishable from the other audio data.

## Value-list stream

A value-list stream is identified by one or more occurrences of the YML node `sds.content.value`. The optional node `sds.header.value` defines per-block header values.

### Value-list content

Show the selected block as a table without extra metadata columns. Display header
values once and content values for every record. Each graphically selectable
scalar value has a row with the following fields.

- A checkbox that controls whether the value is shown in the stream viewer area.
- A color indicator that is shown only when the checkbox is selected. Its color
  matches the color used to represent that value in the stream viewer area.
- The value name from the corresponding `sds.header.value` or `sds.content.value` entry.
- The decoded value from the selected data block.

When a value references a class definition, the decoded value is shown as the
stored numeric index followed by its class label, for example `2 (car)`. The
same representation is used in value tooltips. An unmapped index is shown with
`?` in place of a label, for example `7 (?)`, and does not make the data block
invalid. Add an integer-to-label mapping only when a label is required.

Each checkbox selects a whole value across all class labels.
Unchecked values remain in the table. Selections apply across all blocks in the
stream and follow the [viewer configuration](#viewer-configuration) rules.

### Value-list viewer area

Plot each checked scalar value in a separate signal lane on the shared time axis.

Header values are plotted once per data block. Content values are plotted according to their record and sampling semantics. Variable-length records remain available in the stream-content table even when they cannot be represented as a time-based plot.

For a value that references a class, the graph plots its stored numeric index.
The class label is descriptive and does not replace the numeric plot value.

## Diagnostic guidance

Report all errors and warnings in the **Arm SDS** output channel.

### Stream errors

Keep the affected panel visible. Stop decoding at an uncertain record boundary.
Previously decoded content may remain visible if reliable.

Condition | Suggested correction
:---|:---
Required data file or explicitly configured metadata missing or unreadable | Check `sdsio.workdir`, `sdsio.metadir`, stream name, recording label, file permissions and location.
Metadata fails `sds.schema.json` validation | Correct the metadata at the reported YML path using the schema.
Truncated record header or payload, or block extending beyond the file | Recreate or recapture the recording and check the data-transfer path.
Value-list block smaller than its fixed header, or remaining bytes not a multiple of the content-record size | Check the declared header and content data types against the binary producer layout.
Audio or image block size incompatible with metadata | Check format, dimensions, channels, bit depth, stride and plane layout against the producer.

### Stream warnings

Keep unaffected content available. Stream warnings do not trigger the error icon.

Condition | Suggested correction
:---|:---
Structured-output header count differs from the decoded content-record count | Correct the producer's header count or the metadata to match the count derived from the block size.
Name in `sdsio.streams.hide-values` absent from metadata | Remove or rename the entry to match a value in the stream metadata.

### Cross-stream and tag warnings

Condition | Suggested correction
:---|:---
Incompatible timeslot domains or `sds.tick-frequency` values | Use the same timeslot origin and `sds.tick-frequency` for streams expected to be synchronized.
Displayed stream ranges do not overlap | Check that the streams use the intended recording label and were captured in the same operation.
No pair of displayed stream blocks has exactly matching timeslots in the overlapping range | Confirm whether the streams are intentionally asynchronous. Otherwise, check their timeslot generation.
Tag outside every applicable stream's time range | Check the tag filename scope and the YML nodes `sds-tag.tags.timeslot` and `sds-tag.tags.end-timeslot`.
Unresolved class reference or conflicting global class definitions | Define the class in an applicable stream and use the same mapping and selection behavior for every definition.
Classified tag value absent from its class | Correct the tag label or add it to the class definition.

The exact timeslot comparison uses no tolerance. This warning provides timing
guidance for asynchronous streams and does not indicate a decoding failure.

### Normal states

Do not report a diagnostic for any of the following states alone.

- No block at the marker.
- A valid zero-size block.
- No applicable tag file or an empty `sds-tag.tags` list.
- An [unmapped class index](#value-list-stream).

A zero-size block retains its position on the shared time scale. Its stream
content is empty: a value or audio graph shows a gap, and an image stream shows
no frame for that timeslot. The block remains selectable so that its timeslot
can still be correlated with other streams.

## References

- [SDS backend specification](SDS_BACKEND_SPECIFICATION.md) defines file handling, timing and session behavior.
- [SDS timeline profile](SDS_TIMELINE_PROFILE.md) maps decoded data to signals and time slots.
- CMSIS Timeline UI defines the [system architecture](https://github.com/Open-CMSIS-Pack/cmsis-timeline-ui/blob/c8fea647652a0874384cdbed125f80138534486d/SystemSpec.md#system-architecture),
  [layout and interactions](https://github.com/Open-CMSIS-Pack/cmsis-timeline-ui/blob/c8fea647652a0874384cdbed125f80138534486d/GuiSpec.md),
  [viewer API](https://github.com/Open-CMSIS-Pack/cmsis-timeline-ui/blob/c8fea647652a0874384cdbed125f80138534486d/GuiSpec.md#host-and-viewer-api) and
  [backend interface](https://github.com/Open-CMSIS-Pack/cmsis-timeline-ui/blob/c8fea647652a0874384cdbed125f80138534486d/InterfaceSpec.md).

[tag-files]: https://arm-software.github.io/SDS-Framework/main/yaml.html#sds-data-tag-files
[streams]: https://arm-software.github.io/SDS-Framework/main/yaml.html#streams
