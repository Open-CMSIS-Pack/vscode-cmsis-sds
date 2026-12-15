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

import path from 'node:path';
import { SDS_FILE_MATCHER } from './fileNames';

export interface SdsMetadataDirectories {
    metadir?: string | undefined;
    workdir?: string | undefined;
}

function relativeWithin(root: string, directory: string): string | undefined {
    const relative = path.relative(root, directory);
    return relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative) ? undefined : relative;
}

export function configuredSdsStreamName(filePath: string, config?: { workdir: string | undefined; streamNames: ReadonlySet<string> }): string | undefined {
    if (!config?.workdir || relativeWithin(config.workdir, path.dirname(filePath)) === undefined) { return undefined; }
    const name = path.basename(filePath).match(SDS_FILE_MATCHER)?.[1];
    return name !== undefined && config.streamNames.has(name) ? name : undefined;
}

export function sdsMetadataCandidates(filePath: string, extension: string, directories?: SdsMetadataDirectories): string[] {
    const match = path.basename(filePath).match(SDS_FILE_MATCHER);
    if (!match) { return []; }

    const filename = `${match[1]}${extension}`;
    const directory = path.dirname(filePath);
    const candidates = new Set<string>();
    if (directories?.metadir) {
        if (directories.workdir) {
            const relative = relativeWithin(directories.workdir, directory);
            if (relative !== undefined) {
                candidates.add(path.join(directories.metadir, relative, filename));
            }
        }
        candidates.add(path.join(directories.metadir, filename));
    }
    candidates.add(path.join(directory, filename));
    return [...candidates];
}
