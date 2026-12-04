/* This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. */
const { open, readFile, writeFile } = require('node:fs/promises');
const { join } = require('node:path');
const { Resvg, initWasm } = require('@resvg/resvg-wasm');

const maximumSourceBytes = 2 * 1024 * 1024;
const rasterSize = 3072;
let svgEngine;
let fontBuffers;

function loadSvgEngine() {
  svgEngine ??= initWasm(typeof __STUDIO_EMBED_WASM__ !== 'undefined'
    ? require('@resvg/resvg-wasm/index_bg.wasm')
    : readFile(require.resolve('@resvg/resvg-wasm/index_bg.wasm')));
  return svgEngine;
}

async function readBundledFonts() {
  const folders = [process.resourcesPath && join(process.resourcesPath, 'lyric-fonts'), join(__dirname, 'lyric-fonts'),
    join(__dirname, '..', 'public', 'lyric-fonts'), join(__dirname, '..', '..', 'public', 'lyric-fonts')].filter(Boolean);
  for (const folder of folders) {
    const fonts = await Promise.all(['Sans', 'Serif', 'Mono'].map(face => readFile(join(folder, `Liberation${face}-Bold.ttf`)).catch(() => null)));
    if (fonts.some(Boolean)) return fonts.filter(Boolean);
  }
  return [];
}

async function readSvg(source) {
  const file = await open(source, 'r');
  try {
    const { size } = await file.stat();
    if (!size || size > maximumSourceBytes) throw new Error('Choose a non-empty SVG logo no larger than 2 MB.');
    const buffer = Buffer.alloc(size + 1);
    let length = 0;
    while (length < buffer.length) {
      const { bytesRead } = await file.read(buffer, length, buffer.length - length, length);
      if (!bytesRead) break;
      length += bytesRead;
    }
    if (length !== size) throw new Error('The SVG logo changed while it was open. Try again.');
    return buffer.subarray(0, length);
  } finally { await file.close(); }
}

async function rasterizeSvgLogo(source, output) {
  const contents = await readSvg(source);
  fontBuffers ??= readBundledFonts();
  const [, fonts] = await Promise.all([loadSvgEngine(), fontBuffers]);
  // Only embedded images and bundled fonts are available to the WASM renderer.
  // The original SVG never becomes a Chromium or FFmpeg media source.
  const options = { font: { fontBuffers: fonts, defaultFontFamily: 'Liberation Sans',
    sansSerifFamily: 'Liberation Sans', serifFamily: 'Liberation Serif', monospaceFamily: 'Liberation Mono' } };
  let original, scaled, raster;
  let png;
  try {
    original = new Resvg(contents, options);
    const { width, height } = original;
    if (Math.min(width, height) < 1 || Math.min(width, height) / Math.max(width, height) < 1 / rasterSize) {
      throw new Error('Invalid SVG aspect ratio.');
    }
    scaled = new Resvg(contents, { ...options, fitTo: { mode: width >= height ? 'width' : 'height', value: rasterSize } });
    raster = scaled.render();
    png = raster.asPng();
  } catch (cause) {
    throw new Error('KaraStudio could not render this SVG logo. Export it as a self-contained SVG or transparent PNG.', { cause });
  } finally {
    raster?.free();
    scaled?.free();
    original?.free();
  }
  await writeFile(output, png, { flag: 'wx', mode: 0o600 });
  return output;
}

module.exports = { rasterizeSvgLogo };
