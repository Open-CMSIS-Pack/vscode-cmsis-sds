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

export const VIEW_MODULE_LIMITS = Object.freeze({ count: 32, moduleBytes: 1024 * 1024, totalBytes: 4 * 1024 * 1024 });

/** Sources are trusted, bundled browser JavaScript supplied explicitly by an extension API caller. */
export function validateViewModules(sources: readonly string[]): string[] {
    if (!Array.isArray(sources) || sources.length > VIEW_MODULE_LIMITS.count) {
        throw new Error(`At most ${VIEW_MODULE_LIMITS.count} custom view modules may be registered.`);
    }
    let total = 0;
    for (const source of sources) {
        if (typeof source !== 'string' || !source.trim()) { throw new Error('Expected nonempty browser JavaScript for a custom view module.'); }
        const size = Buffer.byteLength(source);
        if (size > VIEW_MODULE_LIMITS.moduleBytes) { throw new Error('A custom view module exceeds the 1 MiB limit.'); }
        total += size;
    }
    if (total > VIEW_MODULE_LIMITS.totalBytes) { throw new Error('Custom view modules exceed the 4 MiB total limit.'); }
    return [...sources];
}

/** Matches upstream registerViewModule(id, javascript), retaining no recording/configuration paths. */
export function createViewModuleRegistry() {
    const modules = new Map<string, { source: string }>();
    const listeners = new Set<() => void>();
    let closed = false;
    const notify = () => { for (const listener of listeners) { listener(); } };
    return {
        snapshot: () => [...modules.values()].map(module => module.source),
        registerViewModule(id: string, javascript: string): { dispose(): void } {
            if (closed) { throw new Error('The custom view module registry is closed.'); }
            if (typeof id !== 'string' || !id.trim() || Buffer.byteLength(id) > 256) { throw new Error('Expected a custom module ID within 256 bytes.'); }
            if (modules.has(id)) { throw new Error('Duplicate module ID: ' + id); }
            validateViewModules([javascript]);
            validateViewModules([...modules.values()].map(module => module.source).concat(javascript));
            const registration = { source: javascript };
            modules.set(id, registration);
            notify();
            return { dispose() {
                if (modules.get(id) !== registration) { return; }
                modules.delete(id);
                notify();
            } };
        },
        onDidChange(listener: () => void): { dispose(): void } {
            if (closed) { throw new Error('The custom view module registry is closed.'); }
            listeners.add(listener);
            return { dispose: () => { listeners.delete(listener); } };
        },
        dispose() { closed = true; modules.clear(); listeners.clear(); },
    };
}

/** Same public registerView wrapper as the pinned upstream host/report writer. */
export function renderViewModuleScripts(modules: readonly string[], nonce: string): string {
    return validateViewModules(modules).map(source => {
        const script = '((registerView) => {\n' + source + '\n})(ViewerUI.registerView);';
        return `<script nonce="${nonce}">${script.replace(/<\/script/gi, '<\\/script')}</script>`;
    }).join('');
}
