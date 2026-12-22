# SDS Data view test specification

Verify the [Data view](SDS_DATA_VIEW_SPECIFICATION.md), [backend](SDS_BACKEND_SPECIFICATION.md)
and [timeline profile](SDS_TIMELINE_PROFILE.md) together. Run editor checks against an installed
VSIX. Repeat applicable data and rendering checks in the exported HTML.

## Reference datasets

Use fresh copies for each test. Keep the original recordings and metadata for comparison.
All times below are in seconds. Interval ends are exclusive.

| ID | Dataset | Reference values |
| --- | --- | --- |
| D1 | [Numeric](../../test/e2e/system-analyzer-blocks.spec.ts) | Create `probe.1.sds` with two blocks at ticks 10 and 14. Each contains one little-endian `uint16_t` value, 3 and 9 respectively. Set tick and sample rates to 1,000 Hz in `probe.sds.yml`. |
| D2 | [Mixed recording set](../../test/e2e/system-analyzer-multistream.spec.ts) | Use the five `capture.42` files and the three unrelated files. Configure `accel`, `gyro`, `camera` and `unknown` in `sdsio.streams`. The playback and plain accelerometer readings are 11/12 and 31/32. The gyroscope reads 21/22. The RAW8 pixel is 77. The untyped payload is five bytes. |
| D3 | [Speech recording](../../test/speechFixture.ts) | The word alpha spans [2.125, 2.375). The word beta spans [2.500, 2.875). |
| D4 | [Raw video](../../test/e2e/system-analyzer-baseline.spec.ts) | Four 2 Ã— 1 RGB888 frames at 2 fps. Every pixel is RGB (250, 10, 20). |
| D5 | [Live and incomplete data](../../test/e2e/system-analyzer-blocks.spec.ts) | Start with D1. Append a block at tick 18 declaring two payload bytes. Write the low byte of value 12 first. Withhold the high byte until requested. |
| D6 | [Configuration](../../test/unit/sds-presentation.test.ts) | Hide A and its x value. Retain the comment, enabled setting and entry B. Restore defaults and compare with the original mapping. Cancel removal of A and check that nothing changed. Confirm removal, add C and expect B and C in order. |
| D7 | [Tag files](../../test/e2e/system-analyzer-blocks.spec.ts) | With D1, use an empty global list, a point at tick 10 and an interval [10, 14). Expect two lanes and no Info lane. In separate copies, reference an undefined class, put a tag at tick 30 or end the interval at tick 10. Expect a class warning, a range warning or an invalid interval diagnostic respectively. |
| D8 | [Tied starts and gaps](../../test/unit/sds-snapshot-parity.test.ts) | At tick 250 the numeric block is empty. The latest header is 2 at tick 200 and the latest reading is 19 at tick 100. At tick 300 the later block wins. Pair D1 with a 500 Hz stream at ticks 5 and 7. Expect aligned times but a clock warning. Replace it with a 1,000 Hz stream at ticks 11 and 15. Expect an asynchronous stream warning. |
| D9 | [Malformed data](../../test/e2e/system-analyzer.spec.ts) | Open the incomplete D5 copy as static data and expect truncation. In live mode, keep the tail pending until completion or finalization. In separate D1 copies, supply invalid YAML (`sds: [`) or change the field to `uint32_t` without changing the payload. Expect a metadata or payload error respectively. |
| D10 | [Repeated content](../../test/unit/sds-export-capture.test.ts) | Sequence 23 appears once. Scale 20 and 40 by 0.5 and subtract 1 to obtain 9 and 19. Class values are 2 (car) and 7 (?). In the [array variant](../../test/unit/sds-array-source.test.ts), map only index 2 to car. Expect the two elements in order, 2 (car) and 7 (?). |
| D11 | [Synchronized playback](../../test/e2e/system-analyzer-blocks.spec.ts) | Duplicate D4 at starts 0 and 1. Add two 1 kHz mono PCM streams with 2,000 samples at starts 0 and 0.5. At 1.25 the images show frames 3 and 1. Only the active audio stream is audible. |
| D12 | [Large recording](../../scripts/benchmark-system-analyzer.ts) | 128 blocks of 32,768 bytes each. Each block has an eight-byte header and 16,380 signed 16-bit samples. Expect 2,096,640 observations and 20 completed queries. Separately, cancel a pending query and verify that the next query succeeds on the same session. |

## Acceptance tests

| ID | Action | Expected result |
| --- | --- | --- |
| A1 | Open D2 from the sidebar, file menu and Quick Open. Select different members. | One editor shows the same five streams. Exclude other labels and directories. Each stream has the values listed in D2. |
| A1a | Remove `unknown` from the D2 configuration. Open the gyroscope, then open the unlisted stream. | The set excludes `unknown`. Opening `unknown` loads only that file. |
| A1b | Open D2 without an applicable `sdsio.streams.name` entry. | Only the requested file opens. |
| A2 | Set the D1 marker at 0.013, then step forward and back. | Inspection returns value 3 at tick 10. Next selects 9 at tick 14. Previous returns to tick 10. Each payload is two bytes. |
| A3 | Open D2 without optional metadata for the untyped stream. Then explicitly configure a missing metadata file for one stream and reopen. | The untyped stream shows `data_size = 5`. The missing explicit file produces a diagnostic. Other streams remain usable. |
| A4 | Open D5 in live mode. Pause after the first payload byte, then append the second. Repeat and end recording with the byte missing. | The first two blocks remain readable. Value 12 appears once at 0.018 only after completion. Finalizing the incomplete copy reports truncation. |
| A5 | Play D3 and inspect D4 at 0.75 and 2.00. | Audio continues through the unlabelled pause. The second frame covers 0.75. No frame covers 2.00. |
| A6 | Hide a configured stream and one value in D2. Close and reopen the editor. Restore both selections. | Only the matching `display` and `hide-values` settings change. Selections survive reopening. Restoring defaults removes the overrides. |
| A7 | Open D1 without tags. Choose **Add stream tag file** from the stream heading menu. Add a point at tick 10 and an interval from 10 to 14. Reopen. | The stream tag lane appears in the matching panel on creation. It shows the point and interval at the matching times. Existing files are preserved. |
| A8 | Export the D2 gyroscope table to CSV and TSV. Hide that stream, zoom in and export HTML. Open only the HTML offline. | Both tables contain readings 21 and 22 in order. All five streams remain available offline. Revealing the gyroscope restores both values without network requests. |
| A8a | Export D1 to CSV from the SDS View. Repeat A8 from the SDS Data View. Use paths with spaces. | Each conversion runs the bundled `sds-convert` as a VS Code process task. A new integrated terminal opens automatically and shows the command and output, as for `sds-check`. |
| A8b | Cancel a running conversion. Repeat with a missing executable and a converter that exits with a nonzero code. | VS Code reports each failure. No internal converter runs. No partial file remains and an existing destination stays unchanged. |
| A9 | Open two independent recordings. Change the configuration for one editor during a read. | The affected editor closes and prompts for reopening. The other session remains usable. Late results do not appear in the new session. |

After each test, compare recording and metadata bytes with the originals. Exclude deliberate fixture
edits. Run the [packaged integration checks](#packaged-integration-checks) for release builds.

## Packaged integration checks

Run these checks on installed or exported artifacts in addition to the [acceptance tests](#acceptance-tests) and [shared integration checks](https://github.com/Open-CMSIS-Pack/cmsis-timeline-ui/blob/199fe7d69d46f934add36e12d9c7302eff67a1cc/SystemSpec.md#integration-checks).

| Area | Pass criteria |
| --- | --- |
| Installed extension | Inspect the VSIX against the [runtime packaging requirements](SDS_BACKEND_SPECIFICATION.md#runtime-packaging). Install it without the upstream checkout, disconnect the network and open a recording. Check commands in the SDS Data view and file menus, settings, SDSIO workflows and export. Verify that viewing leaves input files unchanged. |
| Remote extension host | Open a recording through a real remote host. Verify authenticated forwarding, content security policy enforcement and reconnect. |
| Release toolbox | Install each supported platform package on its target OS. Check the release binaries and run the [toolbox smoke tests](../../CONTRIBUTING.md#bundled-sds-tools). |
| Protocol and rendering | Run the shared byte, pixel, reduction, time-slot, navigation and layer fixtures with the documented SDS time mapping. Verify empty and error results, delayed traces, cancellation and rejection of stale replies. |
| Independent hosts | Mount two instances in the standalone example in the `cmsis-timeline-ui` repository (`examples/integrations/standalone`). Resize and navigate independently. Reassign or close one during a request on the other. Verify authorization, uninterrupted requests and cleanup after the last owner closes. |
| Portable HTML | Copy only the HTML file to an unrelated directory or machine. Open it directly with networking disabled and verify zero external requests. Repeat with an interactive figure in a narrative report. |
| Offline parity | Compare connected and offline extents, exact cursor and inspection values, navigation, gaps, audio and video for the same observations. Restore hidden views and layers, then check custom rendering and derived calculations. |
| Evidence and privacy | Generate reports through the UI and `createReport`. Follow measurement links to the correct observations and source links to the supplied excerpts. Where model integration exists, test opt-in, refusal and unavailable models against the [privacy requirements](SDS_BACKEND_SPECIFICATION.md#evidence-and-optional-model-use). |
| Failure handling | Exercise malformed captures, hostile labels and script delimiters, missing assets, rejected scripts, unavailable codecs, oversized input, cancellation and unwritable destinations. Verify explicit failure or safe rendering, no leaked credentials, no orphaned workers and no partial output. |

## Visual regression tests

Use Chromium at 1024 Ã— 768 CSS pixels, device scale factor 1 and 100% zoom.
Keep the browser version, fonts and platform fixed. Capture light and dark themes separately.
Pause playback and wait for fonts, data and rendering to settle.

| ID | Capture | Check |
| --- | --- | --- |
| V1 | D2 after Fit, then after narrowing the editor to 768 pixels | The control fills the editor. Headings remain legible. The ruler, cursor and stream lanes stay aligned. No duplicate toolbar appears. |
| V2 | D1 with A7 tags and the marker at tick 10 | The point, interval start and selected block align. The interval ends at tick 14. |
| V3 | D3 at 2.25 and 2.45, connected and offline | Alpha appears at the first time. Neither word covers the second. Word boundaries match D3 in both views. |
| V4 | D4 paused at 0.75 | The preview preserves the 2:1 aspect ratio and red color. The selected frame matches the marker. |

For V1, also capture the open stream heading menu and a stream error after applying the D9 payload mismatch to the D2 gyroscope. Check that
**Recording set** and **Add stream tag file** are visible and that the diagnostic identifies
the affected stream. For V2, capture both D7 tag lanes. For V4, include the sidebar thumbnail.

Review the first capture against the expected result before approving it as a baseline.
Compare subsequent captures with the same environment and state. Save the reference, actual image
and difference image. Any unexplained difference fails review. Approve intentional changes explicitly.

## Performance criteria

Run `npx tsx scripts/benchmark-system-analyzer.ts` on the baseline and candidate builds on the same
idle machine. Use the same Node.js version. Each run opens a 4 MiB live recording with 128 blocks
and measures 20 requests for a 0.1-second interval at 1,024 pixels.

| Check | Criterion |
| --- | --- |
| Completion | All 20 requests complete without errors or missing data. |
| Shutdown | The [unresponsive worker test](../../test/e2e/system-analyzer.spec.ts) closes the connection and reports the timeout in under five seconds. |
| Latency and memory | Compare five runs per build. Report the median of each run metric for open time, median and maximum request latency, peak RSS and heap growth. Record the maximum response size. |

Flag any median metric more than 20% above the baseline for review. This threshold triggers investigation only.
Repeat the comparison before attributing a regression to the change.

## Test results

Run `npm run test:unit` and `npm run test:e2e` using the [development setup](../../CONTRIBUTING.md).
Record the build, Timeline UI revision, OS, hardware, VS Code and browser versions.
For each test, record its ID, dataset, actual result and status. Attach failure evidence and benchmark output.

Record the commands and any upstream test results. For blocked cases, give the reason and issue number.
Report skipped tests separately. Only executed tests that meet their expected results pass.
