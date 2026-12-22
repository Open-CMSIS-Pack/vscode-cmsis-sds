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
import { readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { gunzipSync } from 'node:zlib';

export const analyzerBaseline = {
    archive: '.work/dependencies/cmsis-timeline-ui-0.3.0.tgz',
    releaseTag: '0.3.0',
    version: '0.2.0', // The upstream npm manifest still declares 0.2.0.
    releaseUrl: 'https://github.com/Open-CMSIS-Pack/cmsis-timeline-ui/releases/download/0.3.0/cmsis-timeline-ui.zip',
    releaseSha256: '6c3d8e1c3fc7171826a097fe3b9d38dd1ec9f0ada6375c861bc35ac098657887',
    upstreamCommit: 'c8fea647652a0874384cdbed125f80138534486d',
    sha256: '85c52832acd36ac478f8af0497fd65666bd7e03f4db6fa51986c5f2445bbdec1',
} as const;

export const analyzerRuntimeFiles = [
    'out/src/extension.js',
    'out/system-analyzer/backend/controller.js',
    'out/system-analyzer/backend/worker.js',
    'out/system-analyzer/backend/sds-source.js',
    'out/system-analyzer/backend/report-writer.js',
    'out/system-analyzer/assets/offline-worker.js',
    'out/system-analyzer/assets/report-browser.js',
    'out/system-analyzer/assets/viewer.js',
    'out/system-analyzer/assets/viewer.css',
    'out/system-analyzer/assets/codicons/codicon.css',
    'out/system-analyzer/assets/codicons/codicon.ttf',
    'out/system-analyzer/LICENSE',
    'out/system-analyzer/THIRD_PARTY_NOTICES.txt',
    'out/system-analyzer/WS-LICENSE',
    'out/system-analyzer/YAML-LICENSE',
];

/** Verify the reviewed dependency and artifacts before invoking the packager. */
export function verifyAnalyzerPackage(root: string, includedFiles: string[]): void {
    const readJson = (name: string) => JSON.parse(readFileSync(path.join(root, name), 'utf8'));
    const provenance = readJson('docs/system-analyzer-provenance.json');
    if (provenance.archive !== analyzerBaseline.archive || provenance.version !== analyzerBaseline.version ||
        provenance.sha256 !== analyzerBaseline.sha256 || provenance.localPatch !== undefined || provenance.patchSha256 !== undefined ||
        provenance.package !== 'cmsis-timeline-ui' ||
        provenance.upstreamCommit !== analyzerBaseline.upstreamCommit ||
        provenance.release?.tag !== analyzerBaseline.releaseTag ||
        provenance.release?.url !== analyzerBaseline.releaseUrl ||
        provenance.release?.sha256 !== analyzerBaseline.releaseSha256) {
        throw new Error('Only the original, unmodified Timeline UI release may be packaged.');
    }
    const manifest = readJson('package.json');
    const lock = readJson('package-lock.json');
    const expected = `file:${provenance.archive}`;
    if (manifest.dependencies?.[provenance.package] !== expected ||
        lock.packages?.['']?.dependencies?.[provenance.package] !== expected ||
        lock.packages?.[`node_modules/${provenance.package}`]?.version !== provenance.version ||
        lock.packages?.[`node_modules/${provenance.package}`]?.resolved !== expected) {
        throw new Error('Timeline package provenance, manifest and lockfile must identify the same artifact.');
    }
    const archive = readFileSync(path.join(root, provenance.archive));
    if (createHash('sha256').update(archive).digest('hex') !== provenance.sha256) {
        throw new Error('Timeline archive SHA-256 does not match the reviewed provenance.');
    }
    if (lock.packages[`node_modules/${provenance.package}`].integrity !==
        `sha512-${createHash('sha512').update(archive).digest('base64')}`) {
        throw new Error('Timeline archive integrity does not match the lockfile.');
    }
    const installed = readJson('node_modules/cmsis-timeline-ui/package.json');
    if (installed.name !== provenance.package || installed.version !== provenance.version) {
        throw new Error('Installed Timeline package does not match the reviewed artifact. Run npm run setup and rebuild.');
    }
    // The archive is hash-pinned above. Compare every regular entry in this known
    // POSIX tar in memory, including modules consumed by the backend and examples.
    const original = gunzipSync(archive);
    for (let offset = 0; offset + 512 <= original.length && original[offset] !== 0;) {
        const name = original.subarray(offset, offset + 100).toString().split('\0')[0];
        const size = Number.parseInt(original.subarray(offset + 124, offset + 136).toString(), 8);
        if (name.startsWith('package/') && (original[offset + 156] === 48 || original[offset + 156] === 0)) {
            const file = name.slice('package/'.length);
            const expected = original.subarray(offset + 512, offset + 512 + size);
            if (!readFileSync(path.join(root, 'node_modules/cmsis-timeline-ui', file)).equals(expected)) {
                throw new Error(`Installed Timeline file differs from the original archive: ${file}. Run npm run setup.`);
            }
        }
        offset += 512 + Math.ceil(size / 512) * 512;
    }
    const files = new Set(includedFiles.map(file => file.replaceAll('\\', '/')));
    for (const file of files) {
        if (/^(?:\.cmsis-dev|\.agents|\.codex|\.work|examples)\//.test(file)) {
            throw new Error(`Local development files must not be packaged: ${file}`);
        }
        if (/^out\/(?:dataViewerWebview|mediaViewerWebview)\./.test(file)) {
            throw new Error(`Deprecated viewer output must not be packaged: ${file}`);
        }
    }
    for (const name of analyzerRuntimeFiles) {
        const stat = statSync(path.join(root, name), { throwIfNoEntry: false });
        if (!stat?.isFile() || stat.size === 0 || !files.has(name)) {
            throw new Error(`Required SDS Data View runtime artifact is missing, empty or excluded: ${name}`);
        }
    }
    // tsc and esbuild historically share this path. Reject a compile-only entry
    // before packaging, since its relative imports are deliberately excluded.
    if (/\brequire\(\s*['"]\.\.?\//.test(readFileSync(path.join(root, 'out/src/extension.js'), 'utf8'))) {
        throw new Error('Extension entry is not bundled. Run npm run build after compile:extension before packaging.');
    }
    for (const name of ['viewer.js', 'viewer.css', 'codicons/codicon.css', 'codicons/codicon.ttf', 'LICENSE', 'THIRD_PARTY_NOTICES.txt']) {
        const destination = path.join(root, 'out/system-analyzer', name === 'LICENSE' || name === 'THIRD_PARTY_NOTICES.txt' ? name : `assets/${name}`);
        const source = path.join(root, 'node_modules/cmsis-timeline-ui/dist', name);
        if (!readFileSync(destination).equals(readFileSync(source))) {
            throw new Error(`Packaged Timeline asset is stale: ${name}. Rebuild before packaging.`);
        }
    }
}
