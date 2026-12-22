[![Releases](https://img.shields.io/github/v/tag/Open-CMSIS-Pack/vscode-cmsis-sds.svg?sort=semver)](https://github.com/Open-CMSIS-Pack/vscode-cmsis-sds/releases)
[![License Apache-2.0](https://img.shields.io/badge/License-Apache--2.0-green?label=LICENSE)](LICENSE)
[![CI Build and Test](https://img.shields.io/github/actions/workflow/status/Open-CMSIS-Pack/vscode-cmsis-sds/ci.yml?logo=arm&logoColor=0091bd&label=CI%20Build%20and%20Test)](https://github.com/Open-CMSIS-Pack/vscode-cmsis-sds/actions/workflows/ci.yml?query=branch:main)
[![Markdown Lint](https://img.shields.io/github/actions/workflow/status/Open-CMSIS-Pack/vscode-cmsis-sds/markdown.yml?logo=arm&logoColor=0091bd&label=Markdown%20Lint)](https://github.com/Open-CMSIS-Pack/vscode-cmsis-sds/actions/workflows/markdown.yml?query=branch:main)
[![CodeQL Analysis](https://img.shields.io/github/actions/workflow/status/Open-CMSIS-Pack/vscode-cmsis-sds/codeql.yml?logo=arm&logoColor=0091bd&label=CodeQL%20Analysis)](https://github.com/Open-CMSIS-Pack/vscode-cmsis-sds/actions/workflows/codeql.yml?query=branch:main)
[![OpenSSF Scorecard](https://api.securityscorecards.dev/projects/github.com/Open-CMSIS-Pack/vscode-cmsis-sds/badge)](https://securityscorecards.dev/viewer/?uri=github.com/Open-CMSIS-Pack/vscode-cmsis-sds)
[![Dependency Review](https://img.shields.io/github/actions/workflow/status/Open-CMSIS-Pack/vscode-cmsis-sds/dependency-review.yml?logo=arm&logoColor=0091bd&label=Dependency%20Review)](https://github.com/Open-CMSIS-Pack/vscode-cmsis-sds/actions/workflows/dependency-review.yml?query=branch:main)
[![Maintainability](https://qlty.sh/badges/f6b3a42f-666f-45a5-9ee2-5f9a51ef78af/maintainability.png)](https://qlty.sh/gh/Open-CMSIS-Pack/projects/vscode-cmsis-sds)
[![Code Coverage](https://qlty.sh/badges/f6b3a42f-666f-45a5-9ee2-5f9a51ef78af/coverage.png)](https://qlty.sh/gh/Open-CMSIS-Pack/projects/vscode-cmsis-sds)

# Arm SDS

Arm SDS is a VS Code extension for capturing, replaying, inspecting, and validating synchronous data streams
from embedded systems. It provides a graphical interface for the
[Synchronous Data Stream (SDS) Framework](https://www.keil.arm.com/packs/sds-arm/overview/), which brings reproducible
real-world sensor, audio, image, video, and algorithm data into DSP, ML, and Edge AI development. Captured streams can
be reviewed, labeled, and exported for offline analysis, DSP development, and ML training and testing.

SDS recordings turn real-world observations into reusable datasets and repeatable test cases. Use them to train or
optimize ML models, reproduce a problem, compare algorithm or model versions, and verify a change on target hardware or
an FVP simulation model. Arm SDS lets you review SDS data from both environments; its built-in SDSIO-Server connects
only to physical targets to record and play back data.

![Get started with Arm SDS](https://github.com/Open-CMSIS-Pack/vscode-cmsis-sds/blob/main/docs/SDS-Intro-F10.gif?raw=true)

## What you can do

- Capture real-world sensor and media data from an embedded target and preserve it as a reusable engineering asset.
- Explore synchronized inputs and algorithm results together to understand system behavior and identify problems.
- Replay the same inputs to reproduce issues and compare algorithms, models, parameters, targets, or software versions.
- Turn recordings into repeatable test cases and datasets for DSP and ML development, validation, regression testing,
  and CI workflows.

## How it works

The [SDS Framework](https://www.keil.arm.com/packs/sds-arm/overview/) manages periodic fixed-size data
blocks as well as variable-size or irregularly timed streams. An SDS-enabled application can record sensor, audio,
image, and video input streams together with algorithm output. During playback, it feeds previously captured streams
into the application while recording new output, enabling repeatable validation and optimization.

The diagram below shows a target connected through USB. A physical
target can also connect through a serial port, a TCP/IP socket, or an RTT connection. See
the [SDS template application](https://arm-software.github.io/SDS-Framework/main/template.html) for the target-side
application structure and instructions for configuring these interfaces.

![How Arm SDS connects to target hardware](media/diagrams/top-level-architecture.png)

The Arm SDS VS Code extension provides a user interface for the SDSIO-Server and SDS data file viewers. It uses the following files:

| File | Purpose |
|------|---------|
| [`*.sdsio.yml` control file](https://arm-software.github.io/SDS-Framework/main/utilities.html#sdsio-control-file-sdsioyml) | Controls the SDSIO interface, working directories, playback test cases, and flag labels. |
| `*.sds` | SDS data file that stores a recorded synchronous data stream. |
| `*.sds.yml` or `*.sds.yaml` | Describes stream names, data types, sample rates, scaling, units, and media formats. |

## Prerequisites

Recording data from or playing data back to a target requires:

- A physical target running an application that integrates the SDS Framework and an SDSIO Client interface. The
  application defines the streams to record or play and transfers them through USB, serial, a TCP/IP socket, or an RTT
  connection exposed as a local socket. The
  [SDS template application](https://arm-software.github.io/SDS-Framework/main/template.html) provides a starting point
  for integrating SDS with target hardware and an algorithm.
- An [`*.sdsio.yml` control file](https://arm-software.github.io/SDS-Framework/main/utilities.html#sdsio-control-file-sdsioyml) that matches the SDSIO interface implemented by the target. It configures the target
  connection, directories for SDS data and metadata files, and optional playback steps. You can create this file with
  **Create Configuration** or open one supplied with an [SDS example](https://github.com/Arm-Examples/SDS-Examples).

The target application must be running and its configured USB, serial, network, or debug connection must be available
before Arm SDS can connect through the SDSIO-Server. Existing SDS recordings can be inspected without a
connected target.

## Workflow

1. Open the matching [`*.sdsio.yml` control file](https://arm-software.github.io/SDS-Framework/main/utilities.html#sdsio-control-file-sdsioyml) and connect Arm SDS to the SDS-enabled target.
2. Capture changing real-world sensor, audio, image, or video input streams, optionally together with algorithm output.
3. Inspect and label the recording, then preserve it as a reusable engineering asset.
4. Replay the captured input streams on hardware or an FVP simulation model while recording new algorithm output.
5. Compare results across models, parameter sets, targets, or software versions and add the test to regression or CI.

This workflow makes failures reproducible and provides evidence that an algorithm change fixes the original condition.
[Making Edge AI development more productive](https://developer.arm.com/community/arm-community-blogs/b/tools-software-ides-blog/posts/making-edge-ai-development-more-productive) exemplifies the overall development flow for ML applications.

## Connect to a target

The SDSIO-Server records and plays SDS data through a physical target connection. It supports USB, serial,
and TCP/IP socket interfaces; RTT connections use a local socket exposed by the debug adapter. FVP simulation does not
use the SDSIO-Server, but connects through the VSI3 interface using the same [`*.sdsio.yml` control file](https://arm-software.github.io/SDS-Framework/main/utilities.html#sdsio-control-file-sdsioyml).

1. Open the **SDS Data view** and select **Open SDS Configuration** to load an existing [`*.sdsio.yml` control file](https://arm-software.github.io/SDS-Framework/main/utilities.html#sdsio-control-file-sdsioyml). Use
   **New SDS Configuration** only when starting a new configuration.
2. Select **Connect SDSIO Monitor**. Arm SDS starts the server with the active [`*.sdsio.yml` control file](https://arm-software.github.io/SDS-Framework/main/utilities.html#sdsio-control-file-sdsioyml) and connects the monitor to it.
3. Use **Record**, **Play**, **Stop**, and the user flags to interact with the target.

## Configure an SDS workspace

The [`*.sdsio.yml` control file](https://arm-software.github.io/SDS-Framework/main/utilities.html#sdsio-control-file-sdsioyml) configures both the extension UI and the data workflow. For a target connection, it selects the SDSIO-Server interface. A new USB target configuration looks like this:

```yaml
sdsio:
  interface:
    usb:
  workdir: .
  metadir: .
  play:
    - step: Baseline test
      labels:
        - 0
  flag-info:
    - 0: Enable preprocessing
    - 1: Input variant B
    - 2: Record camera input
```

| Property | Description |
|----------|-------------|
| `interface` | Selects the USB, serial, or socket connection between a target and SDSIO-Server. Ignored by the VSI3 interface of FVP simulation models. |
| `workdir` | Directory containing recorded `.sds` files, relative to the [`*.sdsio.yml` control file](https://arm-software.github.io/SDS-Framework/main/utilities.html#sdsio-control-file-sdsioyml). |
| `metadir` | Directory containing `*.sds.yml` metadata, relative to the [`*.sdsio.yml` control file](https://arm-software.github.io/SDS-Framework/main/utilities.html#sdsio-control-file-sdsioyml). |
| `play` | Defines files and test cases available for playback. |
| `flag-info` | Labels for the eight application flags shown in the SDS Data view. |

## User interface

Select the **Arm SDS** icon in the VS Code Activity Bar to access the **SDS Data view**. It combines the active [`*.sdsio.yml` control file](https://arm-software.github.io/SDS-Framework/main/utilities.html#sdsio-control-file-sdsioyml), target connection controls,
user flags, stream groups, metadata, and SDS recordings.

![SDS Data view with an active configuration](media/screenshots/sds-view-open-configuration.png)

1. The **SDS Data view toolbar** contains **Actions** for playback, recording, target connection, configuration-file
   access, and other commands.
2. **Tree View item inline actions** provide frequently used commands for a specific SDS stream or file, such as
   editing its metadata or opening it in System Analyzer.
3. The **Tree View item context menu** provides all commands available for the selected item, including validation,
   metadata editing, viewing, CSV export, and deletion.

### Commands

The View Actions and item menus provide commands for target control, configuration management, and SDS files. You can
also open the VS Code [Command Palette](https://code.visualstudio.com/docs/getstarted/userinterface#_command-palette)
and type **SDS** to find commands that apply without a selected Tree View item.

![SDS Data view actions and More Actions menu](media/screenshots/toolbar.png)

| Command | What it does |
| --- | --- |
| Start Playback | Connect to the SDSIO-Server if necessary, select a configured playback test case, and start playback to the target. |
| Start Recording | Connect to the SDSIO-Server if necessary and start recording SDS streams from the target. |
| Stop IO (Playback/Recording) | Stop the active recording or playback operation. |
| (Dis-)Connect SDSIO Monitor | Start or stop the SDSIO-Server using the target information in the active [`*.sdsio.yml` control file](https://arm-software.github.io/SDS-Framework/main/utilities.html#sdsio-control-file-sdsioyml). |
| Open sdsio.yml file | Open the active [`*.sdsio.yml` control file](https://arm-software.github.io/SDS-Framework/main/utilities.html#sdsio-control-file-sdsioyml) in the editor. |
| Open Configuration in Workspace | Select an [`*.sdsio.yml` control file](https://arm-software.github.io/SDS-Framework/main/utilities.html#sdsio-control-file-sdsioyml) found in the current workspace and make it active. |
| Create Configuration | Create an [`*.sdsio.yml` control file](https://arm-software.github.io/SDS-Framework/main/utilities.html#sdsio-control-file-sdsioyml) from the default template, make it active, and open it in the editor. |
| Open SDS Configuration | Select an [`*.sdsio.yml` control file](https://arm-software.github.io/SDS-Framework/main/utilities.html#sdsio-control-file-sdsioyml) with a file picker. If it is outside the workspace, open its folder as the workspace. |
| Close Configuration | Close the active [`*.sdsio.yml` control file](https://arm-software.github.io/SDS-Framework/main/utilities.html#sdsio-control-file-sdsioyml). |
| Refresh | Refresh the SDS Data view. |
| Open SDS in System Analyzer | Open numeric, audio, image, or video data in the shared System Analyzer; prompt for a file when none is selected. |
| Open System Analyzer | Select an SDS file for System Analyzer. View the selected stream or its configured recording set. The Export menu offers interactive HTML, CSV and TSV files. |
| Check Data File | Run the extension's bundled SDS Check on the selected SDS file. Results appear in a task terminal. |
| Export SDS to CSV | Run the bundled `sds-convert` task on the selected SDS file and its metadata. |
| Create / Edit Metadata (YAML) | Create a metadata template when needed and open the stream's metadata file in the editor. |
| Open Metadata Information | Open the existing metadata file associated with an SDS stream group. |
| Delete SDS File | Confirm and permanently delete the selected SDS file, then refresh the SDS Data view. |
| Quick Open SDS File | Find SDS files in the workspace, select one with Quick Pick, and open it in System Analyzer. |
| Initialize SDS Workspace | Open or create a workspace and ensure that it contains an `sds_recordings` directory. |
| Show Diagnostics | Show the **Arm SDS** output channel. |
| Clear Diagnostics Log | Clear the **Arm SDS** output channel. |

For recordings in the active project, **Create / Edit Metadata (YAML)** and **Export SDS to CSV** first look for
`<stream>.sds.yml` in the matching subdirectory under `metadir`, then directly under `metadir`, then beside the
recording. If no file exists, the editor creates one at the first location. Without `metadir`, both commands
use the recording directory. CSV export requires an existing metadata file.

CSV and TSV exports open a new VS Code terminal for each `sds-convert csv` task.
The terminal shows the command and its output. Terminate the task to cancel conversion.
The SDS Data View applies the selected signals and time range to the converted data
and saves the result as CSV or TSV.

### View SDS data

Click any `.sds` recording in the SDS Data view to open System Analyzer. Numeric, audio, image and video recordings use the same shared UI. The POC replaces the deprecated data/media viewers; existing **Open SDS Data viewer** and **Open Media Viewer** command IDs forward to System Analyzer.

The associated metadata defines decoding, units and sample timing. With no metadata, the viewer displays each block's payload size. Invalid configured metadata produces an explicit diagnostic. Inspect blocks and repeated records, navigate or zoom the timeline, and view waveforms or filmstrips in the panel. Viewing and playback do not modify recordings or configuration files.

The active SDSIO configuration determines which streams open together. For example, if
`sdsio.streams` lists both `accel` and `audio`, opening `accel.0.sds` also opens `audio.0.p.sds`
from the same directory. The complete recording label must match. Selecting another member
of the set focuses the existing panel. Each stream has its own metadata and visibility.
Unlisted streams and recordings without an applicable configuration open individually.

Speech fixture recordings can show timed words in each audio group's **Info** lane. Set the project's `metadir`,
place `sessions.tsv` beside the `.sds` file, and keep the original clips under
`<metadir>/tts-model-vocab/<voice>/<word>/<voice>_nohash_0.wav`. The tab-separated manifest needs the columns
`sds`, `voice`, `prompt_order` (space-separated words), and `silence_ms`; `sds` must match the recording filename.
The backend checks the clip format, silence durations, recording continuity and final padding before showing labels.
Pauses remain blank. Missing or mismatched fixtures simply omit the labels. This supports integer PCM recordings;
32-bit float audio does not use these fixture labels. Reopen the view after changing only the manifest or vocabulary clips.
Interactive HTML exports embed the labels and do not need the manifest or WAV files when reopened.

File opens are static. Use **SDS Tools: Open Live System Analyzer** to poll a recording that may still be growing (4 MiB limit). Complete blocks remain queryable while an incomplete tail is pending. Live updates refresh the available interval. Playback uses the bounds selected when it starts. Reopen to select a different metadata path. Live mode watches the channels present when the view opens. Open a channel again to include files created later. Closing the view stops polling.

Desktop remote hosts resolve the WebSocket endpoint through VS Code forwarding. Browser-only VS Code is unsupported. Automated forwarding/CSP tests pass; installed remote-host acceptance remains outstanding.

### User flags

User flags are application-defined bits in the target's `sdsFlags` value. Arm SDS can set or clear these bits through
the SDSIO-Server monitor interface; the target application decides what each bit does. A single firmware image can
therefore select algorithm options, run A/B tests, or inject test conditions without rebuilding the application.

The `flag-info:` section of the [`*.sdsio.yml` control file](https://arm-software.github.io/SDS-Framework/main/utilities.html#sdsio-control-file-sdsioyml) assigns meaningful labels to the flags displayed by Arm SDS. These
labels are for the user interface and do not define the target behavior. Playback steps can also set or clear flags to
apply the required application state before replaying a stream. See
[User flags in the SDSIO documentation](https://arm-software.github.io/SDS-Framework/main/utilities.html#flag-info)
for the related `flag-info:`, `setflags:`, and `clearflags:` properties.

You can rename a flag in the SDS Data view; the label is saved in the active [`*.sdsio.yml` control file](https://arm-software.github.io/SDS-Framework/main/utilities.html#sdsio-control-file-sdsioyml).

![Renaming an SDS flag](media/screenshots/sdsio-flags-rename.png)

## Settings

Configure Arm SDS under **Extensions > Arm SDS** in the VS Code Settings editor, which describes each option and its
default value. The SDSIO monitor-port setting is machine-scoped; when using a remote extension host, change it in
**Remote Settings**. Changes apply on the next connection.

## Standalone reports and embedding

Enable **Export** in the System Analyzer toolbar settings and choose **Interactive HTML report** to save the complete recording, including hidden signals, in one file. Open the HTML in a browser to explore it offline. The report API also accepts a locally supplied analysis narrative.

Export currently accepts up to 4 MiB of SDS source bytes, 262,144 observations and 8 MiB of embedded capture JSON. Oversized exports fail explicitly. Reports preserve original samples, PCM, images, metadata, block boundaries, inspection and derived analysis.

Other extensions can call the exported `createReport({ recording, output, narrative?, streamIds?, sourceReferences?, signal? })` service after activating `arm.cmsis-sds`. Input/output paths belong to the extension host; output must end in `.html`. The [backend contract](docs/specification/SDS_BACKEND_SPECIFICATION.md#portable-reports) documents the API.

Trusted host extensions can register bundled custom views with `registerViewModule(id, javascript)` before opening a view or generating a report. The returned disposable unregisters future use; open views keep their original module snapshot. Registered modules are embedded in reports, including hidden views. Recordings and metadata never automatically load scripts.

## Troubleshooting

### The SDSIO-Server does not connect

- Make sure an [`*.sdsio.yml` control file](https://arm-software.github.io/SDS-Framework/main/utilities.html#sdsio-control-file-sdsioyml) is active and its `interface` matches the target firmware and connection.
- Confirm that the target application is running and its USB, Ethernet, or RTT connection is available.
- Open **View > Output**, select **Arm SDS**, and review the executable, [`*.sdsio.yml` control file](https://arm-software.github.io/SDS-Framework/main/utilities.html#sdsio-control-file-sdsioyml), monitor port, and errors.
- Disconnect before changing the [`*.sdsio.yml` control file](https://arm-software.github.io/SDS-Framework/main/utilities.html#sdsio-control-file-sdsioyml) or connection interface, then connect again.

### The preferred monitor port is unavailable

The local monitor uses TCP port `6060` by default. The extension automatically reuses only a server it launched
for the selected control file. An SDSIO `INFO` greeting identifies the protocol, not the server's configuration.
If another server is detected, connection is refused without stopping it. Disconnect an extension-owned server
or manually close an external server when safe, then connect again. Servers from other VS Code windows are
also treated as external.

When no server is detected, the extension checks port availability on `127.0.0.1`, matching the server's listening
address. If the port is occupied by another application or access is denied, the operating system
selects an available port, which is passed to both server and client. The selected port appears in the **Arm SDS**
output channel; the setting itself is not changed. A TCP connection alone is not considered a successful monitor
connection: the extension must receive SDSIO `INFO`, including after launching a new server.

This check cannot detect firewall filtering, and another process could claim the port before server startup. If
problems persist, allow the SDSIO-Server through the local firewall or choose another
`cmsis-sds.sdsio.monitorPort` in VS Code User or Remote Settings.

### Recordings or metadata do not appear

- Check that `workdir` and `metadir` are valid paths relative to the active [`*.sdsio.yml` control file](https://arm-software.github.io/SDS-Framework/main/utilities.html#sdsio-control-file-sdsioyml).
- Refresh the SDS Data view after files are created outside VS Code.
- Check that metadata uses the stream-group base name and ends in `.sds.yml` or `.sds.yaml`.

### A viewer cannot decode a file

- Verify the data type, sample rate, block layout, and media properties in the associated metadata.
- Use **Check Data File** to verify the recording.
- Use **Open SDS in System Analyzer** for numeric, audio, image, and video data.

### Check Data File cannot find SDS Check

SDS Check is bundled in the extension's `tools` directory (`sds-check.exe` on Windows, `sds-check` on Linux/macOS).
It does not require an installed SDS software pack, `CMSIS_PACK_ROOT`, or a separate Python installation.
If the executable is missing, reinstall the extension for your platform. When running from source, download the bundled
SDS tools as described in [CONTRIBUTING.md](CONTRIBUTING.md#bundled-sds-tools).

## Links

- [Arm SDS pack overview](https://www.keil.arm.com/packs/sds-arm/overview/)
- [SDS Framework documentation](https://arm-software.github.io/SDS-Framework/main/index.html)
- [SDS template application](https://arm-software.github.io/SDS-Framework/main/template.html)
- [SDS data-file format](https://arm-software.github.io/SDS-Framework/main/theory.html)
- [SDS YAML metadata format](https://arm-software.github.io/SDS-Framework/main/theory.html#yaml-metadata-format)
- [`*.sdsio.yml` control file](https://arm-software.github.io/SDS-Framework/main/utilities.html#sdsio-control-file-sdsioyml)
- [SDS examples](https://github.com/Arm-Examples/SDS-Examples)
- [Report an Arm SDS extension issue](https://github.com/Open-CMSIS-Pack/vscode-cmsis-sds/issues)

## Building from source

Run `npm run setup` before building. This downloads and verifies the pinned CMSIS Timeline UI release ZIP,
caches its npm package, and installs the locked dependencies. See [the contribution guide](CONTRIBUTING.md#system-analyzer-build-and-smoke-test)
for private-repository authentication, CI setup and offline cache reuse.
