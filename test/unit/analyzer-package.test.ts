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
import { createHash } from 'node:crypto';
import { cpSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { analyzerBaseline, analyzerRuntimeFiles, verifyAnalyzerPackage } from '../../scripts/verify-analyzer-package';

const roots: string[] = [];
afterEach(() => roots.splice(0).forEach(root => rmSync(root, { recursive: true, force: true })));

function fixture() {
    const root = mkdtempSync(path.join(tmpdir(), 'sds-package-'));
    roots.push(root);
    const archive = analyzerBaseline.archive;
    const bytes = readFileSync(path.resolve(__dirname, '../..', archive));
    const installed = path.resolve(__dirname, '../../node_modules/cmsis-timeline-ui');
    const dependencies = { 'cmsis-timeline-ui': `file:${archive}` };
    const files: Record<string, string | Buffer> = {
        [archive]: bytes,
        'docs/system-analyzer-provenance.json': readFileSync(path.resolve(__dirname, '../../docs/system-analyzer-provenance.json')),
        'package.json': JSON.stringify({ dependencies }),
        'package-lock.json': JSON.stringify({ packages: { '': { dependencies }, 'node_modules/cmsis-timeline-ui': {
            version: analyzerBaseline.version, resolved: `file:${archive}`, integrity: `sha512-${createHash('sha512').update(bytes).digest('base64')}`,
        } } }),
        ...Object.fromEntries(analyzerRuntimeFiles.map(name => [name, 'artifact'])),
        ...Object.fromEntries(['viewer.js', 'viewer.css', 'codicons/codicon.css', 'codicons/codicon.ttf', 'LICENSE', 'THIRD_PARTY_NOTICES.txt']
            .map(name => [`out/system-analyzer/${name === 'LICENSE' || name === 'THIRD_PARTY_NOTICES.txt' ? name : `assets/${name}`}`,
                readFileSync(path.join(installed, 'dist', name))])),
    };
    for (const [name, content] of Object.entries(files)) {
        mkdirSync(path.dirname(path.join(root, name)), { recursive: true });
        writeFileSync(path.join(root, name), content);
    }
    cpSync(installed, path.join(root, 'node_modules/cmsis-timeline-ui'), { recursive: true });
    return root;
}

describe('System Analyzer package validation', () => {
    it('accepts the reviewed archive, lockfile and complete package file list', () => {
        expect(() => verifyAnalyzerPackage(fixture(), analyzerRuntimeFiles)).not.toThrow();
    });

    it.each(analyzerRuntimeFiles)('rejects an excluded runtime artifact: %s', name => {
        expect(() => verifyAnalyzerPackage(fixture(), analyzerRuntimeFiles.filter(file => file !== name))).toThrow(name);
    });

    it('rejects a missing worker even when the package file list includes it', () => {
        const root = fixture();
        rmSync(path.join(root, 'out/system-analyzer/backend/worker.js'));
        expect(() => verifyAnalyzerPackage(root, analyzerRuntimeFiles)).toThrow('worker.js');
    });

    it('rejects an empty font instead of packaging an unusable asset', () => {
        const root = fixture();
        writeFileSync(path.join(root, 'out/system-analyzer/assets/codicons/codicon.ttf'), '');
        expect(() => verifyAnalyzerPackage(root, analyzerRuntimeFiles)).toThrow('codicon.ttf');
    });

    it.each(['.cmsis-dev/chat-diagnostics/conversations.json', '.agents/notes.md', '.codex/state.json', '.work/build.js', 'examples/server.js'])(
        'rejects a local development file included by an ignore-file override: %s', file => {
            expect(() => verifyAnalyzerPackage(fixture(), [...analyzerRuntimeFiles, file])).toThrow('must not be packaged');
        });

    it.each(['out/dataViewerWebview.js', 'out/mediaViewerWebview.css'])('rejects deprecated viewer output: %s', file => {
        expect(() => verifyAnalyzerPackage(fixture(), [...analyzerRuntimeFiles, file])).toThrow('Deprecated viewer output');
    });

    it('rejects a changed archive at the same package version', () => {
        const root = fixture();
        writeFileSync(path.join(root, analyzerBaseline.archive), 'unreviewed replacement');
        expect(() => verifyAnalyzerPackage(root, analyzerRuntimeFiles)).toThrow('SHA-256');
    });

    it('rejects an old installed dependency after updating the artifact', () => {
        const root = fixture();
        writeFileSync(path.join(root, 'node_modules/cmsis-timeline-ui/package.json'), JSON.stringify({ name: 'cmsis-timeline-ui', version: '0.0.9' }));
        expect(() => verifyAnalyzerPackage(root, analyzerRuntimeFiles)).toThrow('Installed Timeline package');
    });

    it('rejects viewer output copied from an earlier build', () => {
        const root = fixture();
        writeFileSync(path.join(root, 'out/system-analyzer/assets/viewer.js'), 'stale viewer output');
        expect(() => verifyAnalyzerPackage(root, analyzerRuntimeFiles)).toThrow('asset is stale');
    });

    it('rejects compile-only extension output that imports excluded source modules', () => {
        const root = fixture();
        writeFileSync(path.join(root, 'out/src/extension.js'), 'const provider = require("./providers/sdsExplorerProvider");');
        expect(() => verifyAnalyzerPackage(root, analyzerRuntimeFiles)).toThrow('Extension entry is not bundled');
    });

    it('rejects manifest and lockfile drift', () => {
        const root = fixture();
        writeFileSync(path.join(root, 'package.json'), JSON.stringify({ dependencies: { 'cmsis-timeline-ui': `^${analyzerBaseline.version}` } }));
        expect(() => verifyAnalyzerPackage(root, analyzerRuntimeFiles)).toThrow('same artifact');
    });

    it('rejects a stale lockfile integrity even when its version and path match', () => {
        const root = fixture();
        const lock = JSON.parse(readFileSync(path.join(root, 'package-lock.json'), 'utf8'));
        lock.packages['node_modules/cmsis-timeline-ui'].integrity = 'sha512-stale';
        writeFileSync(path.join(root, 'package-lock.json'), JSON.stringify(lock));
        expect(() => verifyAnalyzerPackage(root, analyzerRuntimeFiles)).toThrow('integrity');
    });

    it('rejects local UI patch provenance', () => {
        const root = fixture();
        const manifestPath = path.join(root, 'docs/system-analyzer-provenance.json');
        const provenance = JSON.parse(readFileSync(manifestPath, 'utf8'));
        provenance.localPatch = 'local-packages/ui.patch';
        provenance.patchSha256 = createHash('sha256').update('reviewed patch').digest('hex');
        writeFileSync(manifestPath, JSON.stringify(provenance));
        expect(() => verifyAnalyzerPackage(root, analyzerRuntimeFiles)).toThrow('Only the original');
    });

    it('rejects a different release tag even when the npm version matches', () => {
        const root = fixture();
        const file = path.join(root, 'docs/system-analyzer-provenance.json');
        const provenance = JSON.parse(readFileSync(file, 'utf8'));
        provenance.release.tag = 'wrong-tag';
        writeFileSync(file, JSON.stringify(provenance));
        expect(() => verifyAnalyzerPackage(root, analyzerRuntimeFiles)).toThrow('Only the original');
    });

    it('rejects a different release location', () => {
        const root = fixture();
        const file = path.join(root, 'docs/system-analyzer-provenance.json');
        const provenance = JSON.parse(readFileSync(file, 'utf8'));
        provenance.release.url = 'https://example.invalid/replacement.zip';
        writeFileSync(file, JSON.stringify(provenance));
        expect(() => verifyAnalyzerPackage(root, analyzerRuntimeFiles)).toThrow('Only the original');
    });

    it('rejects a derived artifact even when its provenance is changed', () => {
        const root = fixture();
        const manifestPath = path.join(root, 'docs/system-analyzer-provenance.json');
        const provenance = JSON.parse(readFileSync(manifestPath, 'utf8'));
        provenance.archive = `local-packages/cmsis-timeline-ui-${analyzerBaseline.version}-derived.tgz`;
        provenance.version = `${analyzerBaseline.version}-derived`;
        provenance.sha256 = 'a'.repeat(64);
        writeFileSync(manifestPath, JSON.stringify(provenance));
        expect(() => verifyAnalyzerPackage(root, analyzerRuntimeFiles)).toThrow('Only the original');
    });

    it('rejects matching patched installed and copied UI assets', () => {
        const root = fixture();
        writeFileSync(path.join(root, 'node_modules/cmsis-timeline-ui/dist/viewer.js'), 'patched viewer');
        writeFileSync(path.join(root, 'out/system-analyzer/assets/viewer.js'), 'patched viewer');
        expect(() => verifyAnalyzerPackage(root, analyzerRuntimeFiles)).toThrow('differs from the original archive: dist/viewer.js');
    });

    it('rejects modified installed shared event code', () => {
        const root = fixture();
        writeFileSync(path.join(root, 'node_modules/cmsis-timeline-ui/ui-events.js'), 'patched shared events');
        expect(() => verifyAnalyzerPackage(root, analyzerRuntimeFiles)).toThrow('differs from the original archive: ui-events.js');
    });
});
