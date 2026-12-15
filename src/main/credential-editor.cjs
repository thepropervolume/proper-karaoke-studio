/* This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. */
const { execFile, spawn } = require('node:child_process');
const { stat } = require('node:fs/promises');
const { homedir } = require('node:os');
const path = require('node:path');
const { promisify } = require('node:util');
const { credentialProviders } = require('./provider-credentials.cjs');

const run = promisify(execFile);
const commandOptions = { encoding: 'utf8', timeout: 5000, maxBuffer: 8192, windowsHide: true };
const credentialVariables = new Set(Object.values(credentialProviders).flatMap(provider => provider.variables));

function editorEnvironment() {
  return Object.fromEntries(Object.entries(process.env).filter(([name]) =>
    !credentialVariables.has(name.toUpperCase()) && !/^KARASTUDIO_CUSTOM_.*_API_KEY$/iu.test(name)));
}

async function launchLinuxEditor(file) {
  const env = editorEnvironment();
  const options = { ...commandOptions, env };
  const { stdout } = await run('xdg-mime', ['query', 'default', 'text/plain'], options);
  const editor = stdout.trim();
  if (!/^[\w.-]+\.desktop$/u.test(editor)) throw new Error();
  const dataHome = path.isAbsolute(env.XDG_DATA_HOME ?? '') ? env.XDG_DATA_HOME : path.join(homedir(), '.local', 'share');
  const dataDirectories = (env.XDG_DATA_DIRS || '/usr/local/share:/usr/share').split(':').filter(path.isAbsolute);
  for (const directory of [dataHome, ...dataDirectories]) {
    const desktopFile = path.join(directory, 'applications', editor);
    if (!(await stat(desktopFile).catch(() => null))?.isFile()) continue;
    await run('gio', ['launch', desktopFile, file], options);
    return;
  }
  throw new Error();
}

// ShellExecuteEx can apply the current .txt association to the original file,
// including when the default editor is an app without a standalone executable.
const windowsTextEditor = `
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
using System.Text;
public static class StudioTextEditor {
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  public struct ShellExecuteInfo {
    public uint Size, Mask;
    public IntPtr Window;
    public string Verb, File, Parameters, Directory;
    public int Show;
    public IntPtr Instance, Item;
    public string Class;
    public IntPtr ClassKey;
    public uint HotKey;
    public IntPtr Icon, Process;
  }
  [DllImport("shlwapi.dll", EntryPoint = "AssocQueryStringW", CharSet = CharSet.Unicode, ExactSpelling = true)]
  static extern int QueryAssociation(uint flags, uint field, string association, string extra, StringBuilder value, ref uint length);
  [DllImport("shell32.dll", EntryPoint = "ShellExecuteExW", CharSet = CharSet.Unicode, ExactSpelling = true)]
  static extern bool ShellExecute(ref ShellExecuteInfo info);
  public static bool Open(string file) {
    const uint ProgId = 20, ClassName = 0x1, NoAsync = 0x100, NoUi = 0x400;
    uint length = 256;
    var association = new StringBuilder((int)length);
    var info = new ShellExecuteInfo {
      Size = (uint)Marshal.SizeOf(typeof(ShellExecuteInfo)),
      Mask = ClassName | NoAsync | NoUi,
      File = file, Show = 1,
      Class = QueryAssociation(0, ProgId, ".txt", null, association, ref length) == 0 ? association.ToString() : ".txt"
    };
    return ShellExecute(ref info);
  }
}
'@
if (-not [StudioTextEditor]::Open($env:KARASTUDIO_SELECTED_CREDENTIAL_FILE)) { exit 1 }
`;

async function launchWindowsEditor(file) {
  const env = { ...editorEnvironment(), KARASTUDIO_SELECTED_CREDENTIAL_FILE: file };
  const arguments_ = ['-NoLogo', '-NoProfile', '-NonInteractive', '-STA', '-Command', windowsTextEditor];
  await run('powershell.exe', arguments_, { ...commandOptions, env, timeout: 15_000 });
}

function launchNotepad(file) {
  return new Promise((resolve, reject) => {
    const editor = spawn('notepad.exe', [file], { detached: true, stdio: 'ignore', windowsHide: true, env: editorEnvironment() });
    editor.once('error', reject);
    editor.once('spawn', () => { editor.unref(); resolve(); });
  });
}

async function openCredentialEditor(file, shellOpen) {
  try {
    if (process.platform === 'darwin') {
      await run('/usr/bin/open', ['-t', file], { ...commandOptions, env: editorEnvironment() });
      return;
    }
    // Select the text/plain handler explicitly. A new empty .credentials file
    // is often classified as application/x-zerosize by the Linux file manager.
    if (process.platform === 'linux') {
      try { return await launchLinuxEditor(file); } catch { /* Try the shell association. */ }
    }
    if (process.platform === 'win32') {
      try { return await launchWindowsEditor(file); } catch { return await launchNotepad(file); }
    }
    if (!await shellOpen(file)) return;
  } catch { /* Do not relay process output or platform command arguments. */ }
  throw new Error('KaraStudio could not open the credential file. Set a default text editor or open the file from your file manager.');
}

module.exports = { openCredentialEditor };
