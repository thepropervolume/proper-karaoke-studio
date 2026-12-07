/* This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. */
const path = require('node:path');

function portableMediaBase(value, fallback = 'Recording', maxBytes = 220) {
  const cleaned = value.normalize('NFC').replace(/[\\/:*?"<>|\p{Cc}\p{Cs}\p{Zl}\p{Zp}]+/gu, '-').replace(/^[. ]+|[. ]+$/g, '');
  let name = '', bytes = 0;
  for (const character of cleaned) {
    bytes += Buffer.byteLength(character);
    if (bytes > maxBytes) break;
    name += character;
  }
  name = name.replace(/[. ]+$/, '') || fallback;
  return /^(?:CON|PRN|AUX|NUL|COM[1-9¹²³]|LPT[1-9¹²³])(?:\.|$)/iu.test(name) ? '_' + name : name;
}

function mediaUploadName(file, extension) {
  const originalExtension = path.extname(file);
  return portableMediaBase(path.basename(file, originalExtension)) + (extension ?? originalExtension);
}

module.exports = { mediaUploadName, portableMediaBase };
