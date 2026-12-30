const { contextBridge, ipcRenderer, webUtils } = require('electron');
if (process.argv.includes('--studio-log-window')) {
  contextBridge.exposeInMainWorld('activityLog', { read: () => ipcRenderer.invoke('studio:read-activity') });
} else contextBridge.exposeInMainWorld('studio', {
  getSettings: () => ipcRenderer.invoke('studio:get-settings'),
  getUpdateStatus: () => ipcRenderer.invoke('studio:update-status'),
  setUpdateMode: mode => ipcRenderer.invoke('studio:update-mode', mode),
  checkForUpdate: () => ipcRenderer.invoke('studio:update-check'),
  downloadUpdate: () => ipcRenderer.invoke('studio:update-download'),
  scheduleUpdate: () => ipcRenderer.invoke('studio:update-schedule'),
  revealUpdate: () => ipcRenderer.invoke('studio:update-reveal'),
  onUpdateStatus: listener => {
    const receive = (_event, value) => listener(value);
    ipcRenderer.on('studio:update-status-changed', receive);
    return () => ipcRenderer.removeListener('studio:update-status-changed', receive);
  },
  getStudioShortcuts: () => ipcRenderer.invoke('studio:get-shortcuts'),
  saveStudioShortcuts: value => ipcRenderer.invoke('studio:save-shortcuts', value),
  reloadStudioShortcuts: () => ipcRenderer.invoke('studio:reload-shortcuts'),
  onStudioShortcutsChanged: listener => {
    const onChange = (_event, value) => listener(value);
    ipcRenderer.on('studio:shortcuts-changed', onChange);
    return () => ipcRenderer.removeListener('studio:shortcuts-changed', onChange);
  },
  setStudioShortcutRecording: recording => ipcRenderer.invoke('studio:record-shortcut', recording),
  getConfigurationFiles: () => ipcRenderer.invoke('studio:configuration-files'),
  revealConfigurationFile: kind => ipcRenderer.invoke('studio:reveal-configuration-file', kind),
  openStudioShortcutsFile: () => ipcRenderer.invoke('studio:open-shortcuts-file'),
  toggleFullScreen: () => ipcRenderer.invoke('studio:toggle-full-screen'),
  getPreferenceDefaults: () => ipcRenderer.invoke('studio:preference-defaults'),
  saveSettings: (value, scope) => ipcRenderer.invoke('studio:save-settings', { value, scope }),
  getModelLibrary: folder => ipcRenderer.invoke('studio:model-library', folder),
  downloadSeparationModel: id => ipcRenderer.invoke('studio:download-model', id),
  chooseUvrModelsFolder: folder => ipcRenderer.invoke('studio:choose-models-folder', folder),
  openModelsFolder: folder => ipcRenderer.invoke('studio:open-models-folder', folder),
  onMenuAction: listener => {
    const onAction = (_event, action, file) => listener(action, file);
    ipcRenderer.on('studio:menu-action', onAction);
    return () => ipcRenderer.removeListener('studio:menu-action', onAction);
  },
  updateMenu: state => ipcRenderer.invoke('studio:update-menu', state),
  getSeparatorModels: input => ipcRenderer.invoke('studio:separator-models', input),
  getAlignmentStatus: engine => ipcRenderer.invoke('studio:alignment-status', engine),
  installAlignment: engine => ipcRenderer.invoke('studio:install-alignment', engine),
  onAlignmentProgress: listener => {
    const onProgress = (_event, progress) => listener(progress);
    ipcRenderer.on('studio:alignment-progress', onProgress);
    return () => ipcRenderer.removeListener('studio:alignment-progress', onProgress);
  },
  listIntegrations: () => ipcRenderer.invoke('studio:list-integrations'),
  addIntegration: input => ipcRenderer.invoke('studio:add-integration', input),
  removeIntegration: id => ipcRenderer.invoke('studio:remove-integration', id),
  saveIntegrationKey: input => ipcRenderer.invoke('studio:save-integration-key', input),
  removeIntegrationKey: id => ipcRenderer.invoke('studio:remove-integration-key', id),
  verifyDango: () => ipcRenderer.invoke('studio:verify-dango'),
  verifyIntegration: provider => ipcRenderer.invoke('studio:verify-integration', provider),
  openIntegrationWebsite: id => ipcRenderer.invoke('studio:integration-website', id),
  openIntegrationCredentialFile: id => ipcRenderer.invoke('studio:open-integration-credential-file', id),
  startRecovery: () => ipcRenderer.invoke('studio:recovery-start'),
  updateRecovery: draft => ipcRenderer.invoke('studio:recovery-update', draft),
  listRecovery: () => ipcRenderer.invoke('studio:recovery-list'),
  loadRecovery: id => ipcRenderer.invoke('studio:recovery-load', id),
  discardRecovery: id => ipcRenderer.invoke('studio:recovery-discard', id),
  initialProject: () => ipcRenderer.invoke('studio:initial-project'),
  openExternalProject: (file, approved) => ipcRenderer.invoke('studio:open-external-project', { file, approved }),
  openProject: file => ipcRenderer.invoke('studio:open-project', file),
  saveProject: (project, opened) => ipcRenderer.invoke('studio:save-project', { project, opened }),
  getPathForFile: file => webUtils.getPathForFile(file),
  registerMedia: filePath => ipcRenderer.invoke('studio:register-media', filePath),
  registerBackground: filePath => ipcRenderer.invoke('studio:register-backdrop', filePath),
  registerTitleBackdrop: filePath => ipcRenderer.invoke('studio:register-title-backdrop', filePath),
  registerPresentationMedia: (file, kind) => ipcRenderer.invoke('studio:register-presentation-media', { file, kind }),
  choosePresentationMedia: kind => ipcRenderer.invoke('studio:choose-presentation-media', kind),
  listLyricFonts: () => ipcRenderer.invoke('studio:list-lyric-fonts'),
  listAppearancePresets: kind => ipcRenderer.invoke('studio:list-appearance-presets', kind),
  saveAppearanceDefault: input => ipcRenderer.invoke('studio:save-appearance-default', input),
  saveAppearancePreset: input => ipcRenderer.invoke('studio:save-appearance-preset', input),
  importAppearancePreset: kind => ipcRenderer.invoke('studio:import-appearance-preset', kind),
  inspectAppearancePresetImport: () => ipcRenderer.invoke('studio:inspect-appearance-preset-import'),
  finishAppearancePresetImport: input => ipcRenderer.invoke('studio:finish-appearance-preset-import', input),
  cancelAppearancePresetImport: () => ipcRenderer.invoke('studio:cancel-appearance-preset-import'),
  exportAppearancePreset: input => ipcRenderer.invoke('studio:export-appearance-preset', input),
  addLyricFont: () => ipcRenderer.invoke('studio:add-lyric-font'),
  registerLyricFont: filePath => ipcRenderer.invoke('studio:register-lyric-font', filePath),
  readCdg: filePath => ipcRenderer.invoke('studio:read-cdg', filePath),
  chooseAudioFiles: () => ipcRenderer.invoke('studio:choose-audio'),
  chooseSongImportFolder: () => ipcRenderer.invoke('studio:choose-song-import-folder'),
  importSongFromUrl: input => ipcRenderer.invoke('studio:import-song-url', input),
  openImportedSong: file => ipcRenderer.invoke('studio:open-imported-song', file),
  cancelSongImport: job => ipcRenderer.invoke('studio:cancel-song-import', job),
  onSongImportProgress: listener => {
    const onProgress = (_event, progress) => listener(progress);
    ipcRenderer.on('studio:song-import-progress', onProgress);
    return () => ipcRenderer.removeListener('studio:song-import-progress', onProgress);
  },
  chooseLyricFile: mode => ipcRenderer.invoke('studio:choose-lyrics', mode),
  armVoiceRecording: () => ipcRenderer.invoke('studio:arm-voice-recording'),
  disarmVoiceRecording: () => ipcRenderer.invoke('studio:disarm-voice-recording'),
  saveVoiceRecording: input => ipcRenderer.invoke('studio:save-voice-recording', input),
  chooseImageFile: () => ipcRenderer.invoke('studio:choose-image'),
  lookupLyrics: input => ipcRenderer.invoke('studio:lookup-lyrics', input),
  cancelLyricLookup: job => ipcRenderer.invoke('studio:cancel-lyric-lookup', job),
  onLyricLookupProgress: listener => {
    const onProgress = (_event, progress) => listener(progress);
    ipcRenderer.on('studio:lyric-lookup-progress', onProgress);
    return () => ipcRenderer.removeListener('studio:lyric-lookup-progress', onProgress);
  },
  timingContextMenu: context => ipcRenderer.invoke('studio:timing-context-menu', context),
  exportFiles: input => ipcRenderer.invoke('studio:export-files', input),
  onExportProgress: listener => {
    const onProgress = (_event, progress) => listener(progress);
    ipcRenderer.on('studio:export-progress', onProgress);
    return () => ipcRenderer.removeListener('studio:export-progress', onProgress);
  },
  separate: input => ipcRenderer.invoke('studio:separate', input),
  onSeparationProgress: listener => {
    const onProgress = (_event, progress) => listener(progress);
    ipcRenderer.on('studio:separation-progress', onProgress);
    return () => ipcRenderer.removeListener('studio:separation-progress', onProgress);
  },
  alignLyrics: input => ipcRenderer.invoke('studio:align-lyrics', input),
  alignFlaggedLyrics: input => ipcRenderer.invoke('studio:align-flagged-lyrics', input),
});
