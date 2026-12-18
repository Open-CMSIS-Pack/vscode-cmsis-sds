# Arm SDS extension specifications

## Which specification to use

### Arm SDS extension

| Topic | Description |
| --- | --- |
| 📄 [SDS Data view design](SDS_VIEW_SPECIFICATION.md) | Defines the editor, timeline controls, diagnostics and export behavior. |
| 📄 [Viewer configuration](SDS_VIEW_SPECIFICATION.md#viewer-configuration) | Defines which stream and value selections persist in the SDSIO configuration. |
| 📄 [Backend contract](SDS_BACKEND_SPECIFICATION.md) | Defines how the extension opens recordings and supplies data to the timeline. |
| 📄 [SDS timeline profile](SDS_TIMELINE_PROFILE.md) | Maps decoded SDS data to Timeline UI signals, time slots and inspection results. |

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
