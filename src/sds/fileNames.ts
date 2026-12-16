/**
 * Copyright 2026 Arm Limited
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *     https://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

// <stream>.<label>[.p].sds; labels can be numeric or named, with multiple segments.
// Capture 1 remains the stream prefix for metadata and sidebar consumers.
export const SDS_FILE_MATCHER = /^([^.]+)\.([^.]+(?:\.[^.]+)*?)(\.p)?\.sds$/i;

export function parseSdsRecordingName(fileName: string): { streamName: string; label: string } | undefined {
    const match = fileName.match(SDS_FILE_MATCHER);
    return match ? { streamName: match[1], label: match[2] } : undefined;
}
