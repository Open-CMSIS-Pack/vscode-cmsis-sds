# Arm SDS extension specifications

## Which specification to use

### Arm SDS extension

- [SDS Data view design](SDS_VIEW_SPECIFICATION.md) · [Viewer configuration](SDS_VIEW_SPECIFICATION.md#viewer-configuration)
- [Backend contract](SDS_BACKEND_SPECIFICATION.md) · [Recording sets and metadata](SDS_BACKEND_SPECIFICATION.md#recording-sets-and-metadata) · [Portable reports](SDS_BACKEND_SPECIFICATION.md#portable-reports) · [Evidence and privacy](SDS_BACKEND_SPECIFICATION.md#evidence-and-optional-model-use)
- [Integration status](TODO.md) · [Compatibility gaps](SDS_BACKEND_SPECIFICATION.md#compatibility-with-the-supplied-specifications) · [Backend checks](SDS_BACKEND_SPECIFICATION.md#acceptance) · [Packaged integration checks](TODO.md#packaged-integration-checks)

### SDS Framework

- [File format](https://github.com/ARM-software/SDS-Framework/blob/main/documentation/theory.md#file-format) · [Recording filenames](https://github.com/ARM-software/SDS-Framework/blob/main/documentation/theory.md#filenames) · [Timeslots](https://github.com/ARM-software/SDS-Framework/blob/main/documentation/theory.md#timeslot)
- [Stream metadata](https://github.com/ARM-software/SDS-Framework/blob/main/documentation/yaml.md#sds-metadata-format) · [Blocks, records and values](https://github.com/ARM-software/SDS-Framework/blob/main/documentation/yaml.md#data-blocks-records-and-values) · [Data tags](https://github.com/ARM-software/SDS-Framework/blob/main/documentation/yaml.md#sds-data-tag-files)
- [SDSIO configuration](https://github.com/ARM-software/SDS-Framework/blob/main/documentation/yaml.md#sdsio-configuration-file-sdsioyml) · [Streams](https://github.com/ARM-software/SDS-Framework/blob/main/documentation/yaml.md#streams) · [Playback](https://github.com/ARM-software/SDS-Framework/blob/main/documentation/yaml.md#play)
- [SDSIO server](https://github.com/ARM-software/SDS-Framework/blob/main/documentation/utilities.md#sdsio-server) · [Monitor interface](https://github.com/ARM-software/SDS-Framework/blob/main/documentation/theory.md#sdsio-server-monitor-interface) · [Recording checks](https://github.com/ARM-software/SDS-Framework/blob/main/documentation/utilities.md#sds-check)

### CMSIS Timeline UI

- [System architecture](https://github.com/Open-CMSIS-Pack/cmsis-timeline-ui/blob/199fe7d69d46f934add36e12d9c7302eff67a1cc/SystemSpec.md#system-architecture) · [Viewer API](https://github.com/Open-CMSIS-Pack/cmsis-timeline-ui/blob/199fe7d69d46f934add36e12d9c7302eff67a1cc/GuiSpec.md#host-and-viewer-api) · [SDS controls](https://github.com/Open-CMSIS-Pack/cmsis-timeline-ui/blob/199fe7d69d46f934add36e12d9c7302eff67a1cc/GuiSpec.md#sds-viewer-profile)
- [Backend interface](https://github.com/Open-CMSIS-Pack/cmsis-timeline-ui/blob/199fe7d69d46f934add36e12d9c7302eff67a1cc/InterfaceSpec.md#viewer-creation-and-backend-binding) · [Control messages](https://github.com/Open-CMSIS-Pack/cmsis-timeline-ui/blob/199fe7d69d46f934add36e12d9c7302eff67a1cc/InterfaceSpec.md#desktop-binding-and-control-messages) · [UI events](https://github.com/Open-CMSIS-Pack/cmsis-timeline-ui/blob/199fe7d69d46f934add36e12d9c7302eff67a1cc/InterfaceSpec.md#session-ui-events)
- [SDS adapter example](https://github.com/Open-CMSIS-Pack/cmsis-timeline-ui/blob/199fe7d69d46f934add36e12d9c7302eff67a1cc/BackendExampleSpec.md#sds-recording-adapter) · [Capture and view state](https://github.com/Open-CMSIS-Pack/cmsis-timeline-ui/blob/199fe7d69d46f934add36e12d9c7302eff67a1cc/InterfaceSpec.md#portable-capture-and-view-state) · [Standalone example](../../examples/system-analyzer/README.md)
