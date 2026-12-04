/* This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. */
const { existsSync } = require('node:fs');
const { dirname, join } = require('node:path');
const { defaultSettings, loadSettings, saveSettings, validateSettings } = require('./studio-operations.cjs');
const { isStudioUpdateMode } = require('../domain/desktop-update-preference.ts');

function createSessionPreferences(file) {
  const defaultsFile = join(dirname(file), 'settings-defaults.json');
  const savedDefaults = () => loadSettings(existsSync(defaultsFile) ? defaultsFile : file);
  return {
    get: () => loadSettings(file),
    defaults: () => ({ saved: { ...savedDefaults(), updateMode: loadSettings(file).updateMode }, factory: defaultSettings }),
    save(value, scope) {
      if (scope !== 'session' && scope !== 'default') throw new Error('Choose whether to save for this session or as the default.');
      // The dedicated updater control saves immediately. An older open audio
      // preferences form must not change the user's machine-wide update policy.
      const current = loadSettings(file);
      const proposed = validateSettings({ ...value, updateMode: current.updateMode });
      // Until the first preference change, the old settings file is also the reset baseline.
      if (scope === 'default') saveSettings(defaultsFile, proposed);
      else if (!existsSync(defaultsFile)) saveSettings(defaultsFile, current);
      return saveSettings(file, proposed);
    },
    saveUpdateMode(mode) {
      if (!isStudioUpdateMode(mode)) throw new Error('Choose a supported update preference.');
      const saved = saveSettings(file, { ...loadSettings(file), updateMode: mode });
      return saved.updateMode;
    },
  };
}

module.exports = { createSessionPreferences };
