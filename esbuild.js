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

// Local modifications generated with AI.

const esbuild = require('esbuild');
const fs = require('node:fs/promises');
const path = require('node:path');

const production = process.argv.includes('--production');
const watch = process.argv.includes('--watch');

/** @type {import('esbuild').BuildOptions} */
const extensionBuild = {
    entryPoints: ['src/extension.ts'],
    bundle: true,
    outfile: 'out/src/extension.js',
    external: ['vscode'],
    format: 'cjs',
    platform: 'node',
    target: 'es2021',
    sourcemap: !production,
    minify: production,
    // Mangle private properties (prefixed with _) for extra obfuscation
    mangleProps: production ? /^_/ : undefined,
    treeShaking: true,
};

/** @type {import('esbuild').BuildOptions} */
const webviewBase = {
    bundle: true,
    format: 'iife',
    platform: 'browser',
    target: 'es2020',
    sourcemap: !production,
    minify: production,
    define: {
        'process.env.NODE_ENV': production ? '"production"' : '"development"',
    },
};

const reportEntries = [
    { entryPoints: ['src/backend/report-runtime/examples/integrations/viewer-report/browser.js'], outfile: 'out/system-analyzer/assets/report-browser.js' },
    { entryPoints: ['src/backend/report-runtime/examples/integrations/viewer-report/offline-worker.js'], outfile: 'out/system-analyzer/assets/offline-worker.js' },
];

const backendBuild = {
    entryPoints: {
        controller: 'src/backend/viewer-rpc/index.js',
        worker: 'src/backend/viewer-rpc/worker.js',
        'sds-source': 'src/backend/sdsSource.ts',
        'report-writer': 'src/backend/report-runtime/examples/integrations/viewer-report/index.js',
    },
    outdir: 'out/system-analyzer/backend',
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node22',
    sourcemap: !production,
    minify: production,
};

async function copyAnalyzerAssets() {
    const localPackage = path.resolve('.work', 'timeline-ui-local');
    const local = !production && (process.env.CMSIS_TIMELINE_UI_DIR ||
        (await fs.stat(localPackage).catch(() => undefined))?.isDirectory() && localPackage);
    if (local) console.log('Using local Timeline UI package from', local);
    const asset = name => local ? path.resolve(local, 'dist', name) : require.resolve(`cmsis-timeline-ui/assets/${name}`);
    const viewer = asset('viewer.js');
    const wsLicense = path.join(path.dirname(require.resolve('ws/package.json')), 'LICENSE');
    const yamlLicense = path.join(path.dirname(require.resolve('yaml/package.json')), 'LICENSE');
    const assets = [
        [viewer, 'assets/viewer.js'],
        ...['viewer.css', 'codicons/codicon.css', 'codicons/codicon.ttf'].map(name => [
            asset(name), `assets/${name}`,
        ]),
        [path.join(path.dirname(viewer), 'LICENSE'), 'LICENSE'],
        [path.join(path.dirname(viewer), 'THIRD_PARTY_NOTICES.txt'), 'THIRD_PARTY_NOTICES.txt'],
        [wsLicense, 'WS-LICENSE'],
        [yamlLicense, 'YAML-LICENSE'],
    ];
    await Promise.all(assets.map(async ([source, name]) => {
        const destination = path.join('out', 'system-analyzer', name);
        await fs.mkdir(path.dirname(destination), { recursive: true });
        await fs.copyFile(source, destination);
    }));
}

async function buildOnce() {
    await removeLegacyViewerOutputs();
    await Promise.all([
        esbuild.build(extensionBuild), esbuild.build(backendBuild), copyAnalyzerAssets(),
        ...reportEntries.map(cfg => esbuild.build({ ...webviewBase, ...cfg })),
    ]);
    console.log(`✓ Bundled extension + webviews${production ? ' (minified)' : ''}`);
}

async function buildWatch() {
    await removeLegacyViewerOutputs();
    await copyAnalyzerAssets();
    const contexts = [];
    contexts.push(await esbuild.context(extensionBuild));
    contexts.push(await esbuild.context(backendBuild));
    for (const cfg of reportEntries) {
        contexts.push(await esbuild.context({ ...webviewBase, ...cfg }));
    }
    await Promise.all(contexts.map(ctx => ctx.watch()));
    console.log('Watching for changes…');
}

async function removeLegacyViewerOutputs() {
    const outputRoot = path.resolve(__dirname, 'out');
    for (const relative of ['src/viewer/webview', 'src/webview']) {
        const directory = path.resolve(outputRoot, relative);
        const withinOutput = path.relative(outputRoot, directory);
        if (!withinOutput || withinOutput.startsWith('..') || path.isAbsolute(withinOutput)) {
            throw new Error(`Refusing to remove an output directory outside ${outputRoot}`);
        }
        await fs.rm(directory, { recursive: true, force: true });
    }
    await Promise.all(['sdsViewerPanel', 'sdsMediaViewerPanel', 'viewerPanelUtils', 'viewerSettings'].flatMap(name =>
        ['js', 'js.map', 'd.ts', 'd.ts.map'].map(extension =>
            fs.rm(path.join(outputRoot, 'src/viewer', `${name}.${extension}`), { force: true }))));
    await Promise.all(['dataViewerWebview', 'mediaViewerWebview'].flatMap(name =>
        ['js', 'css', 'js.map', 'css.map'].map(extension => fs.rm(path.join(outputRoot, `${name}.${extension}`), { force: true }))));
}

async function main() {
    if (watch) {
        await buildWatch();
    } else {
        await buildOnce();
    }
}

main().catch((e) => {
    console.error(e);
    process.exit(1);
});
