// generated with AI
import { describe, expect, it, vi } from 'vitest';
import { createViewModuleRegistry, validateViewModules, VIEW_MODULE_LIMITS } from '../../src/backend/viewModules';
import { buildSystemAnalyzerHtml } from '../../src/viewer/systemAnalyzerHtml';

describe('explicit trusted custom view registration', () => {
    it('rejects duplicates and retires registrations without stale handles removing replacements', () => {
        const registry = createViewModuleRegistry(), changed = vi.fn();
        registry.onDidChange(changed);
        const source = 'throw new Error("Only execute in the viewer browser");';
        const first = registry.registerViewModule('scope', source);
        expect(registry.snapshot()).toEqual([source]);
        expect(() => registry.registerViewModule('scope', source)).toThrow('Duplicate');
        first.dispose();
        registry.registerViewModule('scope', source);
        first.dispose();
        expect(registry.snapshot()).toEqual([source]);
        expect(changed).toHaveBeenCalledTimes(3);
        registry.dispose();
        expect(registry.snapshot()).toEqual([]);
        expect(() => registry.registerViewModule('later', source)).toThrow('closed');
    });

    it('bounds UTF-8 source sizes, module count, and aggregate sources before acceptance', () => {
        const registry = createViewModuleRegistry();
        expect(() => registry.registerViewModule('', 'source')).toThrow('ID');
        expect(() => registry.registerViewModule('blank', '  ')).toThrow('nonempty');
        expect(() => registry.registerViewModule('large', 'é'.repeat(VIEW_MODULE_LIMITS.moduleBytes / 2 + 1))).toThrow('1 MiB');
        const full = 'x'.repeat(VIEW_MODULE_LIMITS.moduleBytes);
        for (let i = 0; i < 4; i++) { registry.registerViewModule('large-' + i, full); }
        expect(() => registry.registerViewModule('overflow', 'x')).toThrow('4 MiB');
        expect(registry.snapshot()).toHaveLength(4);
        expect(() => validateViewModules(Array.from({ length: 33 }, () => 'x'))).toThrow('32');
    });

    it('embeds modules under the host nonce before mounting and escapes script boundaries', () => {
        const source = 'registerView({id:"custom",label:"</script><script>invalid"});';
        const html = buildSystemAnalyzerHtml({ url: 'ws://127.0.0.1:1234/viewer', sourceId: 'sds', token: 'secret' },
            'vscode-resource:/assets', 'vscode-resource:', undefined, undefined, [source]);
        const nonce = html.match(/script-src 'nonce-([^']+)'/)![1];
        expect(html).toContain(`<script nonce="${nonce}">((registerView)`);
        expect(html).toContain('label:"<\\/script><script>invalid"');
        expect(html.indexOf('ViewerUI.registerView')).toBeLessThan(html.indexOf('ViewerUI.mount'));
        expect(html).not.toContain('label:"</script>');
    });
});
