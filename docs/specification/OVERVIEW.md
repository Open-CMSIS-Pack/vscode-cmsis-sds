# Arm SDS extension specifications

## Component responsibilities

The extension opens a recording set and connects the editor to a backend session.
The viewer requests data for the visible time range as the user zooms or pans.

```mermaid
flowchart TB
    host["Arm SDS extension host<br/>Reads SDSIO configuration, manages editors<br/>and handles diagnostics and file dialogs"]

    subgraph editor["SDS Data view · VS Code editor"]
        ui["CMSIS Timeline UI<br/>Renders the timeline and handles<br/>navigation, inspection and playback"]
    end

    subgraph backend["SDS backend"]
        reader["SDS reader<br/>Finds matching recordings, validates metadata<br/>and decodes time-stamped blocks"]
        adapter["SDS adapter<br/>Maps blocks to signals, time slots<br/>and inspection results"]
        reader -->|Decoded blocks| adapter
    end

    host -->|Mounts one control| ui
    host -->|Opens recording set| reader
    ui -->|Queries| adapter
    adapter -->|Timeline data| ui
```

## Which specification to use

### Arm SDS extension

| Topic | Description |
| --- | --- |
| 📄 [SDS Data view design](SDS_DATA_VIEW_SPECIFICATION.md) | Defines the editor, timeline controls, diagnostics and export behavior. |
| 📄 [Viewer configuration](SDS_DATA_VIEW_SPECIFICATION.md#viewer-configuration) | Defines which stream and value selections persist in the SDSIO configuration. |
| 📄 [Backend contract](SDS_BACKEND_SPECIFICATION.md) | Defines how the extension opens recordings and supplies data to the timeline. |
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
