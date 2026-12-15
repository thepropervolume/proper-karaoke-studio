/* This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. */

const credentialHelperFlag = '--karastudio-credential-stdio';
const maximumCredentialMessageBytes = 24 * 1024;

async function readBoundedText(stream, maximum) {
  const chunks = [];
  let bytes = 0;
  for await (const chunk of stream) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    bytes += buffer.length;
    if (bytes > maximum) throw new Error('Input is too large.');
    chunks.push(buffer);
  }
  const buffer = Buffer.concat(chunks, bytes);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buffer);
  } finally {
    buffer.fill(0);
  }
}

module.exports = { credentialHelperFlag, maximumCredentialMessageBytes, readBoundedText };
