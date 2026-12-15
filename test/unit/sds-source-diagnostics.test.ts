// generated with AI
import { EventEmitter } from 'node:events';
import { describe, expect, it, vi } from 'vitest';
import { observeSdsDiagnostics, type SdsSourceDiagnostic } from '../../src/backend/sdsSourceDiagnostics';

function catalogue(message?: string, pending = false) {
    return { sourceId: 'source', streams: [{ id: 'sds', ...(message ? { status: pending ? undefined : 'error', diagnostics: [message] } : {}) }] };
}
function backend() {
    return Object.assign(new EventEmitter(), { getCatalogue: vi.fn<(token: string) => Promise<unknown>>() });
}

describe('host SDS source diagnostics', () => {
    it('reports initial and changed errors once, then reports recovery without warning on a growing tail', async () => {
        const source = backend();
        source.getCatalogue.mockResolvedValue(catalogue('recording.sds: invalid block at byte 12'));
        const messages: SdsSourceDiagnostic[] = [];
        const observer = observeSdsDiagnostics(source, 'binding-token', message => messages.push(message));
        await vi.waitFor(() => expect(messages).toHaveLength(1));
        source.emit('notification', 'catalogue');
        await vi.waitFor(() => expect(source.getCatalogue).toHaveBeenCalledTimes(2));
        expect(messages).toHaveLength(1);
        source.getCatalogue.mockResolvedValue(catalogue('metadata.yml: missing'));
        source.emit('notification', 'catalogue');
        await vi.waitFor(() => expect(messages).toHaveLength(2));
        source.getCatalogue.mockResolvedValue(catalogue('Waiting for SDS payload', true));
        source.emit('notification', 'catalogue');
        await vi.waitFor(() => expect(messages).toHaveLength(3));
        expect(messages.map(message => message.level)).toEqual(['error', 'error', 'info']);
        expect(messages[2].message).toContain('recovered');
        observer.dispose();
        expect(source.listenerCount('notification')).toBe(0);
    });

    it('coalesces notifications and ignores obsolete results and completions after disposal', async () => {
        const source = backend();
        let resolve!: (value: unknown) => void;
        source.getCatalogue.mockImplementationOnce(() => new Promise(done => { resolve = done; })).mockResolvedValue(catalogue());
        const listener = vi.fn();
        const observer = observeSdsDiagnostics(source, 'binding-token', listener);
        for (let i = 0; i < 50; i++) { source.emit('notification', 'catalogue'); }
        expect(source.getCatalogue).toHaveBeenCalledTimes(1);
        resolve(catalogue('obsolete read failure'));
        await vi.waitFor(() => expect(source.getCatalogue).toHaveBeenCalledTimes(2));
        expect(listener).not.toHaveBeenCalled();
        source.getCatalogue.mockImplementationOnce(() => new Promise(done => { resolve = done; }));
        source.emit('notification', 'catalogue');
        observer.dispose();
        resolve(catalogue('disposed read failure'));
        await Promise.resolve();
        expect(listener).not.toHaveBeenCalled();
    });

    it('reports failed catalogue reads once without logging transport credentials and retries on the next update', async () => {
        const source = backend();
        source.getCatalogue.mockRejectedValue(new Error('wss://host/?access=private binding-token'));
        const messages: SdsSourceDiagnostic[] = [];
        const observer = observeSdsDiagnostics(source, 'binding-token', message => messages.push(message));
        await vi.waitFor(() => expect(messages).toHaveLength(1));
        source.emit('notification', 'catalogue');
        await vi.waitFor(() => expect(source.getCatalogue).toHaveBeenCalledTimes(2));
        expect(messages).toHaveLength(1);
        expect(JSON.stringify(messages)).not.toMatch(/private|binding-token|wss:/);
        source.getCatalogue.mockResolvedValue(catalogue());
        source.emit('notification', 'catalogue');
        await vi.waitFor(() => expect(messages).toHaveLength(2));
        expect(messages[1]).toMatchObject({ level: 'info', message: 'SDS diagnostic access recovered.' });
        observer.dispose();
    });

    it('redacts registration tokens even if a diagnostic or source label contains one', async () => {
        const source = backend();
        source.getCatalogue.mockResolvedValue(catalogue('input named binding-token is invalid'));
        const messages: SdsSourceDiagnostic[] = [];
        const observer = observeSdsDiagnostics(source, 'binding-token', message => messages.push(message));
        await vi.waitFor(() => expect(messages).toHaveLength(1));
        expect(messages[0].message).toBe('input named [redacted] is invalid');
        observer.dispose();
    });

    it('preserves rich severities and known locations, deduplicates updates, and redacts every text field', async () => {
        const source = backend();
        const messages: SdsSourceDiagnostic[] = [];
        const rich = { sourceId: 'source-binding-token', streams: [{ id: 'sds-binding-token', diagnostics: [
            { severity: 'info', message: 'Partial payload', file: 'binding-token.sds', byteOffset: 9, timeslot: 1234,
                guidance: 'Wait for binding-token writer.' },
            { severity: 'warning', message: 'Verify source metadata', byteOffset: -1, timeslot: 'unknown' },
        ] }] };
        source.getCatalogue.mockResolvedValue(rich);
        const observer = observeSdsDiagnostics(source, 'binding-token', message => messages.push(message));
        await vi.waitFor(() => expect(messages).toHaveLength(2));
        expect(messages[0]).toMatchObject({ level: 'info', sourceId: 'source-[redacted]', streamId: 'sds-[redacted]',
            file: '[redacted].sds', byteOffset: 9, timeslot: 1234, guidance: 'Wait for [redacted] writer.' });
        expect(messages[0].message).toContain('Byte offset: 9. Timeslot: 1234.');
        expect(messages[1]).toMatchObject({ level: 'warn' });
        expect(messages[1]).not.toHaveProperty('byteOffset');
        expect(messages[1]).not.toHaveProperty('timeslot');
        expect(JSON.stringify(messages)).not.toContain('binding-token');
        source.emit('notification', 'catalogue');
        await vi.waitFor(() => expect(source.getCatalogue).toHaveBeenCalledTimes(2));
        expect(messages).toHaveLength(2);
        source.getCatalogue.mockResolvedValue({ sourceId: 'source-binding-token', streams: [{ id: 'sds-binding-token' }] });
        source.emit('notification', 'catalogue');
        await vi.waitFor(() => expect(messages).toHaveLength(3));
        expect(messages[2]).toMatchObject({ level: 'info', message: expect.stringContaining('recovered') });
        expect(messages[2]).not.toHaveProperty('file');
        observer.dispose();
    });
});
