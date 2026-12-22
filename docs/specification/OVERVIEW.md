# Arm SDS extension specifications

## Component responsibilities

The **SDS View** is a tree in the VS Code primary sidebar. It manages recordings (`*.sds`),
stream metadata (`*.sds.yml`) and SDSIO configuration files (`*.sdsio.yml`).

Opening a recording from the tree launches the **SDS Data View** in the editor area.
The extension manages editor commands, configuration and lifecycle. A single CMSIS Timeline UI
control fills the webview and requests data for the visible time range.

```mermaid
flowchart TB
    subgraph extension["VS Code SDS Extension"]
        tree["SDS View · Primary sidebar tree<br/>SDS files, 
        metadata and SDSIO configuration"]
        subgraph editor["SDS Data View · VS Code editor"]
            host["Editor commands, configuration and lifecycle"]
            ui["CMSIS Timeline UI control<br/>Rendering, navigation and interaction"]
            host -->|Hosts in a webview| ui
        end
        tree -->|Opens recording| host
    end

    api["Timeline Interface"]
    backend["SDS Backend<br/>Decoding, indexing and timing"]
    files["SDS Recordings and Metadata"]
    future["Future Trace and Event Backends"]

    ui <--> api
    api <--> backend
    backend -->|Reads| files
    api <-.-> future

    style ui fill:#cce9fa,stroke:#0078a8,color:#000
    style api fill:#d8f3e4,stroke:#238552,color:#000
    style future fill:#eeeeee,stroke:#999999,color:#000
```

## Which specification to use

### Arm SDS extension

| Topic | Description |
| --- | --- |
| 📄 [SDS Data view design](SDS_DATA_VIEW_SPECIFICATION.md) | Defines the view layout, timeline controls and VS Code integration. |
| 📄 [Viewer configuration](SDS_DATA_VIEW_SPECIFICATION.md#viewer-configuration) | Defines how stream and value selections persist. |
| 📄 [Backend contract](SDS_BACKEND_SPECIFICATION.md) | Defines how the extension opens recordings, supplies timeline data and exports CSV and TSV files. |
| 📄 [SDS timeline profile](SDS_TIMELINE_PROFILE.md) | Maps decoded SDS data to Timeline UI signals, time slots and inspection results. |
| 📄 [Test specification](TEST_SPECIFICATION.md) | Defines reference datasets, acceptance tests, expected results, visual checks and performance criteria. |

### SDS Framework

| Topic | Description |
| --- | --- |
| 🌐 [SDS concepts and file format](https://github.com/ARM-software/SDS-Framework/blob/main/documentation/theory.md) | Explains how SDS organizes and timestamps recorded data. |
| 🌐 [Metadata and configuration](https://github.com/ARM-software/SDS-Framework/blob/main/documentation/yaml.md) | Defines the YAML formats for describing streams and configuring SDSIO. |
| 🌐 [SDS utilities](https://github.com/ARM-software/SDS-Framework/blob/main/documentation/utilities.md) | Covers tools for recording, playing back and checking SDS data. |

### CMSIS Timeline UI

| Topic | Description |
| --- | --- |
| 🌐 [System architecture](https://github.com/Open-CMSIS-Pack/cmsis-timeline-ui/blob/199fe7d69d46f934add36e12d9c7302eff67a1cc/SystemSpec.md#system-architecture) | Describes the responsibilities of the host, timeline viewer and backend. |
| 🌐 [Backend behavior](https://github.com/Open-CMSIS-Pack/cmsis-timeline-ui/blob/199fe7d69d46f934add36e12d9c7302eff67a1cc/InterfaceSpec.md) | Defines how the backend responds to viewer requests and reports errors. |
| 🌐 [Viewer API](https://github.com/Open-CMSIS-Pack/cmsis-timeline-ui/blob/199fe7d69d46f934add36e12d9c7302eff67a1cc/GuiSpec.md#host-and-viewer-api) | Defines the interface the extension uses to open and control the timeline viewer. |
