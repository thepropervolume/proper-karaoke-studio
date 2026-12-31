/* This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { access, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { crc32, deflateSync } from 'node:zlib';

// Use Node 24. For a checkout capture, install dependencies and run npm run build first.
// Usage: node scripts/screenshots/capture-studio.mjs [output-dir] [packaged-executable]
const root = fileURLToPath(new URL('../../', import.meta.url));
const [outputDir, packagedExecutable, ...extra] = process.argv.slice(2);
if (extra.length) throw new Error('Provide an output directory and optionally a packaged KaraStudio executable.');
const output = resolve(outputDir || join(root, 'release/screenshots'));
const { version: checkoutVersion } = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'));
const electron = packagedExecutable ? resolve(packagedExecutable) : join(root, 'node_modules/electron/dist',
  (await readFile(join(root, 'node_modules/electron/path.txt'), 'utf8')).trim());
await access(electron);
const sampleTitle = 'Northbound Lights';
const sampleArtist = 'Juniper Arcade';
const duration = 206;
const fixturePrefix = 'karastudio-docs-capture-';
const tempRoot = await realpath(tmpdir());
const fixture = await mkdtemp(join(tempRoot, fixturePrefix));
const profile = join(fixture, 'profile');
const projectFile = join(fixture, sampleTitle + '.json.psj');
const width = 1440;
const height = 900;

function makeAudio(sec, backing = false, rate = 16000) {
  const bytes = sec * rate * 2;
  const wav = Buffer.alloc(44 + bytes);
  wav.write('RIFF'); wav.writeUInt32LE(36 + bytes, 4); wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(rate, 24); wav.writeUInt32LE(rate * 2, 28); wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34); wav.write('data', 36); wav.writeUInt32LE(bytes, 40);
  const roots = [110, 130.81, 146.83, 98];
  const energy = [0.3, 0.55, 0.8, 1.0, 0.46, 0.72, 1.0, 0.4, 0.3];
  const tau = 2 * Math.PI;
  for (let sample = 0; sample < sec * rate; sample++) {
    const t = sample / rate;
    const beat = (t * 1.9) % 1;
    const frequency = roots[Math.floor(t * 1.9 / 8) % roots.length];
    const amplitude = Math.min(1, t / 3, (sec - t) / 5) * energy[Math.floor(t / 25)] * (.68 + .3 * Math.sin(t * 1.8) ** 2);
    const harmony = Math.sin(tau * frequency * t) + .48 * Math.sin(tau * frequency * 1.5 * t) + .16 * Math.sin(tau * frequency * 3 * t);
    const drum = Math.sin(tau * (63 * beat + 6 * Math.log1p(beat * 5))) * Math.exp(-21 * beat);
    wav.writeInt16LE(Math.round(14500 * amplitude * (backing ? .23 * harmony * Math.sin(t * Math.PI) ** 2 : .41 * harmony + .54 * drum)), 44 + sample * 2);
  }
  return wav;
}

function makeBackdrop(width, height) {
  const rows = Buffer.alloc((1 + 3 * width) * height);
  let state = 91;
  const rand = () => ((state = Math.imul(state, 1664525) + 1013904223 >>> 0) / 2 ** 32);
  const marks = Array.from({ length: 38 }, () => [rand(), rand(), .004 + rand() * .017, rand() > .5 ? [95, 79, 230] : [226, 75, 160]]);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const u = x / width, v = y / height;
      const blue = Math.exp(-((u - .83) ** 2 * 12 + (v - .18) ** 2 * 7));
      const purple = Math.exp(-((u - .15) ** 2 * 10 + (v - .8) ** 2 * 9));
      const light = .27 + .78 * Math.abs(u - .5) + .08 * Math.sin(u * 8);
      const spiral = Math.exp(-Math.abs(v - .62 - .30 * Math.sin(u * 2.6 + 2.3)) * 165) * light;
      const second = Math.exp(-Math.abs(v - .45 - .30 * Math.sin(u * 2.8 + 2.3)) * 130) * light;
      const grain = rand() * 4;
      let r = 8 + 36 * purple + 10 * blue + 58 * spiral + 20 * second + grain;
      let g = 10 + 7 * purple + 27 * blue + 22 * spiral + 37 * second + grain;
      let b = 27 + 42 * purple + 45 * blue + 54 * spiral + 63 * second + grain;
      for (const [a, o, size, color] of marks) {
        const d = ((u - a) ** 2 * 3 + (v - o) ** 2) / size ** 2;
        if (d > 5) continue;
        const intensity = .23 * Math.exp(-d * 1.8) * (Math.abs(u - .5) + .3);
        r += color[0] * intensity; g += color[1] * intensity; b += color[2] * intensity;
      }
      const at = y * (1 + 3 * width) + 1 + 3 * x;
      rows[at] = Math.min(255, r); rows[at + 1] = Math.min(255, g); rows[at + 2] = Math.min(255, b);
    }
  }
  const chunk = (tag, data) => {
    const result = Buffer.alloc(data.length + 12);
    result.writeUInt32BE(data.length); result.write(tag, 4);
    data.copy(result, 8);
    result.writeUInt32BE(crc32(result.subarray(4, result.length - 4)), result.length - 4);
    return result;
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width); header.writeUInt32BE(height, 4); header[8] = 8; header[9] = 2;
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', header), chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]);
}

async function createFixture() {
  const lyrics = [
    'Streetlights wake along the avenue', 'Window glass turns every color blue', 'Send a signal over every rooftop', 'I will find your light',
    'Hold the tempo in your heart', 'We can sing until the morning', 'Turn the night into a spark', 'Let it carry us back home',
    'Headlights pass behind the station', 'One by one the echoes start', 'Hear the city catch the melody', 'Hear it answering the dark',
    'Hold the tempo in your heart', 'We can sing until the morning', 'Turn the night into a spark', 'Let it carry us back home',
  ];
  const starts = [7.8, 12.5, 17.2, 22.7, 32.3, 37.4, 42.4, 47.3, 65.3, 70.1, 75.9, 81.4, 98.8, 103.9, 109.0, 114.2];
  const cues = Array.from({ length: 28 }, (_, index) => {
    const phrase = index % lyrics.length;
    const text = lyrics[phrase];
    const startSeconds = starts[phrase] + (index >= lyrics.length ? 119.5 : 0);
    const endSeconds = startSeconds + (index % 3 === 1 ? 3.6 : 3.3);
    const parts = text.split(' ');
    const slot = (endSeconds - startSeconds) / parts.length;
    const words = parts.flatMap((word, wordIndex) => {
      const start = startSeconds + wordIndex * slot;
      const end = start + slot;
      const prefix = wordIndex ? ' ' : '';
      if (word !== 'tempo') return [{ text: prefix + word, startSeconds: start, endSeconds: end }];
      return [{ text: prefix + 'tem', startSeconds: start, endSeconds: start + slot * .56 },
        { text: 'po', startSeconds: start + slot * .56, endSeconds: end }];
    });
    return { id: 'cue-' + (index + 1), singer: [1, 2, 2, 1][index % 4], text, startSeconds, endSeconds, words };
  });
  const stems = [
    { id: 'music', name: 'Instrumental', role: 'instrumental', path: 'Instrumental.wav', volume: 1 },
    { id: 'harmony', name: 'Harmony', role: 'backing', path: 'Harmony.wav', volume: .55 },
  ];
  await mkdir(profile);
  await Promise.all([
    writeFile(join(profile, 'settings.json'), JSON.stringify({ updateMode: 'off' })),
    ...stems.map(stem => writeFile(join(fixture, stem.path), makeAudio(duration, stem.role === 'backing'))),
    writeFile(join(fixture, 'Afterglow.png'), makeBackdrop(960, 540)),
    writeFile(projectFile, JSON.stringify({
      schema: 'com.thepropervolume.karaoke-studio', version: 1, title: sampleTitle, artist: sampleArtist,
      durationSeconds: duration, stems: stems.map(stem => ({ ...stem, durationSeconds: duration, voice: '' })),
      bpm: 114, key: 'F minor', studio: 'The Proper Volume', trackNumber: '014', djCode: 'TPV',
      singers: [{ name: 'Robin', color: '#38c5ff' }, { name: 'Lee', color: '#ff73ae' }],
      flaggedCueIds: ['cue-5', 'cue-10'],
      videoPresentation: { titleCard: { enabled: true, autoDuration: true, duration: 3, showTempoKey: true } },
      lyrics: cues, backgroundPath: 'Afterglow.png',
      lyricStyle: {
        allCaps: true, fontSize: 87, leading: 159, textColor: '#fffff3', highlightColor: '#38c5ff',
        singerColors: [{ color: '#38c5ff', upcomingColor: '#f9f7ff' }, { color: '#ff73ae', upcomingColor: '#ffdeea' }],
        countdownBar: { enabled: true, y: 91, height: 1.5, width: 65 },
        progressBar: { enabled: true, fillColor: '#b979ff', trackColor: '#372354' },
      },
    })),
  ]);
}

async function command(url, method, params) {
  const socket = new WebSocket(url);
  const signal = AbortSignal.timeout(5000);
  try {
    await once(socket, 'open', { signal });
    const response = await new Promise((resolveResponse, reject) => {
      signal.addEventListener('abort', () => reject(Error(method + ' timed out.')), { once: true });
      socket.addEventListener('error', reject, { once: true });
      socket.addEventListener('close', () => reject(Error('KaraStudio closed its debugger.')), { once: true });
      socket.addEventListener('message', ({ data }) => {
        const message = JSON.parse(data);
        if (message.id === 1) resolveResponse(message);
      });
      socket.send(JSON.stringify({ id: 1, method, params }));
    });
    const exception = response.result?.exceptionDetails;
    if (response.error || exception) {
      throw Error(response.error?.message || exception.exception?.description || exception.text);
    }
    return response.result;
  } finally { socket.close(); }
}

async function evaluate(url, expression) {
  return (await command(url, 'Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })).result.value;
}

let app;
let main;
let log = '';
async function until(check, label) {
  let cause;
  for (let attempts = 0; attempts < 220; attempts++) {
    if (app.exitCode !== null || app.signalCode !== null) throw Error('KaraStudio closed before capture. ' + log);
    try {
      const result = await check();
      if (result) return result;
    } catch (error) { cause = error; }
    await delay(50);
  }
  throw Error('Timed out waiting for ' + label, { cause });
}

try {
  await createFixture();
  await mkdir(output, { recursive: true });
  // These local debugging endpoints are enabled only for the disposable app process.
  const environment = Object.fromEntries(Object.entries(process.env).filter(([name]) =>
    !/^(?:DANGO|MVSEP|GAUDIO|VULTR|AUDIOSHAKE|VITE_DEV_SERVER_URL|ELECTRON_RUN_AS_NODE)/i.test(name)));
  app = spawn(electron, [
    '--headless', '--disable-gpu', '--no-first-run', '--force-device-scale-factor=1',
    '--inspect=127.0.0.1:0', '--remote-debugging-port=0', '--user-data-dir=' + profile,
    ...(packagedExecutable ? [] : [root]), '--studio-project=' + projectFile,
  ], { cwd: fixture, windowsHide: true, env: environment, stdio: ['ignore', 'ignore', 'pipe'] });
  app.stderr.on('data', buffer => { log = (log + buffer.toString()).slice(-16000); });
  main = await until(() => log.match(/Debugger listening on (ws:\/\/127\.0\.0\.1:\d+\/\S+)/)?.[1], 'local main debugger');
  const version = await evaluate(main, 'process.mainModule.require("electron").app.getVersion()');
  assert.match(version, /^\d+\.\d+\.\d+/);
  if (!packagedExecutable) assert.equal(version, checkoutVersion);
  const port = await until(() => log.match(/DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)\//)?.[1], 'local renderer debugger');
  const editor = await until(async () => (await (await fetch('http://127.0.0.1:' + port + '/json/list')).json())
    .find(target => target.url.endsWith('/dist/index.html'))?.webSocketDebuggerUrl, 'editor');
  const ui = expression => evaluate(editor, expression);
  const button = (label, context = 'document') => ui('(() => { const label=' + JSON.stringify(label) +
    '; const match=[...' + context + '.querySelectorAll("button")].find(button=>!button.disabled && ' +
    '(button.getAttribute("aria-label")===label || button.textContent.trim()===label)); if (!match) return false; match.click(); return true; })()');
  // Keep compatibility with already published installers as well as the editable header.
  const titleSelector = '.track-name-button.title, .topbar-identity strong';
  const screenshots = [];
  async function capture(file, theme) {
    const observed = await ui('({version:document.querySelector(".version-pill").textContent, theme:document.querySelector(".app-shell").dataset.theme,' +
      ' width:innerWidth, height:innerHeight, title:document.querySelector(' + JSON.stringify(titleSelector) + ').textContent.trim() })');
    assert.deepEqual(observed, { version: 'v' + version, theme, width, height, title: sampleTitle });
    await ui('document.fonts.ready.then(() => true)');
    await delay(180);
    const image = await command(editor, 'Page.captureScreenshot', { format: 'png', captureBeyondViewport: false, fromSurface: true });
    const bytes = Buffer.from(image.data, 'base64');
    assert.equal(bytes.readUInt32BE(16), width);
    assert.equal(bytes.readUInt32BE(20), height);
    screenshots.push({ file, theme, bytes });
  }

  await until(() => ui('document.querySelector(' + JSON.stringify(titleSelector) + ')?.textContent.trim() === ' + JSON.stringify(sampleTitle) +
    ' && !!document.querySelector(".waveform-timeline canvas")'), 'synthetic project and audio waveform');
  const setContentSize = '(() => { const { BrowserWindow } = process.mainModule.require("electron"); const window = BrowserWindow.getAllWindows()' +
    '.find(item => item.webContents.getURL().endsWith("/dist/index.html")); window.setContentSize(' + width + ', ' + height + '); return window.getContentSize(); })()';
  const nativeSize = await evaluate(main, setContentSize);
  if (nativeSize[0] !== width || nativeSize[1] !== height) {
    await command(editor, 'Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
  }
  await until(() => ui('innerWidth === ' + width + ' && innerHeight === ' + height), 'capture viewport');
  async function movePlayback(seconds) {
    const point = await ui('(() => { const b = document.querySelector(".waveform-timeline canvas").getBoundingClientRect();' +
      'return {x:b.left+b.width*(' + seconds + '/' + duration + '),y:b.top+8}; })()');
    for (const type of ['mousePressed', 'mouseReleased']) {
      await command(editor, 'Input.dispatchMouseEvent', { type, ...point, button: 'left', clickCount: 1 });
    }
    await command(editor, 'Input.dispatchMouseEvent', { type: 'mouseMoved', x: 10, y: 1 });
  }
  const workspace = name => until(() => button(name, 'document.querySelector(".sidebar")'), name);
  const disclosure = async label => {
    const where = 'document.querySelector(".visual-settings-content")';
    const find = '[...' + where + '.querySelectorAll("h3 button")].find(b=>b.textContent.includes(' + JSON.stringify(label) + '))';
    await until(() => ui('(() => {const b=' + find + ';if(!b)return false;if(b.getAttribute("aria-expanded")!=="true") b.click();return true;})()'), label);
    await delay(130);
    await ui('(' + find + ').scrollIntoView({block:"start"})');
  };
  const typeText = async (label, text) => {
    await ui('document.querySelector(' + JSON.stringify('[aria-label="' + label + '"]') + ').focus()');
    await command(editor, 'Input.insertText', { text });
  };
  await workspace('Audio Stems');
  await movePlayback(33.6);
  await until(() => ui('Math.abs(Number(document.querySelector(\'[aria-label="Playback position"]\').value) - 33.6) < .25'), 'active lyrics');
  await workspace('Appearance');
  await disclosure('Singer Colors');
  await capture('screenshot-studio-editor.png', 'night');
  await disclosure('Title Screens');
  await capture('screenshot-studio-title.png', 'night');
  await workspace('Export');
  await until(() => ui('document.querySelectorAll(".export-grid input").length >= 7'), 'export formats');
  for (const index of [1, 3]) await ui('document.querySelectorAll(".export-grid input")[' + index + '].click()');
  await until(() => ui('document.querySelector(".export-controls button").textContent.includes("3 files")'), 'batch');
  await capture('screenshot-studio-export.png', 'night');
  async function chooseTheme(theme) {
    await evaluate(main, '(() => {const { Menu } = process.mainModule.require("electron");' +
      ' Menu.getApplicationMenu().getMenuItemById("theme-' + theme + '").click(); return true; })()');
    await until(() => ui('document.querySelector(".app-shell").dataset.theme === ' + JSON.stringify(theme)), theme + ' appearance');
  }
  await chooseTheme('day');
  await until(() => button('Lyrics', 'document.querySelector(".sidebar")'), 'lyric workspace');
  for (let changes = 0; changes < 2; changes++) {
    await ui('document.querySelector(\'[aria-label="Resize editor panel"]\').dispatchEvent(new KeyboardEvent("keydown", {bubbles:true,key:"ArrowLeft",shiftKey:true}))');
  }
  await until(() => ui('!!document.querySelector(\'[aria-label="Seek to cue 5"]\')'), 'cue editor');
  await ui('(() => {const menu = document.querySelector(\'[aria-label="Waveform lyric cue"]\'); menu.value="cue-5";' +
    ' menu.dispatchEvent(new Event("change",{bubbles:true})); return true; })()');
  await until(() => ui('!!document.querySelector(\'.cue-block[data-selected="true"] .word-cues[open]\')'), 'expanded word timing');
  await until(() => ui('!!document.querySelector("[aria-label^=\'Boundary between tem and po\']")'), 'syllable timing control');
  await movePlayback(33.65);
  await until(() => button('Zoom into waveform'), 'waveform zoom');
  await capture('screenshot-studio-timing.png', 'day');

  await until(() => button('Find and replace lyrics'), 'lyric search');
  await typeText('Find lyrics', 'tempo');
  await until(() => button('Replace…'), 'replace controls');
  await typeText('Replace with', 'rhythm');
  await until(() => ui('!!document.querySelector(".lyric-search-hit")'), 'match');
  await capture('screenshot-studio-search.png', 'day');
  await button('Close search');
  await chooseTheme('night');
  await ui('document.querySelector(".singer-controls summary").click()');
  await until(() => button('Assign Cues…'), 'singer assignment');
  await until(() => ui('!!document.querySelector(".singer-assignment[open]")'), 'assignment dialog');
  await ui('for(const i of [1,2,5,6]) document.querySelectorAll(".singer-assignment [role=option]")[i].click()');
  await capture('screenshot-studio-assignment.png', 'night');
  await until(() => button('Close', 'document.querySelector(".singer-assignment")'), 'close assignment');

  await until(() => button('Preferences'), 'Preferences button');
  await until(() => ui('document.querySelector("#preferences-title")?.textContent === "KaraStudio Preferences"'), 'Preferences');
  await until(() => button('Keyboard Shortcuts', 'document.querySelector(".settings-card")'), 'Keyboard Shortcuts tab');
  await until(() => ui('!!document.querySelector(".studio-shortcuts")'), 'shortcut preferences');
  await capture('screenshot-studio-preferences.png', 'night');

  for (const { file, theme, bytes } of screenshots) {
    await writeFile(join(output, file), bytes);
    console.log(file + ' ' + theme + ' ' + width + '×' + height + ' v' + version);
  }
} finally {
  if (app && app.exitCode === null && app.signalCode === null) {
    const exited = once(app, 'exit', { signal: AbortSignal.timeout(10000) });
    if (main) await evaluate(main, 'process.mainModule.require("electron").app.quit()').catch(() => app.kill());
    else app.kill();
    await exited;
  }
  // Only remove the scratch directory this run created.
  const cleanup = await realpath(fixture);
  assert.equal(dirname(cleanup), tempRoot);
  assert.ok(basename(cleanup).startsWith(fixturePrefix));
  await rm(cleanup, { recursive: true, force: true, maxRetries: 3 });
}
