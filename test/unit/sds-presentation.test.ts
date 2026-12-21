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

import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { parse } from 'yaml';
import { ConfirmationRequired, editStream, readPresentation, createTagFile, parseTags } from '../../src/viewer/sdsPresentation';

describe('recording presentation', () => {
    const yaml = '# keep\nsdsio:\n  workdir: recordings\n  streams:\n    - name: A # first\n      enabled: true\n    - name: B\n';
    it('D6 persists visibility, preserves comments and removes default overrides', () => {
        const hidden = editStream(editStream(yaml, 'A', { visible: false }), 'A', { field: 'x', visible: false });
        expect(hidden).toContain('# first');
        expect(hidden).toContain('# keep');
        expect(parse(hidden).sdsio.streams[0]).toEqual({ name: 'A', enabled: true, display: 'hide', 'hide-values': ['x'] });
        expect(editStream(hidden, 'A', { field: 'x', visible: false })).toBe(hidden);
        const shown = editStream(editStream(hidden, 'A', { visible: true }), 'A', { field: 'x', visible: true });
        expect(parse(shown)).toEqual(parse(yaml));
    });
    it('requires confirmation to discard stream properties and rejects duplicates', () => {
        expect(() => editStream(yaml, 'A', { member: false })).toThrow(ConfirmationRequired);
        const removed = editStream(yaml, 'A', { member: false }, true);
        expect(parse(editStream(removed, 'C', { member: true })).sdsio.streams).toEqual([{ name: 'B' }, { name: 'C' }]);
        expect(() => editStream(yaml + '    - name: A\n', 'A', { visible: false })).toThrow(/duplicate/i);
    });
    it('D7 scopes playback tags by the full label and never overwrites an existing file', async () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sds-tags-'));
        try {
            const files = [path.join(dir, 'A.run.01.p.sds')];
            const initial = readPresentation(files);
            expect(initial.global).toBeUndefined();
            await createTagFile(files[0], true);
            await createTagFile(files[0], false);
            expect(readPresentation(files).global?.tags).toEqual([]);
            const file = path.join(dir, 'A.run.01.sds-tag.yml');
            const tags = 'sds-tag:\n  tags:\n    - { value: start, timeslot: 10 }\n    - { value: run, timeslot: 10, end-timeslot: 14 }\n';
            fs.writeFileSync(file, tags);
            expect(readPresentation(files).streams.sds.lane?.tags).toEqual([{ value: 'start', tick: 10 }, { value: 'run', tick: 10, end: 14 }]);
            await expect(createTagFile(files[0], false)).rejects.toMatchObject({ code: 'EEXIST' });
            expect(fs.readFileSync(file, 'utf8')).toBe(tags);
        } finally { fs.rmSync(dir, { recursive: true, force: true }); }
    });
    it('rejects invalid tag intervals and preserves class labels', () => {
        expect(() => parseTags('sds-tag: { tags: [{value: a, timeslot: 1, end-timeslot: 1}] }')).toThrow(/interval/);
        expect(parseTags('sds-tag: { tags: [{class: status, value: [a, b], timeslot: 0}] }')).toEqual([
            { tick: 0, value: 'a, b', labels: ['a', 'b'], className: 'status' },
        ]);
    });
});
