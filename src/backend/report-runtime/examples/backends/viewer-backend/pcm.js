'use strict';

// FourCC values are big-endian ASCII. WAV sizes and PCM format fields are little-endian.
const RIFF = 0x52494646, WAVE = 0x57415645, FMT = 0x666d7420, DATA = 0x64617461;

function unsupported() {
  return Object.assign(new Error('Unsupported PCM format.'), { code: 'unsupportedFormat' });
}

function blockAlign(audio) {
  if (!audio || (audio.format !== undefined && audio.format !== 'pcm') ||
      ![8, 16, 24, 32].includes(audio.bitDepth) || !Number.isInteger(audio.channels) ||
      audio.channels <= 0 || !Number.isFinite(audio.sampleRate) || Math.round(audio.sampleRate) < 1)
    throw unsupported();
  const align = audio.channels * audio.bitDepth / 8;
  if (align > 0xffff || Math.round(audio.sampleRate) * align > 0xffffffff) throw unsupported();
  return align;
}

function pcmWave(audio, dataLength) {
  const align = blockAlign(audio);
  if (!Number.isSafeInteger(dataLength) || dataLength < 0 || dataLength % align || dataLength > 0xffffffff - 36)
    throw Object.assign(new Error('Unrepresentable PCM WAV data length.'), { code: 'readFailed' });
  const wave = new Uint8Array(44 + dataLength);
  const view = new DataView(wave.buffer);
  view.setUint32(0, RIFF);
  view.setUint32(4, dataLength + 36, true);
  view.setUint32(8, WAVE);
  view.setUint32(12, FMT);
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, audio.channels, true);
  view.setUint32(24, Math.round(audio.sampleRate), true);
  view.setUint32(28, Math.round(audio.sampleRate) * align, true);
  view.setUint16(32, align, true);
  view.setUint16(34, audio.bitDepth, true);
  view.setUint32(36, DATA);
  view.setUint32(40, dataLength, true);
  return wave;
}

function pcmPayload(bytes, audio) {
  const align = blockAlign(audio);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const invalid = () => Object.assign(new Error('Invalid or truncated recorded PCM WAV.'), { code: 'readFailed' });
  if (bytes.length < 12 || view.getUint32(0) !== RIFF || view.getUint32(8) !== WAVE) throw invalid();
  const limit = view.getUint32(4, true) + 8;
  if (limit > bytes.length) throw invalid();
  let formatFound = false, payload;
  for (let at = 12; at < limit;) {
    if (at + 8 > limit) throw invalid();
    const type = view.getUint32(at), size = view.getUint32(at + 4, true);
    at += 8;
    if (at + size > limit) throw invalid();
    if (type === FMT) {
      if (size < 16 || formatFound) throw invalid();
      if (view.getUint16(at, true) !== 1) throw unsupported();
      const channels = view.getUint16(at + 2, true), rate = view.getUint32(at + 4, true);
      const bits = view.getUint16(at + 14, true);
      if (![8, 16, 24, 32].includes(bits)) throw unsupported();
      if (channels !== audio.channels || rate !== Math.round(audio.sampleRate) || bits !== audio.bitDepth ||
          view.getUint16(at + 12, true) !== align || view.getUint32(at + 8, true) !== rate * align)
        throw invalid();
      formatFound = true;
    } else if (type === DATA) {
      if (payload || !size || size % align) throw invalid();
      payload = bytes.subarray(at, at + size);
    }
    at += size + (size % 2);
  }
  if (!formatFound || !payload) throw invalid();
  return payload;
}

// Each source supplies only the interleaved frames needed for this playback interval.
function pcmPlayback(audio, start, end, unitsPerSecond, blocks) {
  const align = blockAlign(audio), rate = audio.sampleRate;
  const frames = Math.ceil((end - start) * rate / unitsPerSecond);
  const wave = pcmWave(audio, frames * align);
  const output = wave.subarray(44);
  if (audio.bitDepth === 8) output.fill(0x80);
  for (const block of blocks) {
    const first = Math.max(0, Math.ceil((block.start - start) * rate / unitsPerSecond));
    const stop = Math.min(frames, Math.ceil((block.end - start) * rate / unitsPerSecond));
    if (first >= stop) continue;
    const offset = (start - block.start) * rate / unitsPerSecond;
    if (block.period === unitsPerSecond / rate && Number.isInteger(offset) &&
        first + offset >= 0 && stop + offset <= block.count) {
      output.set(block.read(first + offset, stop - first), first * align);
      continue;
    }
    const frame = i => Math.min(block.count - 1, Math.max(0,
      Math.floor((start + i * unitsPerSecond / rate - block.start) / block.period)));
    const from = frame(first);
    const bytes = block.read(from, frame(stop - 1) - from + 1);
    for (let i = first; i < stop; i++) {
      const at = (frame(i) - from) * align;
      output.set(bytes.subarray(at, at + align), i * align);
    }
  }
  return wave;
}

module.exports = { blockAlign, pcmWave, pcmPayload, pcmPlayback };
