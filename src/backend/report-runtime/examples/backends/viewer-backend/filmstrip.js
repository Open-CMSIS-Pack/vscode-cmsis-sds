'use strict';

// Place frames in the requested display raster, while encoding at most one pixel
// per source pixel. A cropped edge may end partway through a magnified pixel.
function frameRaster(image, trace) {
  // Earlier clients draw PNG pixels directly and only understand a one-to-one crop.
  const height = trace.acceptSourceRect === true ? trace.height : Math.min(trace.height, image.height);
  const width = Math.max(1, Math.round((image.width * height) / image.height));
  return {
    width,
    height,
    bitmapWidth: Math.min(width, image.width),
    bitmapHeight: Math.min(height, image.height),
    guardPixels: trace.acceptSourceRect === true && trace.filmGuard === 2 ? 2 : 0,
  };
}

function visibleCrop(raster, frameX, nextX, viewportWidth) {
  const x = Math.max(0, frameX);
  const end = Math.min(frameX + raster.width, nextX, viewportWidth);
  if (end <= x) return null;
  const from = ((x - frameX) * raster.bitmapWidth) / raster.width;
  const to = ((end - frameX) * raster.bitmapWidth) / raster.width;
  const left = Math.floor(from);
  const guard = Math.min(raster.guardPixels ?? 0, frameX + raster.width - end);
  const encodedEnd = ((end + guard - frameX) * raster.bitmapWidth) / raster.width;
  const width = Math.min(raster.bitmapWidth, Math.ceil(encodedEnd)) - left;
  const item = { x, width: end - x, height: raster.height };
  if (guard > 0) item.guardRight = guard;
  if (raster.bitmapHeight < raster.height) {
    item.sourceX = from - left;
    item.sourceWidth = to - from;
    item.sourceHeight = raster.bitmapHeight;
  }
  return { left, width, item };
}

function previewDimensions(image, limits) {
  if (limits == null) return { width: image.width, height: image.height };
  if (![limits.width, limits.height].every((n) => Number.isInteger(n) && n > 0))
    throw Object.assign(new Error('Preview dimensions must be positive integer pixels.'), {
      code: 'invalidRequest',
    });
  const scale = Math.min(1, limits.width / image.width, limits.height / image.height);
  return {
    width: Math.max(1, Math.round(image.width * scale)),
    height: Math.max(1, Math.round(image.height * scale)),
  };
}

module.exports = { frameRaster, visibleCrop, previewDimensions };
