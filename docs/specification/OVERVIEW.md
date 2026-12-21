# Arm SDS extension specifications

## Component responsibilities

The extension opens a recording set and connects the editor to a backend session.
The viewer requests data for the visible time range as the user zooms or pans.

```mermaid
flowchart TB
    A["VS Code SDS Extension"]
    B["SDS Data View<br/>Commands, configuration, lifecycle"]
    C["CMSIS Timeline UI<br/>Rendering, navigation, interaction"]
    D["Timeline Interface"]
    E["SDS Backend<br/>Decoding, indexing, timing"]
    F["SDS Recordings and Metadata"]
    G["Future Trace and Event Backends"]

    A --> B
    B --> C
    C <--> D
    D <--> E
    E --> F
    D <-.-> G

    style C fill:#cce9fa,stroke:#0078a8,color:#000
    style D fill:#d8f3e4,stroke:#238552,color:#000
    style G fill:#eeeeee,stroke:#999999,color:#000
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
