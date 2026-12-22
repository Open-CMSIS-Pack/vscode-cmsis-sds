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

// generated with AI

import fs from 'node:fs';
import path from 'node:path';
import { isMap, isSeq, parse, parseDocument } from 'yaml';
import { parseSdsRecordingName } from '../sds/fileNames';
import { recordingStreamId } from '../backend/sdsSetSource';

export type StreamEdit = { member: boolean } | { visible: boolean; field?: string };
export class ConfirmationRequired extends Error {}

export function editStream(text: string, name: string, change: StreamEdit, confirmed = false): string {
    const doc = parseDocument(text);
    if (doc.errors.length || !isMap(doc.get('sdsio'))) { throw new Error('Invalid SDSIO configuration.'); }
    const key = ['sdsio', 'streams'];
    if (!doc.hasIn(key) && 'member' in change && change.member) { doc.setIn(key, doc.createNode([])); }
    const entries = doc.getIn(key);
    if (!isSeq(entries)) { throw new Error('Expected sdsio.streams to be a list.'); }
    const matches = entries.items.filter(item => isMap(item) && item.get('name') === name);
    if (matches.length > 1) { throw new Error('Duplicate SDSIO stream name.'); }
    const entry = matches[0];
    if ('member' in change) {
        if (change.member === !!entry) { return text; }
        if (change.member) { entries.add(doc.createNode({ name })); } else {
            if (isMap(entry) && entry.items.length > 1 && !confirmed) {
                throw new ConfirmationRequired('Remove ' + name + ' and its additional settings from this recording set?');
            }
            entries.delete(entries.items.indexOf(entry));
        }
    } else if (!isMap(entry)) {
        throw new Error('Stream is outside the configured recording set.');
    } else if (change.field !== undefined) {
        const hidden = entry.get('hide-values');
        if (hidden !== undefined && !isSeq(hidden)) { throw new Error('Expected hide-values to be a list.'); }
        const values = hidden?.toJSON() ?? [];
        if (!values.every((value: unknown) => typeof value === 'string')) { throw new Error('Expected value names.'); }
        if (values.includes(change.field) !== change.visible) { return text; }
        if (!hidden) { entry.set('hide-values', doc.createNode([change.field])); } else if (!change.visible) { hidden.add(doc.createNode(change.field)); } else if (values.length === 1) { entry.delete('hide-values'); } else { hidden.delete(values.indexOf(change.field)); }
    } else {
        if ((entry.get('display') !== 'hide') === change.visible) { return text; }
        if (change.visible) { entry.delete('display'); } else { entry.set('display', 'hide'); }
    }
    const output = doc.toString({ lineWidth: 0 });
    return text.includes('\r\n') ? output.replace(/\n/g, '\r\n') : output;
}

export function parseTags(text: string) {
    const tags: unknown = parse(text, { maxAliasCount: 0 })?.['sds-tag']?.tags;
    if (!Array.isArray(tags)) { throw new Error('Expected an sds-tag.tags list.'); }
    return tags.map(tag => {
        const tick = tag?.timeslot, end = tag?.['end-timeslot'];
        const labels = Array.isArray(tag?.value) ? tag.value : [tag?.value];
        if (!Number.isSafeInteger(tick) || tick < 0 || !labels.length ||
            !labels.every((label: unknown) => typeof label === 'string' && label.trim()) ||
            (tag.class !== undefined && (typeof tag.class !== 'string' || !tag.class.trim()))) {
            throw new Error('Check tag timeslot, class and value.');
        }
        if (end !== undefined && (!Number.isSafeInteger(end) || end <= tick)) { throw new Error('Invalid tag interval. Set end-timeslot after timeslot.'); }
        return { tick: tick as number, value: labels.join(', '), ...(end === undefined ? {} : { end: end as number }),
            ...(tag.class === undefined ? {} : { className: tag.class as string, labels: labels as string[] }) };
    });
}

function tagPath(file: string, global: boolean) {
    const name = parseSdsRecordingName(path.basename(file));
    if (!name) { throw new Error('A recording label is required to create tags.'); }
    return path.join(path.dirname(file), (global ? '' : name.streamName + '.') + name.label + '.sds-tag.yml');
}

export async function createTagFile(file: string, global: boolean) {
    await fs.promises.writeFile(tagPath(file, global), 'sds-tag:\n  tags: []\n', { flag: 'wx' });
}

function readLane(file: string, global: boolean) {
    if (!parseSdsRecordingName(path.basename(file))) { return undefined; }
    const target = tagPath(file, global);
    const stat = fs.lstatSync(target, { throwIfNoEntry: false });
    if (!stat) { return undefined; }
    try {
        if (!stat.isFile() || stat.size > 1024 * 1024) { throw new Error('Expected a regular tag file up to 1 MiB.'); }
        return { tags: parseTags(fs.readFileSync(target, 'utf8')) };
    } catch (error) {
        return { tags: [], warning: path.basename(target) + ': ' + (error instanceof Error ? error.message : String(error)) };
    }
}

export function streamFiles(files: readonly string[]) {
    return new Map(files.map(file => [files.length > 1 ? recordingStreamId(file) : 'sds', file]));
}

export function readPresentation(files: readonly string[], config?: string) {
    const entries: unknown = config && parse(config)?.sdsio?.streams;
    const streams = Object.fromEntries([...streamFiles(files)].map(([id, file]) => {
        const name = parseSdsRecordingName(path.basename(file))?.streamName;
        const entry = name && Array.isArray(entries) && entries.find(s => s?.name === name);
        const hidden: string[] = Array.isArray(entry?.['hide-values']) ?
            entry['hide-values'].filter((value: unknown) => typeof value === 'string') : [];
        return [id, { name, member: !!entry, hidden, visible: entry?.display !== 'hide', lane: readLane(file, false) }] as const;
    }));
    return { streams, global: readLane(files[0], true), configurable: !!config };
}
