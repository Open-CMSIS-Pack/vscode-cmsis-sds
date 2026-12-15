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

// Modifications generated with AI.

import fs from 'node:fs';
import path from 'node:path';
import { configuredSdsStreamName, sdsMetadataCandidates, type SdsMetadataDirectories } from '../sds/metadataPaths';
import { SDS_FILE_MATCHER, parseSdsRecordingName } from '../sds/fileNames';
import { SDS_METADATA_EXTENSION } from '../sds/types';
import type { SdsSourceOptions } from './sdsSource';

export interface SdsFileBackendOptions extends SdsMetadataDirectories {
    metadataPath?: string;
    streamName?: string;
    streamNames?: ReadonlySet<string>;
    live?: true;
}

type SdsFileSourceOptions = Exclude<SdsSourceOptions, { format: 'recording-set' }>;
export interface SdsRecordingGroup { files: string[]; identity: string; title: string }
const canonical = (value: string) => process.platform === 'win32' ? path.resolve(value).toLowerCase() : path.resolve(value);
const filenameKey = (value: string) => process.platform === 'win32' ? value.toLowerCase() : value;

/** Stable acquisition key for view reuse; does not touch the filesystem. */
export function sdsRecordingGroupKey(filePath: string): string | undefined {
    const recording = parseSdsRecordingName(path.basename(filePath));
    return recording && path.isAbsolute(filePath) ? JSON.stringify(['sds-group', canonical(path.dirname(filePath)), filenameKey(recording.label)]) : undefined;
}

/** Acquisition membership is the recording label, independent of stream prefix and playback suffix. */
export function discoverSdsRecordingGroup(filePath: string): SdsRecordingGroup {
    if (!path.isAbsolute(filePath)) { throw new Error('Expected an absolute SDS filePath.'); }
    const directory = path.dirname(filePath), recording = parseSdsRecordingName(path.basename(filePath));
    if (!recording) { return { files: [filePath], identity: canonical(filePath), title: path.basename(filePath) }; }
    const files = new Map([[canonical(filePath), filePath]]);
    try {
        for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
            const candidate = parseSdsRecordingName(entry.name);
            if (!candidate || filenameKey(candidate.label) !== filenameKey(recording.label) || !entry.isFile()) { continue; }
            const member = path.join(directory, entry.name);
            files.set(canonical(member), member);
        }
    } catch (error) {
        // Let the source adapter report a selected file that has not appeared yet or was removed.
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') { throw error; }
    }
    return { files: [...files.values()].sort((a, b) => canonical(a) < canonical(b) ? -1 : canonical(a) > canonical(b) ? 1 : 0),
        identity: sdsRecordingGroupKey(filePath)!, title: 'Recording ' + filenameKey(recording.label) };
}

export function resolveSdsFileSourceOptions(filePath: string, options?: SdsFileBackendOptions): SdsFileSourceOptions {
    for (const [name, value] of Object.entries({ filePath, metadir: options?.metadir, workdir: options?.workdir, metadataPath: options?.metadataPath })) {
        if (value !== undefined && !path.isAbsolute(value)) { throw new Error(`Expected an absolute SDS ${name}: ${value}`); }
    }
    const metadataPath = options?.metadataPath ?? sdsMetadataCandidates(filePath, SDS_METADATA_EXTENSION, options)
        .find(candidate => fs.lstatSync(candidate, { throwIfNoEntry: false }) !== undefined);
    const source = { filePath, ...(options?.metadir === undefined ? {} : { metadir: options.metadir }), ...(options?.streamName === undefined ? {} : { streamName: options.streamName }) };
    return metadataPath === undefined ? { ...source, format: options?.live ? 'live-data-size' : 'standalone-data-size' } :
        { ...source, format: options?.live ? 'live-metadata' : 'static-metadata', metadataPath };
}

export function resolveSdsRecordingSourceOptions(filePath: string, options?: SdsFileBackendOptions,
    group: SdsRecordingGroup = discoverSdsRecordingGroup(filePath)): SdsSourceOptions {
    const sources = group.files.map(member => {
        if (canonical(member) === canonical(filePath)) { return resolveSdsFileSourceOptions(member, options); }
        const prefix = path.basename(member).match(SDS_FILE_MATCHER)?.[1];
        const { metadataPath: _metadataPath, streamName: _streamName, ...directories } = options || {};
        const streamName = prefix && options?.streamNames?.has(prefix) ? prefix : undefined;
        return resolveSdsFileSourceOptions(member, { ...directories, ...(streamName === undefined ? {} : { streamName }) });
    });
    return sources.length === 1 ? sources[0] : { format: 'recording-set', identity: group.identity, title: group.title, sources };
}

/** An active project may provide metadata locations, but never supplies membership or captures outside files. */
export function sdsProjectSourceOptions(filePath: string, config?: SdsMetadataDirectories & { streamNames: ReadonlySet<string> },
    configPath?: string, live?: true): SdsFileBackendOptions | undefined {
    const scope = config?.workdir || (configPath && path.dirname(configPath));
    const relative = scope && path.relative(scope, filePath);
    const applies = scope !== undefined && relative !== undefined && relative !== '..' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative);
    if (!config || !applies) { return live ? { live } : undefined; }
    const association = { workdir: config.workdir, streamNames: config.streamNames };
    const streamName = configuredSdsStreamName(filePath, association);
    return { workdir: config.workdir, metadir: config.metadir, ...(streamName === undefined ? {} : { streamName }),
        streamNames: new Set(config.workdir ? config.streamNames : []), ...(live && { live }) };
}
