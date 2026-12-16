'use strict';

const latestPerSignal = 'latestPerSignal';

function isComparisonInput(field) {
  return (
    Array.isArray(field.samples) &&
    [field.sourceId, field.sourceStreamId, field.sourceSignalId].every(id => typeof id === 'string' && id.length > 0) &&
    Number.isFinite(field.sourceAnchor)
  );
}

function comparisonInspection(streamId, readings) {
  const fields = [];
  const sourceSamples = [];
  let time = -Infinity;
  for (const [fieldName, reading] of readings) {
    fields.push([fieldName, reading?.display ?? reading?.value ?? '']);
    if (!reading) continue;
    // Numeric captures omit the raw value when it equals the reading.
    const sample = {
      ...reading,
      display: reading.display ?? reading.value,
      rawValue: reading.rawValue ?? reading.value,
    };
    sourceSamples.push(sample);
    time = Math.max(time, sample.time);
  }
  if (!sourceSamples.length) return null;
  return { streamId, time, end: time, size: null, header: Object.fromEntries(fields), records: [], sourceSamples };
}

module.exports = { latestPerSignal, isComparisonInput, comparisonInspection };
