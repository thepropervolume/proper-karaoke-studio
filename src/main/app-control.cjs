/* This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. */
const { randomUUID } = require('node:crypto');
const { createServer, createConnection } = require('node:net');
const { writeFileSync, readFileSync, unlinkSync, lstatSync } = require('node:fs');
const { join } = require('node:path');
const { tmpdir } = require('node:os');

const ticketFile = profile => join(profile, 'desktop-control.json');
const address = id => process.platform === 'win32' ? '\\\\.\\pipe\\karastudio-' + id : join(tmpdir(), 'ks-' + id);
const actions = new Set(['quit', 'logs', 'success', 'error']);
const uuid = /^[0-9a-f-]{36}$/;

function listen(profile, handle) {
  const ticket = { id: randomUUID(), token: randomUUID() };
  const file = ticketFile(profile);
  const server = createServer(socket => {
    let data = '';
    socket.setTimeout(2500, () => socket.destroy());
    socket.on('error', () => socket.destroy());
    socket.on('data', chunk => {
      data += chunk;
      if (data.length > 256) return socket.destroy();
      if (!data.includes('\n')) return;
      socket.removeAllListeners('data');
      try {
        const { token, action } = JSON.parse(data);
        if (token !== ticket.token || !actions.has(action)) return socket.destroy();
        const result = handle(action);
        socket.end(JSON.stringify({ status: result.status }), result.afterReply);
      } catch { socket.destroy(); }
    });
  });
  server.on('error', () => console.warn('Desktop commands are unavailable.'));
  server.listen(address(ticket.id), () => {
    try {
      const existing = lstatSync(file, { throwIfNoEntry: false });
      if (existing?.isFile()) unlinkSync(file);
      writeFileSync(file, JSON.stringify(ticket), { mode: 0o600, flag: 'wx' });
    } catch { server.close(); }
  });
  return () => {
    server.close();
    try { if (JSON.parse(readFileSync(file, 'utf8')).id === ticket.id) unlinkSync(file); } catch { /* already closed */ }
  };
}

async function request(profile, action) {
  let ticket;
  try {
    const file = ticketFile(profile);
    const stat = lstatSync(file);
    if (!stat.isFile() || stat.size > 256) throw new Error();
    ticket = JSON.parse(readFileSync(file, 'utf8'));
    if (!uuid.test(ticket.id) || !uuid.test(ticket.token) || !actions.has(action)) throw new Error();
  } catch { return 'unavailable'; }
  return new Promise(resolve => {
    const socket = createConnection(address(ticket.id), () => socket.write(JSON.stringify({ token: ticket.token, action }) + '\n'));
    let data = '';
    socket.setTimeout(3000, () => socket.destroy());
    socket.on('error', () => socket.destroy());
    socket.on('data', chunk => { data += chunk; if (data.length > 256) socket.destroy(); });
    socket.on('end', () => {
      try {
        const { status } = JSON.parse(data);
        if (['accepted', 'busy', 'opened', 'received'].includes(status)) resolve(status);
      } catch { /* fall through on close */ }
    });
    socket.on('close', () => resolve('unavailable'));
  });
}
module.exports = { listen, request };
