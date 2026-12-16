'use strict';

// Readers return ascending native observations in [start,end), bounded by limit.
const unitsPerSecond = { ns: 1e9, us: 1e6, µs: 1e6, ms: 1e3, s: 1 };
const yieldTask = () => new Promise((resolve) => setTimeout(resolve, 0));

function amplitudes(values) {
  const n = values.length,
    re = new Float64Array(n),
    im = new Float64Array(n);
  for (let i = 0, j = 0; i < n; i++) {
    re[j] = values[i] * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n));
    let bit = n >> 1;
    while (bit && j & bit) {
      j ^= bit;
      bit >>= 1;
    }
    j ^= bit;
  }
  for (let size = 2; size <= n; size *= 2) {
    for (let k = 0; k < size / 2; k++) {
      const angle = (-2 * Math.PI * k) / size,
        c = Math.cos(angle),
        s = Math.sin(angle);
      for (let i = k; i < n; i += size) {
        const j = i + size / 2,
          r = c * re[j] - s * im[j],
          v = s * re[j] + c * im[j];
        re[j] = re[i] - r;
        im[j] = im[i] - v;
        re[i] += r;
        im[i] += v;
      }
    }
  }
  return re.slice(0, n / 2 + 1).map((r, i) => (Math.hypot(r, im[i]) * (i && i !== n / 2 ? 4 : 2)) / n);
}

function windowSamples(rows, start, period, n) {
  const samples = new Float64Array(n);
  let j = 0;
  for (let i = 0; i < n; i++) {
    const t = start + i * period;
    while (j + 1 < rows.length && rows[j + 1].time <= t) j++;
    const a = rows[j],
      b = rows[j + 1];
    if (!a) return;
    if (Math.abs(a.time - t) <= period * 1e-6) samples[i] = a.value;
    else if (b && a.time < t && t <= b.time && b.time - a.time <= period * 1.5)
      samples[i] = a.value + ((b.value - a.value) * (t - a.time)) / (b.time - a.time);
    else return;
  }
  return samples;
}

async function spectralRaster(reader, trace, req, signal, units, ctx) {
  const read = (start, end, limit) =>
    reader.readAnalysisSamples({ signalId: signal.id, start, end, limit }, ctx);
  const seconds = unitsPerSecond[units];
  if (!seconds) throw Error('Unknown wall-clock unit for frequency analysis');
  let rate = signal.analysis.sampleRate;
  if (!(rate > 0)) {
    const preview = await read(req.t0, req.t0 + req.width * req.dt, 128);
    const intervals = preview
      .slice(1)
      .map((s, i) => s.time - preview[i].time)
      .filter((d) => d > 0)
      .sort((a, b) => a - b);
    if (intervals.length) rate = seconds / intervals[Math.floor(intervals.length / 2)];
  }
  const columns = Math.min(256, req.width);
  if (!Number.isFinite(rate) || rate <= 0) return { columns: 0, bins: 0, rate: 0, pixels: new Uint8Array() };
  const period = seconds / rate;
  const available = Number.isFinite(signal.analysis.duration) ? 1 + signal.analysis.duration / period : 256;
  const n = 2 ** Math.floor(Math.log2(Math.max(8, Math.min(256, 2 * trace.height, available))));
  const bins = n / 2 + 1,
    spectra = [],
    pixels = new Uint8Array(columns * bins);
  let peak = 0,
    cached = [],
    first = Infinity,
    limit = -Infinity;
  for (let x = 0; x < columns; x++) {
    if (!(x % 16)) {
      await yieldTask();
      ctx.signal?.throwIfAborted();
    }
    const center = req.t0 + (((x + 0.5) * req.width) / columns) * req.dt;
    const start = center - (n / 2) * period,
      lo = start - 2 * period,
      hi = start + (n + 1) * period;
    if (lo < first || hi > limit) {
      first = lo;
      limit = hi + period * n;
      cached = await read(first, limit, 4 * n + 16);
    }
    const samples = windowSamples(cached, start, period, n);
    if (!samples) continue;
    const amplit = amplitudes(samples);
    for (const v of amplit) peak = Math.max(peak, v);
    spectra[x] = amplit;
  }
  if (!spectra.length) return { columns: 0, bins: 0, rate, pixels: new Uint8Array() };
  spectra.forEach((column, x) =>
    column.forEach((value, y) => {
      const db = peak && value ? Math.max(-90, 20 * Math.log10(value / peak)) : -90;
      pixels[x * bins + y] = 1 + Math.round(((90 + db) * 254) / 90);
    }),
  );
  return { columns, bins, rate, pixels };
}

async function analysisViewport(reader, trace, req, signals, unit, ctx) {
  if (typeof reader.readAnalysisSamples !== 'function')
    throw Error('Source does not provide analysis samples');
  if (trace.graphType === 5)
    return spectralRaster(reader, trace, req, signals.get(trace.signalId), unit, ctx);
  const { inputs, spacing } = trace.analysis;
  const count = Math.ceil(req.width / spacing),
    items = [];
  for (let tile = 0; tile < count; tile++) {
    if (!(tile % 16)) {
      await yieldTask();
      ctx.signal?.throwIfAborted();
    }
    const start = req.t0 + tile * spacing * req.dt;
    const end = req.t0 + Math.min(req.width, (tile + 1) * spacing) * req.dt;
    const rows = await Promise.all(
      inputs.map((signalId) =>
        reader.readAnalysisSamples({ signalId, start, end, limit: 1, last: true }, ctx),
      ),
    );
    const first = rows[0][0];
    if (first && rows.every((series) => series[0]?.time === first.time))
      items.push({
        x: Math.min(req.width - 1, Math.floor((first.time - req.t0) / req.dt)),
        values: rows.map((s) => s[0].value),
      });
  }
  if (Number.isFinite(trace.analysis.at)) {
    const time = trace.analysis.at;
    const bits = new DataView(new ArrayBuffer(8));
    bits.setFloat64(0, time);
    bits.setBigUint64(0, bits.getBigUint64(0) + (time < 0 ? -1n : 1n));
    const end = time === 0 ? Number.MIN_VALUE : bits.getFloat64(0);
    const rows = await Promise.all(
      inputs.map((signalId) =>
        reader.readAnalysisSamples(
          {
            signalId,
            start: -Number.MAX_VALUE,
            end,
            limit: 1,
            last: true,
          },
          ctx,
        ),
      ),
    );
    const t = rows[0][0]?.time;
    if (t != null && rows.every((s) => s[0]?.time === t))
      items.push({ cursor: true, time: t, values: rows.map((s) => s[0].value) });
  }
  return { items };
}

module.exports = { analysisViewport, amplitudes };
