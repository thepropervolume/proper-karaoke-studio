/* This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. */
import { execFile, spawn } from 'node:child_process';
import { lstat } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { createDesktopUpdater } from '@thepropervolume/karaoke-core/desktop-updates';
import { bundledStudioRuntime, isStudioExecutable, updateDownloadExample } from './desktop-runtime.mjs';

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
export function windowsInstallerCommand(file, sha256, cliPid, launcherPid) {
  const ticket = Buffer.from(JSON.stringify({ file, sha256, cliPid, launcherPid }), 'utf8').toString('base64');
  const script = `
$ErrorActionPreference = 'Stop'
try {
  $ticket = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${ticket}')) | ConvertFrom-Json
  $desktopNames = @(${windowsProcessNames})
  $cli = Get-Process -Id $ticket.cliPid -ErrorAction SilentlyContinue
  if ($cli -and $cli.ProcessName -in $desktopNames -and !$cli.WaitForExit(30000)) {
    throw 'Close the KaraStudio command and try again.'
  }
  $launcher = Get-Process -Id $ticket.launcherPid -ErrorAction SilentlyContinue
  $launcherNames = @('karastudio-cli','tpv-karastudio','tpv-karaoke-studio','tpv-studio')
  if ($launcher -and $launcher.ProcessName -in $launcherNames -and !$launcher.WaitForExit(30000)) {
    throw 'Close the KaraStudio command launcher and try again.'
  }
  if (${windowsDesktopProcesses}) {
    throw 'KaraStudio is running. Save your work, quit, and try again.'
  }
  if ((Get-FileHash -LiteralPath $ticket.file -Algorithm SHA256).Hash -ne $ticket.sha256) {
    throw 'The update file changed. Run karastudio-cli upgrade again.'
  }
  Start-Process -FilePath $ticket.file
} catch {
  Add-Type -AssemblyName System.Windows.Forms
  [void][System.Windows.Forms.MessageBox]::Show('KaraStudio Setup could not start. Quit KaraStudio and retry. ${manual('win32')}', 'KaraStudio update')
}
`;
  return Buffer.from(script, 'utf16le').toString('base64');
}

function launch(program, args, { detached = false, showOutput = false, signal } = {}) {
  signal?.throwIfAborted();
  const child = spawn(program, args, {
    env: systemEnvironment(), detached, windowsHide: true, stdio: showOutput ? ['inherit', process.stderr, process.stderr] : 'ignore',
    signal: detached ? undefined : signal,
  });
  return new Promise((resolve, reject) => {
    child.once('error', reject);
    if (detached) child.once('spawn', () => { child.unref(); resolve(); });
    else child.once('exit', code => code === 0 ? resolve() : reject(new Error('The system installer did not complete.')));
  });
}

async function applyVerifiedRelease(desktop, updater, candidate, { platform, signal, ensureClosed, start }) {
  if (desktop.kind === 'appimage') {
    await ensureClosed(platform, signal);
    await updater.applyAppImageUpdate(candidate, desktop.appImage, { signal });
    return 'installed';
  }
  const prepared = await updater.prepareInstall(candidate, { signal });
  await ensureClosed(platform, signal);
  if (desktop.kind === 'nsis') {
    await start(systemPowerShell(), ['-NoProfile', '-NonInteractive', '-EncodedCommand',
      windowsInstallerCommand(prepared.path, candidate.artifact.sha256, process.pid, process.ppid)], { detached: true, signal });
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

export async function installStudioUpdate({ positional }, {
  version, platform = process.platform, arch = process.arch, fetchImpl, publicKey, signal, progress,
  resolveDesktop = bundledStudioRuntime, ensureClosed = requireClosed, start = launch, cacheDirectory,
} = {}) {
  if (positional.length) throw commandError('Run karastudio-cli update install without arguments.', 2);
  signal?.throwIfAborted();
  const desktop = await resolveDesktop();
  if (!desktop) throw commandError(standalone, 69);
  if (!desktop.installable) throw commandError('This copy uses manual upgrades. ' + manual(platform), 69);
  if (desktop.kind === 'deb' && start === launch && !await lstat('/usr/bin/apt-get').then(() => true, () => false)) {
    throw commandError('The Debian package manager is unavailable. ' + manual(platform), 69);
  }
  await ensureClosed(platform, signal);
  const updater = createDesktopUpdater({
    product: 'studio', runningVersion: version, platform, arch, mode: 'notify', preferredKind: desktop.kind,
    cacheDirectory: cacheDirectory ?? cachePath({ platform }), fetch: fetchImpl, publicKey,
  });
  progress?.('Checking for a signed KaraStudio update…');
  const checked = await updater.check({ manual: true, signal });
  if (checked.status !== 'available') return { status: checked.status, currentVersion: version };
  const candidate = checked.update;
  progress?.('Downloading and verifying KaraStudio ' + candidate.version + '…');
  const { path: installer } = await updater.download(candidate, { signal });
  let status;
  try { status = await applyVerifiedRelease(desktop, updater, candidate, { platform, signal, ensureClosed, start }); }
  catch (error) {
    if (error?.exitCode || signal?.aborted) throw error;
    throw commandError('KaraStudio could not finish the update. ' + manual(platform));
  }
  const message = status === 'installed' ? 'KaraStudio was updated. Run karastudio-cli --version in a new invocation.'
    : desktop.kind === 'dmg' ? 'The verified disk image was opened. Drag KaraStudio to Applications and approve the replacement.'
      : 'The verified package was handed off to Windows Setup. Follow the installer prompts, then run karastudio-cli --version.';
  return { status, currentVersion: status === 'installed' ? candidate.version : version,
    latestVersion: candidate.version, installer, message };
}
