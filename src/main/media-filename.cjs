/* This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. */
const path = require('node:path');
const maxMediaBaseBytes = 220;

function portableMediaBase(value, fallback = 'Recording', maxBytes = maxMediaBaseBytes) {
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

function projectOutputBase({ artist, title }) {
  const trim = value => typeof value === 'string' ? value.trim().replace(/[. ]+$/g, '') : '';
  const track = trim(title);
  if (!track) return 'Untitled';
  const performer = trim(artist);
  // Leave room for the track when artist metadata would consume the entire filename.
  const prefix = Buffer.byteLength(performer + ' - ' + track) > maxMediaBaseBytes && Buffer.byteLength(performer) > 100
    ? portableMediaBase(performer, '', 100)
    : performer;
  return portableMediaBase([prefix, track].filter(Boolean).join(' - '), 'Untitled');
}

module.exports = { mediaUploadName, portableMediaBase, projectOutputBase };
