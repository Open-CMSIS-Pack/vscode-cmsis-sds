#!npx tsx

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

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import { fileURLToPath } from 'url';
import { execFileSync } from 'child_process';
import { createRequire } from 'node:module';
import { parse as parseSemver } from 'semver';
import { listFiles, PackageManager } from '@vscode/vsce';
import { verifyAnalyzerPackage } from './verify-analyzer-package.js';

const argv = process.argv.slice(2);

function getOptionValue(args: string[], longName: string, shortName: string): string | undefined {
    for (let index = 0; index < args.length; index++) {
        const arg = args[index];

        if (arg === longName || arg === shortName) {
            const nextValue = args[index + 1];
            if (!nextValue || nextValue.startsWith('-')) {
                return undefined;
            }

            return nextValue;
        }

        if (arg.startsWith(`${longName}=`)) {
            const value = arg.slice(`${longName}=`.length).trim();
            return value.length > 0 ? value : undefined;
        }

        if (arg.startsWith(`${shortName}=`)) {
            const value = arg.slice(`${shortName}=`.length).trim();
            return value.length > 0 ? value : undefined;
        }
    }

    return undefined;
}

function removeOption(args: string[], longName: string, shortName: string): string[] {
    const cleanedArgs: string[] = [];

    for (let index = 0; index < args.length; index++) {
        const arg = args[index];

        if (arg === longName || arg === shortName) {
            const nextValue = args[index + 1];

            // Skip flag and its value if the next token is an option value.
            if (nextValue && !nextValue.startsWith('-')) {
                index++;
            }

            continue;
        }

        if (arg.startsWith(`${longName}=`) || arg.startsWith(`${shortName}=`)) {
            continue;
        }

        cleanedArgs.push(arg);
    }

    return cleanedArgs;
}

function isOddMinorVersion(version: string): boolean {
    const parsedVersion = parseSemver(version);

    if (!parsedVersion) {
        throw new Error(`Invalid package version: ${version}`);
    }

    return parsedVersion.minor % 2 === 1;
}

function isBusyFileError(error: unknown): boolean {
    const message = error instanceof Error ? error.message : String(error);
    return /\bEBUSY\b|resource busy or locked/i.test(message);
}

function sleep(ms: number): void {
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

// default target: host OS and architecture
const defaultTarget = `${os.platform()}-${os.arch()}`;
const parsedTarget = getOptionValue(argv, '--target', '-t');
const target = parsedTarget ?? defaultTarget;

if (!parsedTarget) {
    // Ignore malformed/empty --target usage and package for the current host by default.
    if (argv.includes('--target') || argv.includes('-t') || argv.some(arg => arg.startsWith('--target=')) || argv.some(arg => arg.startsWith('-t='))) {
        console.warn(`Missing value for --target/-t. Falling back to default target: ${defaultTarget}`);
    }

    const normalizedArgs = removeOption(argv, '--target', '-t');
    argv.length = 0;
    argv.push(...normalizedArgs, '--target', target);
}

// Resolve the packager from this project's locked dependencies.
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const root = path.resolve(__dirname, '..');
const packageJsonPath = path.join(root, 'package.json');
const packageJson = JSON.parse(fs.readFileSync(packageJsonPath, 'utf8')) as { version?: string };
const version = packageJson.version;

if (!version) {
    throw new Error(`Missing version in ${packageJsonPath}`);
}

if (isOddMinorVersion(version) && !argv.includes('--pre-release')) {
    argv.push('--pre-release');
}

// package the extension for the target platform
// All runtime dependencies are bundled; node_modules is deliberately excluded.
verifyAnalyzerPackage(root, await listFiles({ cwd: root, packageManager: PackageManager.None,
    ignoreFile: getOptionValue(argv, '--ignoreFile', '--ignoreFile') }));
const require = createRequire(import.meta.url);
const vsce = require.resolve('@vscode/vsce/vsce');
console.log(`Packaging for ${target}`);
const maxAttempts = 3;
for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
        execFileSync(process.execPath, [vsce, 'package', ...argv, '--no-dependencies'], { cwd: root, stdio: 'inherit' });
        break;
    } catch (error) {
        if (!isBusyFileError(error) || attempt === maxAttempts) {
            throw error;
        }

        const retryDelayMs = attempt * 1500;
        console.warn(`Packaging hit EBUSY (attempt ${attempt}/${maxAttempts}), retrying in ${retryDelayMs}ms...`);
        sleep(retryDelayMs);
    }
}
