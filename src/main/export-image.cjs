/* This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. */
const { copyFile, open } = require('node:fs/promises');
const path = require('node:path');
const { crc32 } = require('node:zlib');
const signature = Buffer.from('89504e470d0a1a0a', 'hex');

// Some decoders accept an abruptly terminated PNG or return a partial frame.
// Check chunk boundaries and CRCs first, including the final IEND record.
async function validatePng(source) {
  const handle = await open(source);
  try {
    const { size } = await handle.stat();
    const buffer = Buffer.alloc(64 * 1024);
    let position = 0;
    async function read(length) {
      let offset = 0;
      while (offset < length) {
        const { bytesRead } = await handle.read(buffer, offset, length - offset, position);
        if (!bytesRead) throw new Error('Incomplete PNG');
        position += bytesRead;
        offset += bytesRead;
      }
      return buffer.subarray(0, length);
    }
    if (!(await read(8)).equals(signature)) throw new Error('Invalid PNG signature');
    let data = false;
    while (position + 12 <= size) {
      const first = position === 8;
      const header = await read(8);
      const length = header.readUInt32BE();
      const type = header.toString('latin1', 4, 8);
      if (position + length + 4 > size || (first && (type !== 'IHDR' || length !== 13))) throw new Error('Invalid PNG chunk');
      let crc = crc32(header.subarray(4));
      for (let left = length; left > 0; left -= buffer.length) crc = crc32(await read(Math.min(left, buffer.length)), crc);
      if ((await read(4)).readUInt32BE() !== crc) throw new Error('PNG checksum mismatch');
      if (type === 'IDAT' && length) data = true;
      if (type === 'IEND' && !length && data) return;
    }
    throw new Error('Missing PNG end');
  } finally { await handle.close(); }
}

// Decode stills once in isolation. The looping renderer only ever sees the
// normalized scratch PNG and cannot read a partially synced or changing file.
async function prepareExportImage(source, label, directory, executable, runTool) {
  if (!source) return source;
  const extension = path.extname(source).toLowerCase();
  if (!['.png', '.jpg', '.jpeg', '.webp', '.gif'].includes(extension)) return source;
  const snapshot = path.join(directory, label + '-source' + extension);
  const output = path.join(directory, label + '-decoded.png');
  const invalid = () => new Error('The ' + label + ' image “' + path.basename(source)
    + '” is incomplete or unreadable. Re-save the image or choose another file in Appearance, then export again.');
  await copyFile(source, snapshot);
  if (extension === '.png') await validatePng(snapshot).catch(() => { throw invalid(); });
  const animated = extension === '.gif';
  if (animated) {
    const handle = await open(snapshot);
    try {
      const { size } = await handle.stat();
      const trailer = Buffer.alloc(1);
      if (size > 0) await handle.read(trailer, 0, 1, size - 1);
      if (trailer[0] !== 0x3b) throw invalid();
    } finally { await handle.close(); }
  }
  const result = await runTool(executable, [
    '-v', 'level+warning', '-nostdin', '-xerror', '-abort_on', 'empty_output', '-err_detect', 'explode', '-protocol_whitelist', 'file,pipe',
    ...(animated ? ['-ignore_loop', '1'] : ['-f', 'image2', '-pattern_type', 'none']), '-i', snapshot, '-map', '0:v:0', '-an',
    ...(animated ? ['-f', 'null', '-'] : ['-frames:v', '1', '-c:v', 'png', '-pix_fmt', 'rgba', '-threads', '1', '-update', '1', output]),
  ], 'FFmpeg image check');
  // FFmpeg sometimes reports a fabricated JPEG end or a failed GIF decode
  // as a warning and still exits successfully.
  if (result.code !== 0 || /\[(?:error|fatal|panic)\]|EOI missing|LZW decode failed/i.test(result.stderr)) throw invalid();
  return animated ? snapshot : output;
}

module.exports = { prepareExportImage, validatePng };
