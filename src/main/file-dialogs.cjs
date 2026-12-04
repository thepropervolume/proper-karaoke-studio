const { randomUUID } = require('node:crypto');
const { mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } = require('node:fs');
const path = require('node:path');

function existingDirectory(value) {
  if (typeof value !== 'string' || !path.isAbsolute(value) || value.includes('\0')) return undefined;
  try { return statSync(value).isDirectory() ? value : undefined; } catch { return undefined; }
}

function createFileDialogs(dialog, file, window, warn) {
  let lastDirectory;
  let projectDirectory;
  try { lastDirectory = existingDirectory(JSON.parse(readFileSync(file, 'utf8'))); } catch { /* First launch or an unavailable folder. */ }

  function remember(directory) {
    if (directory === lastDirectory) return;
    lastDirectory = directory;
    const temporary = file + '.' + randomUUID() + '.tmp';
    try {
      mkdirSync(path.dirname(file), { recursive: true });
      writeFileSync(temporary, JSON.stringify(directory) + '\n', { flag: 'wx', mode: 0o600 });
      renameSync(temporary, file);
    } catch { warn(); }
    finally { try { rmSync(temporary, { force: true }); } catch { /* A picker selection still succeeds. */ } }
  }

  const preferredDirectory = () => existingDirectory(lastDirectory) || existingDirectory(projectDirectory);
  return {
    currentProject(file) { projectDirectory = file ? path.dirname(file) : undefined; },
    async open(options) {
      const result = await dialog.showOpenDialog(window(), { ...options, defaultPath: options.defaultPath || preferredDirectory() });
      if (!result.canceled && result.filePaths[0]) {
        remember(options.properties?.includes('openDirectory') ? result.filePaths[0] : path.dirname(result.filePaths[0]));
      }
      return result;
    },
    async save(options) {
      const directory = preferredDirectory();
      const { defaultPath: name } = options;
      const defaultPath = name && path.isAbsolute(name) ? name : directory && name ? path.join(directory, name) : name || directory;
      const result = await dialog.showSaveDialog(window(), { ...options, defaultPath });
      if (!result.canceled && result.filePath) remember(path.dirname(result.filePath));
      return result;
    },
  };
}

module.exports = { createFileDialogs };
