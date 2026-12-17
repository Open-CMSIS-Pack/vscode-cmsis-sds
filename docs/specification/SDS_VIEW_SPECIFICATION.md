# SDS Data view specification

## VS Code editor

The SDS Data view is a VS Code webview editor containing exactly one CMSIS Timeline UI control.
The control must fill the editor's entire content area and resize with it. The extension must not
add toolbars, sidebars, status bars or other controls inside the editor.

CMSIS Timeline UI defines [layout, controls and interactions](https://github.com/Open-CMSIS-Pack/cmsis-timeline-ui/blob/199fe7d69d46f934add36e12d9c7302eff67a1cc/GuiSpec.md).
The extension follows the [system architecture](https://github.com/Open-CMSIS-Pack/cmsis-timeline-ui/blob/199fe7d69d46f934add36e12d9c7302eff67a1cc/SystemSpec.md#system-architecture),
mounts the control through the [viewer API](https://github.com/Open-CMSIS-Pack/cmsis-timeline-ui/blob/199fe7d69d46f934add36e12d9c7302eff67a1cc/GuiSpec.md#host-and-viewer-api)
and passes the [SDS backend binding](SDS_BACKEND_SPECIFICATION.md#host-distribution-and-binding) through the [backend interface](https://github.com/Open-CMSIS-Pack/cmsis-timeline-ui/blob/199fe7d69d46f934add36e12d9c7302eff67a1cc/InterfaceSpec.md).

Call `ViewerUI.mount` with `endpoint`, `sourceId`, `token`, `profile:"sds"`, `hostEvents:true` and
`readOnly:true`. Use the forwarded endpoint for remote sessions. Dispose the control on `pagehide`.

## Opening recordings

Opening a recording from the Arm SDS sidebar, a file command or Quick Open launches the editor in VS Code Desktop.
The extension opens the selected `.sds` file and its [matching streams](SDS_BACKEND_SPECIFICATION.md#recording-sets-and-metadata)
on one timeline. Opening a recording is static by default. **Open Live System Analyzer** polls for new data.

The [panel controller](../../src/viewer/systemAnalyzerPanel.ts) identifies a panel by recording group,
SDSIO configuration path and live mode. Opening another member of the same group reveals the existing panel.
If the set of files has changed, the controller replaces the panel.

## Viewer configuration

The extension keeps visibility and presentation choices in memory while the panel is open, including
when hidden. It leaves the recording and `*.sdsio.yml` unchanged. Changing the active configuration
or its source settings closes panels bound to that configuration and prompts the user to reopen them.

For restoration, the [webview](../../src/viewer/systemAnalyzerHtml.ts) saves only the descriptor version,
recording path, optional configuration path and live flag. VS Code restores the panel with a fresh
backend session. Closing the panel releases its listeners and backend resources.

## VS Code integration

- **Diagnostics** appear in the Arm SDS output channel. See [metadata lookup](SDS_BACKEND_SPECIFICATION.md#recording-sets-and-metadata) for fallback behavior.
- **Export** uses the VS Code save dialog for the selected table (CSV or TSV) or the full recording
  ([interactive HTML or analysis report](SDS_BACKEND_SPECIFICATION.md#portable-reports)).
  Analysis reports accept an optional narrative and compute evidence locally.
