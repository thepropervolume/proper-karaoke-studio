/* This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. */
import { execFile, spawn } from 'node:child_process';
import { lstat, mkdtemp, rmdir, unlink } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { createDesktopUpdater } from '@thepropervolume/karaoke-core/desktop-updates';
import { bundledStudioRuntime, isStudioExecutable, updateDownloadExample } from './desktop-runtime.mjs';

import { chooseSetup, modes, readInstall, startSetup, validateOptions, windowsInstallerCommand } from './windows-upgrade.ts';

const exec = promisify(execFile);
const windowsProcessNames = "'The Proper Volume Karaoke Studio','KaraStudio'";
// Windows PowerShell exits 1 for Get-Process -Name if even one alias is absent,
// including with SilentlyContinue. Filter a successful enumeration instead.
const windowsDesktopProcesses = 'Get-Process -ErrorAction Stop | Where-Object { $_.ProcessName -in $desktopNames }';
const windowsProcessProbe = `$desktopNames = @(${windowsProcessNames})
${windowsDesktopProcesses} | ForEach-Object { $_.Id }`;
const desktopBusy = 'The editor or another bundled command is running. Save your work, let any jobs finish, then quit KaraStudio and try again.';
const standalone = 'Run the CLI bundled with your installed copy of KaraStudio. For a separately installed CLI, use its package manager.';
const manual = platform => 'To download a verified package, run karastudio-cli ' + updateDownloadExample(platform);

function systemEnvironment() {
  return Object.fromEntries(Object.entries(process.env).filter(([name]) =>
    !/^(?:ELECTRON_RUN_AS_NODE|NODE_OPTIONS|NODE_PATH)$/i.test(name)
    && !/(?:TOKEN|API_KEY|APP_KEY|SECRET|PASSWORD|CREDENTIAL)$/i.test(name)));
}

function commandError(message, exitCode = 1) {
  return Object.assign(new Error(message), { exitCode });
}

function systemPowerShell(env = process.env) {
  const configured = env.SystemRoot;
  const systemRoot = configured && path.win32.isAbsolute(configured) ? configured : 'C:\\Windows';
  return path.win32.join(systemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
}

function cachePath({ platform, env = process.env, home = homedir() }) {
  const paths = platform === 'win32' ? path.win32 : path.posix;
  const local = platform === 'win32'
    ? env.LOCALAPPDATA || paths.join(home, 'AppData', 'Local')
    : platform === 'darwin' ? paths.join(home, 'Library', 'Caches') : env.XDG_CACHE_HOME || paths.join(home, '.cache');
  const base = paths.isAbsolute(local) ? local : (platform === 'win32' ? paths.join(home, 'AppData', 'Local') : paths.join(home, '.cache'));
  return paths.join(base, 'KaraStudio', 'desktop-updates');
}

/** The package executable hosts both the editor and its CLI. Only exempt this invocation. */
export function studioProcessIds(stdout, platform) {
  const ids = [];
  for (const line of stdout.split(/\r?\n/)) {
    const match = /^\s*(\d+)(?:\s+(.+?))?\s*$/u.exec(line);
    if (!match) continue;
    const pid = Number(match[1]);
    if (!Number.isSafeInteger(pid) || pid <= 0) continue;
    if (platform === 'win32') {
      if (!match[2]) ids.push(pid);
    } else {
      const name = path.posix.basename((match[2] ?? '').replace(/ \(deleted\)$/, '')).replace(/^\[|\]$/g, '');
      if (isStudioExecutable(name, platform) || platform === 'linux' && name === 'proper-karaoke-') ids.push(pid);
    }
  }
  return ids;
}

export async function requireClosed(platform, signal, run = exec) {
  let rows;
  try {
    const options = { signal, env: systemEnvironment(), windowsHide: true, timeout: 8000, maxBuffer: 4_000_000 };
    const result = platform === 'win32'
      ? await run(systemPowerShell(), ['-NoProfile', '-NonInteractive', '-Command', windowsProcessProbe], options)
      : await run('/bin/ps', ['-A', '-o', 'pid=', '-o', 'comm='], options);
    rows = studioProcessIds(result.stdout, platform);
    // The installed Windows CLI is hosted by the same executable as the editor.
    if (platform === 'win32' && !rows.includes(process.pid)) throw new Error('Missing CLI process.');
  } catch (error) {
    if (signal?.aborted) throw signal.reason;
    throw commandError('Could not confirm that KaraStudio is closed. ' + manual(platform), 75);
  }
  if (rows.some(pid => pid !== process.pid)) throw commandError(desktopBusy, 75);
}

/** Leave the native launcher and Electron behind before Windows Setup replaces either file. */
const registry = '321faa76-60f3-5c20-8c07-0637c3638748';

async function studioChoices(options, interactive) {
  const location = path.dirname(process.execPath);
  const current = await readInstall(systemPowerShell(), registry, location);
  return chooseSetup({
    global: current.global, location, folder: 'The Proper Volume Karaoke Studio',
    choices: [
      { key: 'add-cli', label: 'Add karastudio-cli to PATH?', current: current.path, initial: true },
      { key: 'launch', label: 'Launch KaraStudio after setup?', current: false, initial: true },
    ],
  }, options, interactive);
}

function launch(program, args, { showOutput = false, signal } = {}) {
  signal?.throwIfAborted();
  const child = spawn(program, args, {
    env: systemEnvironment(), windowsHide: true, stdio: showOutput ? ['inherit', process.stderr, process.stderr] : 'ignore',
    signal,
  });
  return new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('exit', code => code === 0 ? resolve() : reject(new Error('The system installer did not complete.')));
  });
}

async function applyVerifiedRelease(desktop, updater, candidate, { platform, signal, ensureClosed, start, plan, notify, runSetup }) {
  if (desktop.kind === 'appimage') {
    await ensureClosed(platform, signal);
    await updater.applyAppImageUpdate(candidate, desktop.appImage, { signal });
    return 'installed';
  }
  const prepared = await updater.prepareInstall(candidate, { signal });
  await ensureClosed(platform, signal);
  if (desktop.kind === 'nsis') {
    const command = windowsInstallerCommand({
      file: prepared.path, sha256: candidate.artifact.sha256, version: candidate.version,
      cliPid: process.pid, launcherPid: process.ppid, plan, notify, registry,
      desktopNames: ['The Proper Volume Karaoke Studio', 'KaraStudio'], exe: 'The Proper Volume Karaoke Studio.exe',
    });
    await runSetup(systemPowerShell(), command, path.dirname(prepared.path), systemEnvironment());
    return 'install-requested';
  }
  if (desktop.kind === 'dmg') {
    await start('/usr/bin/open', [prepared.path], { signal });
    return 'install-requested';
  }
  const apt = '/usr/bin/apt-get';
  const args = ['install', prepared.path];
  await start(process.getuid?.() === 0 ? apt : '/usr/bin/sudo',
    process.getuid?.() === 0 ? args : [...(process.stdin.isTTY ? [] : ['-n']), '--', apt, ...args],
    { showOutput: true, signal });
  return 'installed';
}

export async function installStudioUpdate({ positional, options = {}, reportProgress = false }, {
  version, platform = process.platform, arch = process.arch, fetchImpl, publicKey, signal, progress,
  resolveDesktop = bundledStudioRuntime, ensureClosed = requireClosed, start = launch, cacheDirectory, choices = studioChoices, runSetup = startSetup,
} = {}) {
  if (positional.length) throw commandError('Run karastudio-cli update install without arguments.', 2);
  signal?.throwIfAborted();
  const desktop = await resolveDesktop();
  if (!desktop) throw commandError(standalone, 69);
  if (!desktop.installable) throw commandError('This copy uses manual upgrades. ' + manual(platform), 69);
  if (desktop.kind === 'deb' && start === launch && !await lstat('/usr/bin/apt-get').then(() => true, () => false)) {
    throw commandError('The Debian package manager is unavailable. ' + manual(platform), 69);
  }
  const setup = Object.fromEntries(Object.entries(options).filter(([key]) => ['global','local','location','destination','add-cli','no-add-cli','launch','no-launch','no-changes','use-defaults','yes-to-all','no-to-all'].includes(key)));
  try { validateOptions(setup, ['add-cli','launch']); } catch (error) { throw commandError(error.message, 2); }
  if (platform !== 'win32' && Object.keys(setup).some(key => !['no-changes','use-defaults','yes-to-all','no-to-all'].includes(key)))
    throw commandError('Windows installation options require Windows Setup.', 2);
  const temporary = !cacheDirectory ? await mkdtemp(path.join(tmpdir(), 'karastudio-upgrade-')) : undefined;
  try {
    const updater = createDesktopUpdater({
      product: 'studio', runningVersion: version, platform, arch, mode: 'notify', preferredKind: desktop.kind,
      cacheDirectory: cacheDirectory ?? temporary ?? cachePath({ platform }), fetch: fetchImpl, publicKey,
    });
    progress?.('Checking for a signed KaraStudio update…');
    const checked = await updater.check({ manual: true, signal });
    if (checked.status !== 'available') return { status: checked.status, currentVersion: version };
    const candidate = checked.update;
    await ensureClosed(platform, signal);
    progress?.('KaraStudio ' + candidate.version + ' is available.');
    const plan = desktop.kind === 'nsis' ? await choices(setup, reportProgress) : undefined;
    progress?.('Downloading and verifying KaraStudio ' + candidate.version + '…');
    const { path: installer } = await updater.download(candidate, { signal });
    if (plan) progress?.("Starting Windows Setup. Approve the Windows prompt if shown.");
    let status;
    try { status = await applyVerifiedRelease(desktop, updater, candidate, { platform, signal, ensureClosed, start, plan, notify: reportProgress && !modes.some(mode => setup[mode]), runSetup }); }
    catch (error) {
      if (error?.exitCode || signal?.aborted) throw error;
      throw commandError('KaraStudio could not finish the update. Check Setup and administrator approval. Verified installer: ' + installer);
    }
    const message = status === 'installed' ? 'KaraStudio was updated. Run karastudio-cli --version in a new invocation.'
      : desktop.kind === 'dmg' ? 'The verified disk image was opened. Drag KaraStudio to Applications and approve the replacement.'
        : 'Windows Setup started. It will finish after this command exits. Check karastudio-cli --version before reopening your project.';
    if (temporary && status === 'installed') await unlink(installer).catch(() => {});
    return { status, currentVersion: status === 'installed' ? candidate.version : version,
      latestVersion: candidate.version, installer, message };
  } finally {
    if (temporary) await rmdir(temporary).catch(() => {});
  }
}
