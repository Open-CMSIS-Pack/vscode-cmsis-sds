// generated with AI
import path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
const backends = vi.hoisted(() => [] as { disposed: boolean; aborted: boolean; source: unknown }[]);
vi.mock('../../src/backend/systemAnalyzer', () => ({
    createFileSdsBackend: (_extensionPath: string, _recording: string, source: unknown) => {
        const backend = { disposed: false, aborted: false, source,
            openView: async () => ({ token: 'token' }),
            call: (_method: string, _params: unknown, _token: string, options: { signal: AbortSignal }) => new Promise((_, reject) => {
                options.signal.addEventListener('abort', () => { backend.aborted = true; reject(new Error('cancelled')); }, { once: true });
            }),
            dispose: async () => { backend.disposed = true; },
        };
        backends.push(backend);
        return backend;
    },
}));
import { createReportService } from '../../src/backend/reportService';

describe('report service lifetime', () => {
    beforeEach(() => { backends.length = 0; });
    it('bounds concurrent reports and aborts owned controllers on deactivation', async () => {
        const service = createReportService(process.cwd());
        const options = { recording: path.resolve('recording.0.sds'), output: path.resolve('report.html') };
        const pending = Array.from({ length: 4 }, () => service.createReport(options));
        const rejected = pending.map(promise => expect(promise).rejects.toThrow('cancelled'));
        await Promise.resolve();
        await expect(service.createReport(options)).rejects.toThrow('four reports');
        await service.dispose();
        await Promise.all(rejected);
        expect(backends).toHaveLength(4);
        expect(backends.every(backend => backend.disposed && backend.aborted)).toBe(true);
        await expect(service.createReport(options)).rejects.toThrow('closed');
    });

    it('uses per-recording project metadata for normal grouped reports and keeps explicit overrides local', async () => {
        const resolve = vi.fn(() => ({ workdir: path.resolve('data'), metadir: path.resolve('metadata'), live: true as const }));
        const service = createReportService(process.cwd(), () => [], resolve);
        const recording = path.resolve('data/a.0.sds'), output = path.resolve('report.html');
        const first = expect(service.createReport({ recording, output })).rejects.toThrow('cancelled');
        expect(resolve).toHaveBeenCalledWith(recording);
        expect(backends[0].source).toEqual({ workdir: path.resolve('data'), metadir: path.resolve('metadata') });
        const second = expect(service.createReport({ recording, output, source: { metadataPath: path.resolve('explicit.sds.yml') } })).rejects.toThrow('cancelled');
        expect(resolve).toHaveBeenCalledTimes(1);
        expect(backends[1].source).toEqual({ metadataPath: path.resolve('explicit.sds.yml') });
        await Promise.resolve();
        await service.dispose();
        await Promise.all([first, second]);
    });
});
