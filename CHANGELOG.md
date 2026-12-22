# Change Log

## Unreleased

- Fixed metadata editing and CSV export ignoring the active SDSIO configuration's `metadir` when recordings and metadata are stored separately (#286).

- Opening an SDS channel now loads every sibling with the same recording label as a channel group in System Analyzer, including `.p.sds` files.

- Replaced deprecated data/media viewers with System Analyzer for every SDS sidebar, file-menu and Quick Open path in the POC; removed their UI settings, React/Ant Design runtime and bundles.
- The extension uses cmsis-timeline-ui release 0.3.0 for the block recording layout, timed annotations and synchronized image views. Channel discovery and grouped data access are implemented by the host and backend.
- Added standalone offline HTML/report generation, a local report API, and full-recording snapshots.
- Added desktop remote endpoint forwarding with credential-free restoration and restricted CSP.
- Detect changed static recordings/metadata before returning stale indexed data; report live source errors and recovery in Arm SDS diagnostics.
- Validate runtime artifacts, the original UI archive and lockfile hashes and package contents before packaging; exclude local chat diagnostics and development scratch files.

- Bound System Analyzer worker startup to ten seconds, terminate failed workers, and allow retry after startup failure.

## 0.13.0

- Added a user-level SDSIO monitor port setting with automatic fallback to an OS-assigned port when the preferred port is unavailable.
- Restore data, image, audio, and video viewer tabs with their recording and metadata files after reloading the workspace.
- Fixed reading and saving image, audio, and video SDS metadata files that do not define scalar data channels.
- Added playback controls to the image viewer, using the stream sample frequency as the playback frame rate.
- Aligned SDS and SDSIO schemas, snippets, generated sample projects, and metadata templates with SDS Framework 3.1.0 metadata fields.
- Improved SDS sample timing for records containing multiple frames and corrected displayed recording intervals for custom tick frequencies.
- Improved decoding of truncated image data so incomplete RAW8, Bayer, and grayscale frames remain viewable.
- Improved SDS Explorer refresh behavior so recorded file sizes and flag changes update without unnecessary full tree refreshes.
- Disabled SDSIO record and play controls when the extension is not connected to the SDSIO server.
- Synchronized media viewer playback controls for matching SDS recordings and timestamps.
- Updated SDSIO play, record, and stop command state when recording or playback is started and stopped by the connected hardware.
- Improved chart layout resizing and initial cursor synchronization in data and audio viewers.
- Improved security handling for metadata/config file creation and webview message validation.
- Improved CMSIS pack root discovery for SDS Check by falling back to the default pack cache location and showing clearer errors.
- Updated README usage guidance and screenshots.
- Improved audio playback to play only the visible range.
- Improved image stream playback to stop at the final frame instead of looping.

## 0.11.0

- Combined SDSIO Flags and SDS Explorer into one streamlined control.
- Improved file and SDS group handling in Explorer.
- Streamlined SDS actions, menus, and context commands.
- Added actions to ellipsis menu to open and close an SDS configuration.
- Added support for SDS stream labels.
- Added schema based validation and auto-completion support in editor for `sdsio.yml` and `sds.yml` files.
- Added SDS Check action for `.sds` files.
- Enhanced data and audio viewers with new line chart interactions.
- Improved cursor synchronization between media and data views.
- Improved SDSIO terminal startup, shutdown, and PowerShell handling.
- Improved SDSIO terminal handling/shutdown behavior, if users launch or stop SDSIO from VS Code.
- Updated SDS Framework / SDSIO tooling support, if this changes compatibility or bundled tool behavior.
- Improved diagnostic output formatting, if users see validation/check results.

## 0.9.0

- First public release of the extension.
- Improve/reactify component.
  - Synchronize Data Views with Media Viewers (video, image, audio).
  - Add a new Audio Media Viewer.
  - Include sdsio-server component.
  - Add Server UI Controlls to sdsio-server (Record/Playback/Stop, Flags).
- Fix package name and publisher in package.json.
- Remove transparent background of PNG icon.
- Update extension icon to use new Arm marketplace image.
- Update SDS file handling to support optional '.p' suffix in regex patterns.

## 0.8.1.34

- Initial private release of extension pack on GitHub.
