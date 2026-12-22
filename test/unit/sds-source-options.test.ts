// generated with AI
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { discoverSdsRecordingGroup, resolveSdsRecordingSourceOptions, sdsProjectSourceOptions } from '../../src/backend/sdsSourceOptions';
import { parseSdsRecordingName } from '../../src/sds/fileNames';

describe('normal-open acquisition discovery and metadata context', () => {
    let root: string;
    beforeEach(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), 'sds-members-')); });
    afterEach(() => { vi.restoreAllMocks(); fs.rmSync(root, { recursive: true, force: true }); });
    function file(relative: string, text = ''): string {
        const target = path.join(root, relative);
        fs.mkdirSync(path.dirname(target), { recursive: true });
        fs.writeFileSync(target, text);
        return target;
    }

    it('A1a: opens only configured members and isolates an unlisted stream with the same label', () => {
        const accel = file('accel.001.sds'), gyro = file('gyro.001.p.sds'), temp = file('temp.001.sds');
        const options = { streamNames: new Set(['accel', 'gyro']) };
        expect(resolveSdsRecordingSourceOptions(accel, options)).toMatchObject({
            format: 'recording-set', sources: [{ filePath: accel }, { filePath: gyro }],
        });
        expect(resolveSdsRecordingSourceOptions(temp, options)).toEqual({ filePath: temp, format: 'standalone-data-size' });
    });

    it('A1b: skips directory discovery without applicable stream names', () => {
        const selected = file('accel.001.sds');
        file('gyro.001.sds');
        const read = vi.spyOn(fs, 'readdirSync');
        for (const options of [undefined, { streamNames: new Set<string>() }]) {
            expect(resolveSdsRecordingSourceOptions(selected, options)).toEqual({ filePath: selected, format: 'standalone-data-size' });
        }
        expect(read).not.toHaveBeenCalled();
    });

    it('applies stream names relative to the project when workdir is omitted', () => {
        const selected = file('data/accel.001.sds'), gyro = file('data/gyro.001.sds');
        file('data/gyro.1.sds');
        const config = { streamNames: new Set(['accel', 'gyro']) };
        const options = sdsProjectSourceOptions(selected, config, path.join(root, 'active.sdsio.yml'));
        expect(resolveSdsRecordingSourceOptions(selected, options)).toMatchObject({
            format: 'recording-set', sources: [{ filePath: selected, streamName: 'accel' }, { filePath: gyro, streamName: 'gyro' }],
        });
    });

    it('matches optional label and index across prefixes and playback variants, confined to one directory', () => {
        const selected = file('run/accel.label.4.sds');
        const members = [selected, file('run/accel.label.4.p.sds'), file('run/camera.label.4.p.sds')];
        file('run/audio.4.sds'); file('run/audio.label.5.sds'); file('other/audio.label.4.sds');
        file('run/nested/audio.label.4.sds'); file('run/notes.sds');
        const names = new Set(['accel', 'camera', 'audio']);
        expect(discoverSdsRecordingGroup(selected, names).files.sort()).toEqual(members.sort());
        expect(discoverSdsRecordingGroup(members[2], names)).toEqual(discoverSdsRecordingGroup(selected, names));
        expect(discoverSdsRecordingGroup(path.join(root, 'run/notes.sds')).files).toEqual([path.join(root, 'run/notes.sds')]);
    });

    it('resolves every member metadata independently and includes configured metadata-free siblings', () => {
        const selected = file('data/run/accel.0.sds'), camera = file('data/run/camera.0.p.sds'), unknown = file('data/run/unknown.0.sds');
        const accelMeta = file('metadata/run/accel.sds.yml'), cameraMeta = file('metadata/camera.sds.yml');
        const config = { workdir: path.join(root, 'data'), metadir: path.join(root, 'metadata'), streamNames: new Set(['accel', 'camera', 'unknown']) };
        const options = sdsProjectSourceOptions(selected, config, path.join(root, 'active.sdsio.yml'));
        const source = resolveSdsRecordingSourceOptions(selected, options);
        expect(source).toMatchObject({ format: 'recording-set', sources: [
            { filePath: selected, streamName: 'accel', metadataPath: accelMeta, format: 'static-metadata' },
            { filePath: camera, metadataPath: cameraMeta, format: 'static-metadata' },
            { filePath: unknown, format: 'standalone-data-size' },
        ] });
        expect(resolveSdsRecordingSourceOptions(camera, sdsProjectSourceOptions(camera, config, path.join(root, 'active.sdsio.yml')))).toEqual(source);
        const outside = file('unrelated/accel.0.sds');
        expect(sdsProjectSourceOptions(outside, config, path.join(root, 'active.sdsio.yml'))).toBeUndefined();
        expect(resolveSdsRecordingSourceOptions(outside)).toEqual({ filePath: outside, format: 'standalone-data-size' });
    });

    it('keeps explicit metadata overrides on the selected file and applies live mode to every member', () => {
        const selected = file('data/a.2.sds'), other = file('data/b.2.p.sds'), override = file('special.sds.yml');
        expect(resolveSdsRecordingSourceOptions(selected, { metadataPath: override, live: true, streamNames: new Set(['a', 'b']) })).toMatchObject({
            format: 'recording-set', sources: [
                { filePath: selected, metadataPath: override, format: 'live-metadata' },
                { filePath: other, format: 'live-data-size' },
            ],
        });
    });

    it('discovers every member across more than 64 channels without truncation', () => {
        const selected = file('stream0.0.sds');
        for (let i = 1; i <= 96; i++) file(`stream${i}.0.sds`);
        const streamNames = new Set(Array.from({ length: 97 }, (_, i) => `stream${i}`));
        expect(discoverSdsRecordingGroup(selected, streamNames).files).toHaveLength(97);
        expect(resolveSdsRecordingSourceOptions(selected, { streamNames })).toMatchObject({ format: 'recording-set', sources: expect.any(Array) });
    });

    it('uses platform label case rules and excludes symlink or directory siblings', () => {
        const selected = file('a.Mixed.1.sds');
        vi.spyOn(fs, 'readdirSync').mockReturnValueOnce([
            { name: 'a.Mixed.1.sds', isFile: () => true },
            { name: 'b.mixed.1.sds', isFile: () => true },
            { name: 'outside.Mixed.1.sds', isFile: () => false, isSymbolicLink: () => true },
            { name: 'directory.Mixed.1.sds', isFile: () => false, isSymbolicLink: () => false },
        ] as never);
        expect(discoverSdsRecordingGroup(selected, new Set(['a', 'b', 'outside', 'directory'])).files).toEqual(process.platform === 'win32' ? [selected, path.join(root, 'b.mixed.1.sds')] : [selected]);
    });

    it('supports named and dotted playback labels while leaving standalone files and backups ungrouped', () => {
        const selected = file('accel.walk.fast.sds'), sibling = file('gyro.walk.fast.p.sds');
        file('audio.walk.sds'); file('camera.walk.fast.sds.bak');
        const streamNames = new Set(['accel', 'gyro', 'audio', 'camera']);
        expect(discoverSdsRecordingGroup(selected, streamNames).files).toEqual([selected, sibling]);
        expect(parseSdsRecordingName('gyro.walk.fast.p.sds')).toEqual({ streamName: 'gyro', label: 'walk.fast' });
        expect(parseSdsRecordingName('gyro.0.p.sds')).toEqual({ streamName: 'gyro', label: '0' });
        expect(parseSdsRecordingName('standalone.sds')).toBeUndefined();
        expect(parseSdsRecordingName('gyro.walk.sds.bak')).toBeUndefined();
        const metadata = file('gyro.sds.yml');
        expect(resolveSdsRecordingSourceOptions(sibling, { streamNames })).toMatchObject({ format: 'recording-set', sources: [
            { filePath: selected, format: 'standalone-data-size' }, { filePath: sibling, metadataPath: metadata, format: 'static-metadata' },
        ] });
    });
});
