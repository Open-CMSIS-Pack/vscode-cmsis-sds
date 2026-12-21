# SDS recording examples

Open these recordings in the Arm SDS extension for VS Code to inspect sensor values, audio, images and model outputs without connecting a board.

## Try a recording

1. Open this folder in VS Code and select **Arm SDS** in the Activity Bar.
2. Choose **Open Configuration in Workspace** and select [sds-sample-data.sdsio.yml](sample-data/sds-sample-data.sdsio.yml).
3. Open [accelerometer.0.sds](sample-data/accelerometer.0.sds) to inspect three axes of motion. Try [mic_stereo.0.sds](sample-data/mic_stereo.0.sds) for audio or [camera_rgb565.0.sds](sample-data/camera_rgb565.0.sds) for images.

Switch to the matching configuration before opening another collection. Each `*.sdsio.yml` file resolves `sdsio.workdir` (recordings) and `sdsio.metadir` (metadata) relative to its own directory. Keep these paths together when copying an example.

## Collections

| Folder | What to explore |
| --- | --- |
| [sample-data](sample-data/README.md) | Individual stream formats, empty blocks, multiple recording labels and playback results. Compare decoded values with [JSONL references](sample-data/README.md#converted-recordings) and review WAV and MP4 previews. |
| [Executorch-Alif-Audio](Executorch-Alif-Audio/speech-app/) | Inspect 16 kHz mono speech and classification results. Some recordings deliberately remain unchanged for [timing error checks](#audio-timing-checks). |
| [SDS-Examples](SDS-Examples/) | Compare algorithm inputs and outputs on Alif and ST boards. The `datatest` folders contain separate `Test_In` and `Test_Out` streams. |
| [CDA-ToF](CDA-ToF/) | Inspect VL53L7CX distance and status measurements from 64 zones. Compare [configured and adjacent metadata](#time-of-flight-recordings). |
| [ModelNova](ModelNova/) | Rock, paper, scissors classification. Compare camera input, model input and model output. The label `rock.1` pairs `ML_In.rock.1.sds` with `ML_Out.rock.1.sds`. |

## Configuration index

| Example | SDSIO configuration | Recordings |
| --- | --- | --- |
| General samples | [sds-sample-data.sdsio.yml](sample-data/sds-sample-data.sdsio.yml) | [Sample streams](sample-data/) |
| Speech input and model output | [speech.sdsio.yml](Executorch-Alif-Audio/speech-app/test/speech.sdsio.yml) | [38 audio inputs and 3 playback results](Executorch-Alif-Audio/speech-app/test/recordings/) |
| Speech input only | [SpeechApp.sdsio.yml](Executorch-Alif-Audio/speech-app/SpeechApp.sdsio.yml) | [Same recordings](Executorch-Alif-Audio/speech-app/test/recordings/) |
| Alif AppKit E7 USB | [algorithm.sdsio.yml](SDS-Examples/Alif/AppKit-E7_USB/algorithm.sdsio.yml) | [2 stream files](SDS-Examples/Alif/AppKit-E7_USB/algorithm/SDS%20Recordings/) |
| Alif DevKit E8 Ethernet | [algorithm.sdsio.yml](SDS-Examples/Alif/DevKit-E8_ETH/algorithm.sdsio.yml) | [2 stream files](SDS-Examples/Alif/DevKit-E8_ETH/algorithm/SDS%20Recordings/) |
| ST keyword spotting | [algorithm.sdsio.yml](SDS-Examples/ST/B-U585I-IOT02A/KeywordSpotting/algorithm.sdsio.yml) | [2 stream files](SDS-Examples/ST/B-U585I-IOT02A/KeywordSpotting/algorithm/SDS%20Recordings/) |
| ST keyword spotting RTT | [algorithm.sdsio.yml](SDS-Examples/ST/B-U585I-IOT02A/KeywordSpotting_RTT/algorithm.sdsio.yml) | [2 stream files](SDS-Examples/ST/B-U585I-IOT02A/KeywordSpotting_RTT/algorithm/SDS%20Recordings/) |
| ST data test RTT | [datatest.sdsio.yml](SDS-Examples/ST/B-U585I-IOT02A/KeywordSpotting_RTT/datatest.sdsio.yml) | [2 stream files](SDS-Examples/ST/B-U585I-IOT02A/KeywordSpotting_RTT/datatest/SDS%20Recordings/) |
| ST motion recognition | [algorithm.sdsio.yml](SDS-Examples/ST/B-U585I-IOT02A/MotionRecognition/algorithm.sdsio.yml) | [24 stream files](SDS-Examples/ST/B-U585I-IOT02A/MotionRecognition/algorithm/SDS%20Recordings/) |
| VL53L7CX time of flight | [CDA-ToF.sdsio.yml](CDA-ToF/CDA-ToF.sdsio.yml) | [112 frames](CDA-ToF/Recordings/ToF.0.sds) and [290 frames](CDA-ToF/Recordings/ToF.1.sds) |
| ModelNova RockPaperScissors | [SDS.sdsio.yml](ModelNova/RockPaperScissors/AppKit-E8_USB/SDS.sdsio.yml) | [9 stream files](ModelNova/RockPaperScissors/AppKit-E8_USB/SDS_Recordings/) |

For a `datatest` folder without a dedicated configuration, open a recording directly. Its `*.sds.yml` metadata is in the same folder.

## Time-of-flight recordings

Select [CDA-ToF.sdsio.yml](CDA-ToF/CDA-ToF.sdsio.yml) and open either recording in `CDA-ToF/Recordings`. Each 192-byte payload contains two 8 ? 8 arrays in row-major order. The first 128 bytes hold signed 16-bit distances in millimetres. The remaining 64 bytes hold unsigned 8-bit status codes for the same zones.

| Recording | Blocks | First and last tick | First frame, zone [0, 0] |
| --- | ---: | --- | --- |
| `ToF.0.sds` | 112 | 84251 to 95444 | 2412 mm, status 0 |
| `ToF.1.sds` | 290 | 1990965 to 2020107 | 214 mm, status 0 |

With the configuration active, [Metadata/ToF.sds.yml](CDA-ToF/Metadata/ToF.sds.yml) supplies `distance_mm` and `target_status`. Close the view, clear the configuration and reopen the same file. The adjacent [Recordings/ToF.sds.yml](CDA-ToF/Recordings/ToF.sds.yml) supplies `pixel_distance_mm` and `pixel_status`. The field names change but the values and zone order stay the same.

## Audio timing checks

Select [speech.sdsio.yml](Executorch-Alif-Audio/speech-app/test/speech.sdsio.yml) to use the [AudioIn and ModelOut metadata](Executorch-Alif-Audio/speech-app/test/). The separate [sdsio.yml](Executorch-Alif-Audio/speech-app/sdsio.yml) is the simulator configuration.

| Recording | Expected result |
| --- | --- |
| [AudioIn.1.sds](Executorch-Alif-Audio/speech-app/test/recordings/AudioIn.1.sds) through `AudioIn.3.sds` | Each session has a matching `ModelOut.<label>.p.sds` with 21 classification results. All six files pass block timing checks. |
| [AudioIn.0.sds](Executorch-Alif-Audio/speech-app/test/recordings/AudioIn.0.sds) and `AudioIn.4.sds` through `AudioIn.23.sds` | All 21 files should report overlapping audio at the first block (byte offset 0). Preserve the original timestamps when testing diagnostics. |
| `AudioIn.24.sds` through `AudioIn.37.sds` | All 14 files pass block timing checks. |

Each 320-byte block contains 160 mono PCM16 samples, or 10 ms of audio at 16 kHz. In `AudioIn.0.sds`, the first two blocks both start at tick 54520. The second block starts before the first one ends.

The [empty global tag file](Executorch-Alif-Audio/speech-app/test/recordings/2.sds-tag.yml) for label `2` is valid and should produce no warning.

## Sources

These are snapshots. The samples and recordings are included for inspection. Firmware, models and target build files remain in the source projects.

- [SDS sample data](https://github.com/Open-CMSIS-Pack/sds-sample-data/tree/1318a0a4b9fa93a11445a3ad1e4ad4c871ebc017) supplies the stream catalogue and reference files. This collection omits CSV exports and keeps a one-second excerpt of `CameraIn.0.sds`.
- [Executorch-Alif-Audio](https://github.com/ReinhardKeil/Executorch-Alif-Audio/tree/4bae4dad6a718b25601a6d65f0f264c23e28ad90) supplies the speech examples. The snapshot includes the local configuration changes and empty tag file.
- [Arm CDA-ToF](https://github.com/Arm-Examples/CDA-ToF/tree/a1d96d99d6229991d11c564dc9caf587537aaf8e) supplies both VL53L7CX recordings, the two metadata variants and the configuration.
- [Arm SDS-Examples](https://github.com/Arm-Examples/SDS-Examples/tree/55ae9e6f74e340dc49bfbd49a035e5a4b20d12c0) and [Arm ModelNova](https://github.com/Arm-Examples/ModelNova/tree/5410cd802b965d53171cb9f779d3d5bf993df788) supply only `*.sds`, `*.sds.yml` and `*.sdsio.yml` files in their original directories.
