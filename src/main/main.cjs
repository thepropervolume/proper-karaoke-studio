const { recordActivity, shouldNotify } = require('./activity.cjs');
const { createLogWindow } = require('./activity-window.cjs');
const control = require('./app-control.cjs');
const { app, Notification, BrowserWindow, dialog, ipcMain, protocol, safeStorage, shell, systemPreferences } = require('electron');
const notify = require('./notify.cjs').createExportNotifier({ app, Notification });
const fs = require('node:fs/promises');
const { readFileSync, rmSync } = require('node:fs');
const { randomUUID } = require('node:crypto');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { checkFormats, exportFormats } = require('../domain/export-formats.ts');
const { runExportQueue, defaultExportName } = require('./export-queue.cjs');
const { AUDIO_EXTENSIONS, BACKGROUND_EXTENSIONS, cloudAdapter, text, localFile, readCdg, createGifPreview, separate, alignLyrics, prepareAlignmentInput, runAlignmentRange, runCloudAlignment, probeAudio, writeOutput } = require('./studio-operations.cjs');
const { alignSmart } = require('./smart-alignment.cjs');
const { flaggedAlignmentInput, prepareFlaggedAlignment, alignFlaggedSections } = require('./flagged-alignment.cjs');
const { findProjectLeadAudio } = require('./alignment-media.cjs');
const { validateVoiceRecording } = require('../domain/voice-recording.ts');
const { loadProject, projectRevision, saveProject } = require('../domain/project-file.mjs');
const { resolveProjectMedia } = require('../domain/project-media.mjs');
const { launchProjectFile, projectSuffix, studioProjectFileName } = require('../domain/project-filename.mjs');
const { MAXIMUM_LYRIC_TEXT_BYTES } = require('../domain/lyric-format.ts');
const { createRecoveryStore } = require('./recovery.cjs');
const { importKit } = require('./kit-import.cjs');
const { serveStudioMedia } = require('./media-protocol.cjs');
const { alignmentRuntimeRoot, alignmentRuntimeStatus, ensureAlignmentRuntime } = require('./alignment-runtime.cjs');
const { alignmentEngines, isCloudAlignmentEngine, isLocalAlignmentEngine } = require('../domain/alignment-engines.ts');
const { testCloudAlignmentConnection } = require('./cloud-alignment.cjs');
const { discoverModels } = require('./separator-models.cjs');
const { createIntegrationCatalog } = require('./integration-catalog.cjs');
const { createIntegrationSecrets } = require('./integration-secrets.cjs');
const { createIntegrationConnections } = require('./integration-connections.cjs');
const { credentialStatus, ensureCredentialFile, providerCredential } = require('./provider-credentials.cjs');
const { openCredentialEditor } = require('./credential-editor.cjs');
const { checkDangoConnection, normalizeDangoCredentials, separateWithDango } = require('./dango-separator.cjs');
const { createStudioMenu } = require('./studio-menu.cjs');
const { createRecentProjects } = require('./recent-projects.cjs');
const { createFileDialogs } = require('./file-dialogs.cjs');
const { createStartupSplash } = require('./startup-splash.cjs');
const { timingContextMenu } = require('./timing-context-menu.cjs');
const { applyAudioSections, presetVideoOptions, readAudioSections } = require('../domain/production-settings.ts');
const { createSessionPreferences } = require('./session-preferences.cjs');
const { createStudioShortcuts, ensureJsonFile } = require('./studio-shortcuts.cjs');
const { bindingFromStudioKey } = require('../domain/studio-shortcuts.ts');
const { createModelLibrary } = require('./model-library.cjs');
const { createFontLibrary, describeLyricFont } = require('./lyric-fonts.cjs');
const { createAppearancePresets } = require('./appearance-presets.cjs');
const { cloudSeparators } = require('./cloud-separators.cjs');
const { createDesktopUpdater } = require('@thepropervolume/karaoke-core/desktop-updates');
const { createStudioUpdates } = require('./studio-updates.cjs');
const { VIDEO_LOGO_EXTENSIONS, VIDEO_ANIMATION_EXTENSIONS, TITLE_BACKGROUND_EXTENSIONS } = require('../domain/video-presentation.ts');
const { rasterizeSvgLogo } = require('./svg-logo.cjs');
const { projectStemDirectory } = require('./stem-separation.cjs');
const { lookupLyricDraft } = require('./ktools.cjs');
const { importSong } = require('./song-import.cjs');

// Files are served to the renderer through random one-session URLs, never file:// URLs.
protocol.registerSchemesAsPrivileged([{
  scheme: 'studio-media',
  privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, corsEnabled: true },
}]);

const media = new Map();
const gifPreviews = new Map();
const logoPreviews = new Map();
let assetPreviewDirectory;
let mainWindow;
let updateStudioMenu;
let recentProjects;
let fileDialogs;
let pendingExternalProject = launchProjectFile(process.argv.slice(process.defaultApp ? 2 : 1), process.cwd());
let externalEditorReady = false;
let shortcuts;
let recordingShortcut = false;
let recovery;
let quitting = false;
let microphoneExpiresAt = 0;
let updates;
let finishingUpdateHandoff = false;
let recoverySavedForQuit = true;
let projectOperations = 0;
let editorState = {};
let showLog;
const activity = (operation, level) => recordActivity(app.getPath('userData'), 'Desktop', operation, level);
const operationNames = {
  'studio:save-project': 'Save project', 'studio:import-song-url': 'Import recording',
  'studio:lookup-lyrics': 'Look up lyrics', 'studio:separate': 'Separate stems',
  'studio:align-lyrics': 'AI Sync', 'studio:align-flagged-lyrics': 'AI Sync flagged cues',
  'studio:install-alignment': 'Install alignment engine', 'studio:save-settings': 'Save preferences',
  'studio:export-appearance-preset': 'Export preset', 'studio:open-project': 'Open project',
};

function editorUrl() {
  return process.env.VITE_DEV_SERVER_URL || pathToFileURL(path.join(__dirname, '..', 'dist', 'index.html')).href;
}

function isEditorContents(contents, url) {
  if (!contents || !mainWindow || mainWindow.isDestroyed() || contents !== mainWindow.webContents) return false;
  try { return new URL(url || contents.getURL()).href === new URL(editorUrl()).href; }
  catch { return false; }
}

function isEditorFrame(event) {
  return event.senderFrame === event.sender.mainFrame && isEditorContents(event.sender, event.senderFrame?.url);
}

function handleEditor(channel, action) {
  ipcMain.handle(channel, async (event, input) => {
    if (!isEditorFrame(event)) throw new Error('Only the KaraStudio editor can perform this action.');
    const name = operationNames[channel];
    if (!name) return action(event, input);
    try {
      const result = await action(event, input);
      if (result != null) activity(name, 'success');
      return result;
    } catch (error) {
      activity(name, 'error');
      throw error;
    }
  });
}

function trackProjectOperation(action) {
  return async (...args) => {
    projectOperations++;
    try { return await action(...args); }
    finally { projectOperations--; }
  };
}

function alignmentProgress(event) {
  return progress => {
    if (!event.sender.isDestroyed()) event.sender.send('studio:alignment-progress', progress);
  };
}

function mediaUrl(file) {
  const token = randomUUID();
  media.set(token, file);
  return 'studio-media://' + token + '/' + encodeURIComponent(path.basename(file));
}

async function registerBackdrop(value, ffmpegPath, extensions = BACKGROUND_EXTENSIONS) {
  const file = await localFile(value, extensions);
  const extension = path.extname(file).toLowerCase();
  if (extension !== '.gif') return { url: mediaUrl(file), motion: extension === '.mp4' || extension === '.webm' };
  const { size, mtimeMs } = await fs.stat(file);
  const fingerprint = file + '\0' + size + '\0' + mtimeMs;
  let preview = gifPreviews.get(fingerprint);
  if (!preview) {
    assetPreviewDirectory ??= fs.mkdtemp(path.join(app.getPath('temp'), 'tpv-studio-previews-'));
    preview = assetPreviewDirectory.then(async directory => {
      const output = path.join(directory, randomUUID() + '.mp4');
      await createGifPreview(file, output, ffmpegPath);
      return output;
    }).catch(error => { gifPreviews.delete(fingerprint); throw error; });
    gifPreviews.set(fingerprint, preview);
  }
  return { url: mediaUrl(await preview), motion: true };
}

function registerIntegrations(directory) {
  const secrets = createIntegrationSecrets({ directory: path.join(directory, 'keys'), safeStorage });
  const catalog = createIntegrationCatalog({ directory, secrets });
  const connections = createIntegrationConnections();
  const dangoId = 'dango-ai';
  const credentialContext = entry => ({ readDesktop: catalog.readKey, customProvider: entry?.kind === 'custom' ? entry : undefined });
  const detectable = async entries => Promise.all(entries.map(async entry => {
    const context = credentialContext(entry);
    const status = await credentialStatus(entry.id, context);
    const credentialSource = entry.configured ? 'desktop' : status.profileConfigured ? 'profile'
      : status.environmentConfigured ? 'environment' : null;
    const connected = await connections.connected(entry.id, () => providerCredential(entry.id, context));
    return { ...entry, credentialSource, connected, credentialFile: status.profileFile, credentialVariables: status.variables };
  }));
  handleEditor('studio:list-integrations', async () => detectable(await catalog.list()));
  handleEditor('studio:add-integration', async (_event, input) => detectable(await catalog.add(input)));
  handleEditor('studio:remove-integration', async (_event, id) => {
    const entries = await catalog.remove(id);
    connections.reset(id);
    return detectable(entries);
  });
  function providerId(adapter) {
    if (adapter !== 'dango' && !isCloudAlignmentEngine(adapter) && !Object.hasOwn(cloudSeparators, adapter)) {
      throw new Error('Choose a supported cloud provider.');
    }
    return adapter === 'dango' ? dangoId : adapter;
  }
  const resolveCredentials = adapter => providerCredential(providerId(adapter), credentialContext());
  async function credentials(adapter) { return (await resolveCredentials(adapter)).value; }
  function verify(adapter) {
    return connections.verify(providerId(adapter), () => resolveCredentials(adapter), ({ value: key, source }) => {
      if (isCloudAlignmentEngine(adapter)) return testCloudAlignmentConnection(adapter, key, { credentialSource: source });
      return adapter === 'dango' ? checkDangoConnection(key) : cloudSeparators[adapter].verify(key);
    });
  }

  handleEditor('studio:save-integration-key', async (_event, input) => {
    const key = input?.id === dangoId
      ? JSON.stringify(normalizeDangoCredentials({ appKey: input.appKey, appSecret: input.key }))
      : Object.hasOwn(cloudSeparators, input?.id) ? cloudSeparators[input.id].normalizeKey(input.key) : input?.key;
    const entries = await catalog.setKey(input?.id, key);
    connections.reset(input.id);
    return detectable(entries);
  });
  handleEditor('studio:remove-integration-key', async (_event, id) => {
    const entries = await catalog.removeKey(id);
    connections.reset(id);
    return detectable(entries);
  });
  handleEditor('studio:verify-dango', async () => verify('dango'));
  handleEditor('studio:verify-integration', async (_event, adapter) => verify(adapter));
  handleEditor('studio:open-integration-credential-file', async (_event, id) => {
    const entry = (await catalog.list()).find(integration => integration.id === id);
    if (!entry) throw new Error('Unknown integration.');
    await openCredentialEditor(await ensureCredentialFile(id, credentialContext(entry)), file => shell.openPath(file));
  });
  handleEditor('studio:integration-website', async (_event, id) => {
    const entry = (await catalog.list()).find(integration => integration.id === id);
    if (!entry?.website) throw new Error('This integration has no website.');
    await shell.openExternal(entry.website);
  });
  return credentials;
}

function configurePermissions(session) {
  const isArmed = (contents, details) => details?.isMainFrame === true
    && Date.now() < microphoneExpiresAt && isEditorContents(contents, details.requestingUrl);
  session.setPermissionCheckHandler((contents, permission, _origin, details) =>
    permission === 'media' && details?.mediaType === 'audio' && isArmed(contents, details));
  session.setPermissionRequestHandler((contents, permission, callback, details) => {
    callback(permission === 'media' && details?.mediaTypes?.length === 1
      && details.mediaTypes[0] === 'audio' && isArmed(contents, details));
  });
}

function settingsPath() { return path.join(app.getPath('userData'), 'settings.json'); }
function shortcutsPath() { return path.join(app.getPath('userData'), 'keybindings.json'); }

function updateTarget() {
  if (process.platform === 'win32') {
    try {
      if (readFileSync(path.join(process.resourcesPath, 'tpv-studio-install-kind'), 'utf8') === 'nsis') return { kind: 'nsis' };
    } catch { /* The portable ZIP has no installer marker. */ }
    return { kind: 'zip' };
  }
  if (process.platform === 'darwin') return { kind: 'dmg' };
  if (process.platform === 'linux') return process.env.APPIMAGE
    ? { kind: 'appimage', appImage: process.env.APPIMAGE } : { kind: 'deb' };
  return {};
}

function registerUpdates(preferences) {
  const mode = preferences.get().updateMode;
  const target = app.isPackaged ? updateTarget() : {};
  let updater;
  if (target.kind) {
    try {
      updater = createDesktopUpdater({
        product: 'studio', runningVersion: app.getVersion(), cacheDirectory: path.join(app.getPath('userData'), 'updates'),
        mode, preferredKind: target.kind,
      });
    } catch { console.warn('KaraStudio update checks are unavailable.'); }
  }
  updates = createStudioUpdates({
    updater, mode, saveMode: value => preferences.saveUpdateMode(value), canInstallOnQuit: !!updater && target.kind !== 'zip',
    appImage: target.appImage,
    publish: state => {
      if (isEditorContents(mainWindow?.webContents)) mainWindow.webContents.send('studio:update-status-changed', state);
    },
    reveal: file => shell.showItemInFolder(file),
    handoff: async (file, kind) => {
      if (kind !== target.kind || !['nsis', 'dmg', 'deb'].includes(kind) || await shell.openPath(file))
        throw new Error('KaraStudio could not open the verified installer.');
    },
  });
  handleEditor('studio:update-status', () => updates.snapshot());
  handleEditor('studio:update-mode', (_event, value) => updates.setMode(value));
  handleEditor('studio:update-check', () => updates.check(true));
  handleEditor('studio:update-download', () => updates.download());
  handleEditor('studio:update-schedule', () => updates.schedule());
  handleEditor('studio:update-reveal', () => updates.revealDownloaded());
}

function bindStudioShortcuts(window) {
  recordingShortcut = false;
  window.webContents.on('before-input-event', (_event, input) => {
    if (input.type !== 'keyDown') return;
    const binding = bindingFromStudioKey(input);
    // Native menu equivalents would intercept a remapped chord before React can
    // preserve normal text editing or route it to the active timing session.
    const assigned = binding && Object.values(shortcuts.get().value).some(keys => keys.includes(binding));
    window.webContents.setIgnoreMenuShortcuts(recordingShortcut || Boolean(assigned));
  });
  window.on('blur', () => { window.webContents.setIgnoreMenuShortcuts(false); });
}
function brandIcon() {
  const root = app.isPackaged
    ? path.join(process.resourcesPath, 'branding')
    : path.join(__dirname, '..', 'assets', 'branding');
  if (process.platform === 'linux') {
    return app.isPackaged ? path.join(root, 'linux-window.png') : path.join(root, 'linux', '256x256.png');
  }
  return path.join(root, process.platform === 'win32' ? 'app.ico' : 'app.png');
}
function rememberProject(file) {
  try { recentProjects.remember(file); }
  catch { console.warn('KaraStudio could not save the recent project history.'); }
  if (mainWindow && !mainWindow.isDestroyed()) updateStudioMenu();
}
function presentProject(file, project) {
  fileDialogs.currentProject(file);
  rememberProject(file);
  return { file, project, revision: projectRevision(project) };
}
const projectMediaOptions = () => ({ fontRoots: [path.join(app.getPath('userData'), 'lyric-fonts')] });
async function openProject(file) {
  return presentProject(file, await loadProject(file, projectMediaOptions()));
}
function queueExternalProject(file) {
  if (file) pendingExternalProject = file;
  if (!recentProjects || quitting) return;
  if (!mainWindow || mainWindow.isDestroyed()) createWindow();
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
  if (file && externalEditorReady && isEditorContents(mainWindow.webContents)) {
    mainWindow.webContents.send('studio:menu-action', 'open-external', file);
  }
}
function createWindow({ checkForUpdates = false, startupSplash } = {}) {
  externalEditorReady = false;
  editorState = {};
  fileDialogs.currentProject(null);
  const recoveryDirectory = path.join(app.getPath('userData'), 'recovery');
  recovery = createRecoveryStore(recoveryDirectory);
  recoverySavedForQuit = true;
  mainWindow = new BrowserWindow({
    width: 1440, height: 940, minWidth: 1050, minHeight: 680,
    show: !startupSplash,
    title: 'KaraStudio', backgroundColor: '#090e18', icon: brandIcon(),
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  const window = mainWindow;
  const showLoadError = error => {
    startupSplash?.close();
    if (window.isDestroyed() || quitting) return;
    console.error('KaraStudio could not load its editor:', error);
    dialog.showErrorBox('KaraStudio', 'KaraStudio could not open its editor. Restart the app and try again.');
    window.destroy();
  };
  if (startupSplash) {
    const startupRendererExited = (_event, details) => showLoadError(details.reason);
    window.webContents.once('render-process-gone', startupRendererExited);
    let editorReady = false;
    let paintFallback;
    const revealEditor = () => {
      clearTimeout(paintFallback);
      if (editorReady || window.isDestroyed()) return;
      editorReady = true;
      startupSplash.editorReady(() => {
        if (window.isDestroyed() || quitting) return;
        window.webContents.removeListener('render-process-gone', startupRendererExited);
        window.show();
      });
    };
    window.once('ready-to-show', revealEditor);
    window.webContents.once('did-finish-load', () => {
      // Some Wayland compositors wait for a visible window before painting it.
      if (!editorReady) paintFallback = setTimeout(revealEditor, 200);
    });
    window.once('closed', () => {
      clearTimeout(paintFallback);
      startupSplash.close();
    });
  }
  updateStudioMenu = createStudioMenu(window, brandIcon(), recentProjects, () => showLog(window, editorState.theme));
  bindStudioShortcuts(window);
  microphoneExpiresAt = 0;
  configurePermissions(window.webContents.session);
  let closing = false;
  let waitingForRecovery = false;
  window.on('close', event => {
    if (closing) return;
    event.preventDefault();
    if (waitingForRecovery) return;
    waitingForRecovery = true;
    void recovery.flush().catch(error => {
      recoverySavedForQuit = false;
      console.error('Could not save the recovery draft:', error);
    }).finally(() => {
      closing = true;
      if (quitting) app.quit();
      else if (!window.isDestroyed()) window.close();
    });
  });
  // Start once, after the initial editor can receive update status.
  if (checkForUpdates) window.webContents.once('did-finish-load', () => {
    if (isEditorContents(window.webContents)) void updates.check();
  });
  const load = process.env.VITE_DEV_SERVER_URL ? window.loadURL(process.env.VITE_DEV_SERVER_URL)
    : window.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  void load.catch(showLoadError);
}
async function chooseSave(defaultPath, name, extension) {
  const result = await fileDialogs.save({ defaultPath, filters: [{ name, extensions: [extension] }] });
  return result.canceled ? null : result.filePath;
}
const lyricExtensions = new Set(['.txt', '.json', '.lrc', '.elrc', '.srt', '.cdg']);
async function readSelectedLyricFile(value) {
  const file = await localFile(value, lyricExtensions);
  const name = path.basename(file);
  if (path.extname(file).toLowerCase() === '.cdg') return { kind: 'cdg', file, name, bytes: await readCdg(file) };
  const input = await fs.open(file, 'r');
  try {
    const info = await input.stat();
    if (!info.isFile() || !info.size || info.size > MAXIMUM_LYRIC_TEXT_BYTES) throw new Error('Choose a nonempty lyric file of up to 4 MB.');
    const bytes = Buffer.alloc(info.size + 1);
    let length = 0;
    while (length < bytes.length) {
      const { bytesRead } = await input.read(bytes, length, bytes.length - length, length);
      if (!bytesRead) break;
      length += bytesRead;
    }
    if (length !== info.size) throw new Error('The lyric file changed while it was open. Try again.');
    return { kind: 'text', name, text: new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, length)) };
  } finally { await input.close(); }
}

const instanceLock = app.requestSingleInstanceLock();
if (!instanceLock) app.quit();
if (instanceLock) {
  app.on('second-instance', (_event, argv, directory) => {
    queueExternalProject(launchProjectFile(argv.slice(1), directory));
  });
  app.on('open-file', (event, file) => {
    const project = launchProjectFile([file], process.cwd());
    if (!project) return;
    event.preventDefault();
    queueExternalProject(project);
  });
}

if (instanceLock) app.whenReady().then(() => {
  if (process.platform === 'darwin' && !app.isPackaged) app.dock?.setIcon(brandIcon());
  recentProjects = createRecentProjects(path.join(app.getPath('userData'), 'recent-projects.json'));
  fileDialogs = createFileDialogs(dialog, path.join(app.getPath('userData'), 'file-dialog-directory.json'), () => mainWindow,
    () => console.warn('KaraStudio could not remember the file picker directory.'));
  const integrationCredentials = registerIntegrations(path.join(app.getPath('userData'), 'integrations'));
  handleEditor('studio:update-menu', (_event, state) => {
    editorState = state ?? {};
    updateStudioMenu(editorState);
  });
  protocol.handle('studio-media', request => serveStudioMedia(request, media.get(new URL(request.url).hostname)));
  const preferences = createSessionPreferences(settingsPath());
  registerUpdates(preferences);
  const profile = app.getPath('userData');
  showLog = createLogWindow(profile);
  activity('KaraStudio started');
  function reportExport(result, label, source = 'Desktop') {
    if (source === 'Desktop') activity(label + ' export', result);
    if (shouldNotify(preferences.get().notifications, result)) notify(result, label + ' export', () => queueExternalProject());
  }
  const closeControl = control.listen(profile, action => {
    if (action === 'quit') {
      if (projectOperations || quitting || (mainWindow && !mainWindow.isDestroyed()
        && (!editorState.canQuit || mainWindow.webContents.isLoading()))) return { status: 'busy' };
      return { status: 'accepted', afterReply: () => app.quit() };
    }
    if (action === 'logs') {
      queueExternalProject();
      showLog(mainWindow, editorState.theme);
      return { status: 'opened' };
    }
    reportExport(action, 'CLI', 'CLI');
    return { status: 'received' };
  });
  app.once('will-quit', closeControl);
  shortcuts = createStudioShortcuts(shortcutsPath());
  const publishShortcuts = (event, state) => {
    event.sender.send('studio:shortcuts-changed', state);
    return state;
  };
  handleEditor('studio:get-shortcuts', () => shortcuts.get());
  handleEditor('studio:save-shortcuts', (event, value) => publishShortcuts(event, shortcuts.save(value)));
  handleEditor('studio:reload-shortcuts', event => publishShortcuts(event, shortcuts.reload()));
  handleEditor('studio:record-shortcut', (_event, value) => { recordingShortcut = value === true; });
  handleEditor('studio:configuration-files', () => ({ settings: settingsPath(), shortcuts: shortcutsPath() }));
  handleEditor('studio:reveal-configuration-file', (_event, kind) => {
    if (kind === 'settings') {
      ensureJsonFile(settingsPath(), preferences.defaults().saved);
      shell.showItemInFolder(settingsPath());
    } else if (kind === 'shortcuts') {
      shortcuts.ensureFile();
      shell.showItemInFolder(shortcutsPath());
    } else throw new Error('Choose a KaraStudio configuration file.');
  });
  handleEditor('studio:open-shortcuts-file', async () => {
    shortcuts.ensureFile();
    const failure = await shell.openPath(shortcutsPath());
    if (failure) throw new Error('KaraStudio could not open the keyboard shortcuts file.');
  });
  handleEditor('studio:toggle-full-screen', () => mainWindow.setFullScreen(!mainWindow.isFullScreen()));
  const models = createModelLibrary(path.join(app.getPath('userData'), 'models'));
  const fonts = createFontLibrary(path.join(app.getPath('userData'), 'lyric-fonts'));
  const appearancePresets = createAppearancePresets(app.getPath('userData'), fonts);
  handleEditor('studio:list-appearance-presets', (_event, kind) => appearancePresets.list(kind));
  handleEditor('studio:save-appearance-default', (_event, input) => appearancePresets.saveDefault(input));
  handleEditor('studio:save-appearance-preset', (_event, input) => appearancePresets.save(input));
  async function chooseAppearancePreset() {
    const result = await fileDialogs.open({ title: 'Import Appearance Preset', properties: ['openFile'],
      filters: [{ name: 'KaraStudio Preset JSON', extensions: ['json'] }] });
    return result.canceled ? undefined : result.filePaths[0];
  }
  handleEditor('studio:import-appearance-preset', async (_event, kind) => {
    if (kind !== 'palette') throw new Error('Review the sections before importing an appearance preset.');
    const file = await chooseAppearancePreset();
    return file ? appearancePresets.import(kind, file) : null;
  });
  let pendingAppearanceImport;
  handleEditor('studio:inspect-appearance-preset-import', async event => {
    const pending = { frame: event.senderFrame, file: null };
    pendingAppearanceImport = pending;
    try {
      const file = await chooseAppearancePreset();
      if (!file || pendingAppearanceImport !== pending || !isEditorFrame(event)) return null;
      const review = await appearancePresets.inspect('appearance', file);
      if (pendingAppearanceImport !== pending || !isEditorFrame(event)) return null;
      // Keep the picker-approved path in the main process for the selection step.
      pending.file = file;
      pending.revision = review.revision;
      return review;
    } finally {
      if (!pending.file && pendingAppearanceImport === pending) pendingAppearanceImport = undefined;
    }
  });
  handleEditor('studio:finish-appearance-preset-import', async (event, input) => {
    const pending = pendingAppearanceImport;
    if (!pending?.file || pending.frame !== event.senderFrame || input?.revision !== pending.revision) {
      throw new Error('Choose an appearance preset file again.');
    }
    if (pending.saving) throw new Error('Wait for the current preset import to finish.');
    pending.saving = true;
    try {
      const result = await appearancePresets.import('appearance', pending.file, input);
      if (pendingAppearanceImport === pending) pendingAppearanceImport = undefined;
      return result;
    } finally {
      pending.saving = false;
    }
  });
  handleEditor('studio:cancel-appearance-preset-import', event => {
    if (pendingAppearanceImport?.frame === event.senderFrame && !pendingAppearanceImport.saving) pendingAppearanceImport = undefined;
  });
  handleEditor('studio:export-appearance-preset', async (_event, input) => {
    const library = await appearancePresets.list(input.kind);
    const preset = library.presets.find(item => item.id === input.id);
    if (!preset) throw new Error('Choose a saved appearance preset.');
    const title = preset.name.replace(/[\\/:*?"<>|]/g, '_').replace(/^\.+/, '') || 'Appearance';
    const destination = await chooseSave(title + '.tpv-preset.json', 'KaraStudio Preset JSON', 'json');
    const selection = input.kind === 'appearance'
      ? { sections: input.sections, fonts: input.fonts, includeMedia: input.includeMedia === true } : input.includeFont;
    return destination ? appearancePresets.export(input.kind, input.id, destination, selection) : null;
  });
  handleEditor('studio:list-lyric-fonts', () => fonts.list());
  handleEditor('studio:add-lyric-font', async () => {
    const result = await fileDialogs.open({ title: 'Add Lyric Font File', properties: ['openFile'],
      filters: [{ name: 'Font Files', extensions: ['ttf', 'otf'] }] });
    return result.canceled || !result.filePaths[0] ? null : fonts.add(result.filePaths[0]);
  });
  handleEditor('studio:register-lyric-font', async (_event, file) => {
    const font = await describeLyricFont(file);
    return { ...font, url: mediaUrl(font.path) };
  });
  handleEditor('studio:get-settings', () => preferences.get());
  handleEditor('studio:preference-defaults', () => preferences.defaults());
  handleEditor('studio:save-settings', (_event, input) => preferences.save(input?.value, input?.scope));
  handleEditor('studio:model-library', (_event, folder) => models.inventory(folder));
  handleEditor('studio:download-model', (_event, id) => models.download(id));
  handleEditor('studio:choose-models-folder', async (_event, folder) => {
    const defaultPath = typeof folder === 'string' && folder ? await models.directory(folder).catch(() => undefined) : undefined;
    const result = await fileDialogs.open({ title: 'Choose UVR Installation or Models Folder', defaultPath, properties: ['openDirectory'] });
    return result.canceled || !result.filePaths[0] ? null : models.directory(result.filePaths[0]);
  });
  handleEditor('studio:open-models-folder', async (_event, folder) => {
    const failure = await shell.openPath(await models.directory(folder));
    if (failure) throw new Error('KaraStudio could not open the models folder.');
  });
  handleEditor('studio:separator-models', (_event, input) => discoverModels(input));
  const localAlignmentEngine = (engine = 'whisperx') => {
    if (!isLocalAlignmentEngine(engine)) throw new Error('Choose a local AI Sync engine.');
    return engine;
  };
  handleEditor('studio:alignment-status', (_event, engine) => alignmentRuntimeStatus(alignmentRuntimeRoot(), localAlignmentEngine(engine)));
  handleEditor('studio:install-alignment', async (event, selected) => {
    const engine = localAlignmentEngine(selected);
    await ensureAlignmentRuntime(alignmentRuntimeRoot(), alignmentProgress(event), engine);
    return alignmentRuntimeStatus(alignmentRuntimeRoot(), engine);
  });
  ipcMain.handle('studio:recovery-start', async () => {
    // A restarted renderer adopts a fresh draft, leaving its prior edits available.
    await recovery.flush().catch(error => console.error('Could not save the previous recovery draft:', error));
    recovery = createRecoveryStore(path.join(app.getPath('userData'), 'recovery'));
    return recovery.list();
  });
  ipcMain.handle('studio:recovery-update', (_event, draft) => recovery.update(draft));
  ipcMain.handle('studio:recovery-list', () => recovery.list());
  handleEditor('studio:recovery-load', async (_event, id) => {
    const draft = await recovery.get(id);
    if (!draft?.origin) return draft;
    const project = await resolveProjectMedia(draft.project, draft.origin.file, projectMediaOptions());
    fileDialogs.currentProject(draft.origin.file);
    return { ...draft, project };
  });
  ipcMain.handle('studio:recovery-discard', (_event, id) => recovery.discard(id));
  handleEditor('studio:initial-project', () => {
    const file = pendingExternalProject;
    pendingExternalProject = null;
    externalEditorReady = true;
    return file ? openProject(file) : null;
  });
  handleEditor('studio:open-external-project', (_event, input) => {
    if (!pendingExternalProject || pendingExternalProject !== input?.file) return null;
    const file = pendingExternalProject;
    pendingExternalProject = null;
    return input.approved === true ? openProject(file) : null;
  });
  handleEditor('studio:open-project', async (_event, recentFile) => {
    if (recentFile !== undefined) {
      if (!recentProjects.list().includes(recentFile)) throw new Error('Choose a project from File → Open Recent.');
      return openProject(recentFile);
    }
    const selected = await fileDialogs.open({
      properties: ['openFile'],
      filters: [{ name: 'KaraStudio Projects and TPV Kits', extensions: ['psj', 'json', 'tpvkit'] }],
    });
    const source = selected.filePaths[0];
    if (selected.canceled || !source) return null;
    if (path.extname(source).toLowerCase() !== '.tpvkit') return openProject(source);
    const destination = await chooseSave(path.join(path.dirname(source), path.basename(source, path.extname(source)) + projectSuffix), 'New KaraStudio Project', 'psj');
    if (!destination) return null;
    const { file, project } = await importKit(source, studioProjectFileName(destination));
    return presentProject(file, project);
  });
  handleEditor('studio:save-project', trackProjectOperation(async (_event, { project, opened }) => {
    const selection = opened?.file || await chooseSave((String(project.title || 'Untitled').replace(/[\\/:*?"<>|]/g, '').trim() || 'Untitled') + projectSuffix, 'KaraStudio Project', 'psj');
    if (!selection) return null;
    const file = opened ? selection : studioProjectFileName(selection);
    if (opened && (!path.isAbsolute(file) || !/^[a-f0-9]{64}$/.test(opened.revision))) throw new Error('The project needs to be reopened before saving.');
    const saved = await saveProject(file, project, { expectedRevision: opened?.revision, createOnly: file !== selection });
    return presentProject(file, saved);
  }));
  ipcMain.handle('studio:register-media', async (_event, value) => {
    return mediaUrl(await localFile(value, new Set([...AUDIO_EXTENSIONS, ...BACKGROUND_EXTENSIONS])));
  });
  handleEditor('studio:register-backdrop', (_event, file) => registerBackdrop(file, preferences.get().ffmpegPath));
  handleEditor('studio:register-title-backdrop', (_event, file) =>
    registerBackdrop(file, preferences.get().ffmpegPath, new Set(TITLE_BACKGROUND_EXTENSIONS)));
  handleEditor('studio:register-presentation-media', async (_event, input) => {
    if (input?.kind !== 'logo' && input?.kind !== 'animation') throw new Error('Choose a logo or animation.');
    const extensions = input.kind === 'logo' ? VIDEO_LOGO_EXTENSIONS : VIDEO_ANIMATION_EXTENSIONS;
    const file = await localFile(input.file, new Set(extensions));
    if (input.kind !== 'logo' || path.extname(file).toLowerCase() !== '.svg') return mediaUrl(file);
    const { size, mtimeMs } = await fs.stat(file);
    const fingerprint = file + '\0' + size + '\0' + mtimeMs;
    let preview = logoPreviews.get(fingerprint);
    if (!preview) {
      assetPreviewDirectory ??= fs.mkdtemp(path.join(app.getPath('temp'), 'tpv-studio-previews-'));
      preview = assetPreviewDirectory.then(async directory => {
        const output = path.join(directory, randomUUID() + '.png');
        await rasterizeSvgLogo(file, output);
        return output;
      }).catch(error => { logoPreviews.delete(fingerprint); throw error; });
      logoPreviews.set(fingerprint, preview);
    }
    return mediaUrl(await preview);
  });
  handleEditor('studio:choose-presentation-media', async (_event, kind) => {
    const pickers = {
      logo: { title: 'Choose Overlay Logo', name: 'Logo Images', extensions: VIDEO_LOGO_EXTENSIONS },
      openingAudio: { title: 'Choose Opening Audio', name: 'Audio', extensions: [...AUDIO_EXTENSIONS] },
      animation: { title: 'Choose Animation Video', name: 'Animation Video', extensions: VIDEO_ANIMATION_EXTENSIONS },
      titleBackground: { title: 'Choose Title Screen Background', name: 'Images and Videos', extensions: TITLE_BACKGROUND_EXTENSIONS },
    };
    if (!Object.hasOwn(pickers, kind)) throw new Error('Choose a logo, animation, or title screen background.');
    const { title, name, extensions } = pickers[kind];
    const result = await fileDialogs.open({
      title, properties: ['openFile'], filters: [{ name, extensions: extensions.map(ext => ext.slice(1)) }],
    });
    return result.canceled ? null : result.filePaths[0];
  });
  handleEditor('studio:timing-context-menu', (_event, context) => timingContextMenu(mainWindow, context));
  ipcMain.handle('studio:read-cdg', (_event, value) => readCdg(value));
  handleEditor('studio:choose-lyrics', async (_event, mode) => {
    const graphicsOnly = mode === 'cdg';
    const result = await fileDialogs.open({
      title: graphicsOnly ? 'Locate CD+G Graphics' : 'Import Lyrics', properties: ['openFile'],
      filters: [{ name: graphicsOnly ? 'CD+G Graphics' : 'Lyrics and CD+G Graphics',
        extensions: graphicsOnly ? ['cdg'] : [...lyricExtensions].map(extension => extension.slice(1)) }],
    });
    const file = result.filePaths[0];
    if (result.canceled || !file) return null;
    if (graphicsOnly && !/\.cdg$/i.test(file)) throw new Error('Choose a local CD+G graphics file.');
    return readSelectedLyricFile(file);
  });
  ipcMain.handle('studio:choose-audio', async () => {
    const result = await fileDialogs.open({ properties: ['openFile', 'multiSelections'], filters: [{ name: 'Audio', extensions: [...AUDIO_EXTENSIONS].map(ext => ext.slice(1)) }] });
    return result.canceled ? [] : result.filePaths;
  });
  let songImportDirectory;
  let songImport;
  let latestSongImport;
  handleEditor('studio:choose-song-import-folder', async () => {
    const result = await fileDialogs.open({ title: 'Choose Where to Save the Imported Song',
      defaultPath: songImportDirectory, properties: ['openDirectory', 'createDirectory'] });
    if (result.canceled || !result.filePaths[0]) return null;
    songImportDirectory = result.filePaths[0];
    return songImportDirectory;
  });
  handleEditor('studio:import-song-url', trackProjectOperation(async (event, input) => {
    const job = text(input?.job, 'song import job', 36);
    if (!/^[a-f0-9-]{36}$/.test(job)) throw new Error('Could not identify this song import.');
    if (songImport) throw new Error('Wait for the current song import to finish.');
    if (!songImportDirectory || songImportDirectory !== input.parentDirectory) throw new Error('Choose where to save the imported song.');
    const controller = new AbortController();
    songImport = { job, controller };
    const abort = () => controller.abort();
    event.sender.once('destroyed', abort);
    try {
      const { defaultStyle } = await appearancePresets.list('appearance');
      const { backdrop, lyrics: lyricStyle, title: titleCard, logo, openingAnimation, closingAnimation, openingAudio, palette: brandPalette } = defaultStyle;
      const result = await importSong({ url: input.url, parentDirectory: songImportDirectory,
        artist: input.artist, title: input.title, lyricStyle, videoPresentation: { titleCard, logo, openingAnimation, closingAnimation, openingAudio },
        videoExportOptions: presetVideoOptions(defaultStyle, preferences.get()), audioSettings: readAudioSections(defaultStyle),
        ...backdrop, brandPalette, ffmpegPath: preferences.get().ffmpegPath,
        signal: controller.signal, onProgress: message => {
          if (!controller.signal.aborted && isEditorFrame(event)) event.sender.send('studio:song-import-progress', { job, message });
        },
      });
      rememberProject(result.project);
      latestSongImport = { file: result.project, sender: event.sender };
      if (!isEditorFrame(event)) return null;
      return { file: result.project, suggestedDetails: result.suggestedDetails };
    } catch (error) {
      if (controller.signal.aborted) return null;
      throw error;
    } finally {
      event.sender.removeListener('destroyed', abort);
      songImport = undefined;
    }
  }));
  handleEditor('studio:cancel-song-import', (_event, job) => {
    if (songImport?.job === job) songImport.controller.abort();
  });
  handleEditor('studio:open-imported-song', (event, file) => {
    if (latestSongImport?.sender !== event.sender || latestSongImport.file !== file) throw new Error('Choose the saved project in File → Open.');
    return openProject(file);
  });
  ipcMain.handle('studio:arm-voice-recording', async event => {
    if (!isEditorFrame(event)) throw new Error('Only the KaraStudio editor can request the microphone.');
    if (process.platform === 'darwin' && !(await systemPreferences.askForMediaAccess('microphone'))) {
      throw new Error('Enable the microphone for KaraStudio in macOS Privacy & Security, then reopen the app.');
    }
    if (!isEditorFrame(event)) throw new Error('The KaraStudio editor has closed.');
    microphoneExpiresAt = Date.now() + 15_000;
  });
  ipcMain.handle('studio:disarm-voice-recording', event => {
    if (isEditorFrame(event)) microphoneExpiresAt = 0;
  });
  ipcMain.handle('studio:save-voice-recording', async (event, input) => {
    if (!isEditorFrame(event)) throw new Error('Only the KaraStudio editor can save a recording.');
    validateVoiceRecording(input?.wav);
    const name = text(input?.name, 'recording name', 150).replace(/[<>:"/\\|?*\x00-\x1f]/g, '').trim() || 'KaraStudio recording';
    const destination = await chooseSave(name + '.wav', 'WAV Recording', 'wav');
    if (!destination) return null;
    if (path.extname(destination).toLowerCase() !== '.wav') throw new Error('Choose a WAV filename for the voice recording.');
    try { await writeOutput(destination, false, temporary => fs.writeFile(temporary, input.wav)); }
    catch (error) {
      if (error.code === 'EEXIST') throw new Error('That file already exists. Choose a new filename to save this take.');
      throw error;
    }
    return destination;
  });
  ipcMain.handle('studio:choose-image', async () => {
    const result = await fileDialogs.open({ title: 'Choose Background Image or Video', properties: ['openFile'],
      filters: [{ name: 'Backdrop Media', extensions: [...BACKGROUND_EXTENSIONS].map(ext => ext.slice(1)) }] });
    return result.canceled ? null : result.filePaths[0];
  });
  let lyricLookup;
  handleEditor('studio:lookup-lyrics', async (event, input) => {
    const job = text(input?.job, 'lyric lookup job', 36);
    if (!/^[a-f0-9-]{36}$/.test(job)) throw new Error('Could not identify this lyric lookup.');
    lyricLookup?.controller.abort();
    const controller = new AbortController();
    const operation = { job, controller };
    lyricLookup = operation;
    const abort = () => controller.abort();
    event.sender.once('destroyed', abort);
    try {
      return await lookupLyricDraft({
        artist: input.artist, title: input.title, format: input.format, signal: controller.signal,
        onProgress: phase => {
          if (isEditorFrame(event)) event.sender.send('studio:lyric-lookup-progress', { job, phase });
        },
      });
    } catch (error) {
      if (controller.signal.aborted) return null;
      throw error;
    } finally {
      event.sender.removeListener('destroyed', abort);
      if (lyricLookup === operation) lyricLookup = undefined;
    }
  });
  handleEditor('studio:cancel-lyric-lookup', (_event, job) => {
    if (lyricLookup?.job === job) lyricLookup.controller.abort();
  });
  let exporting = false;
  handleEditor('studio:export-files', trackProjectOperation(async (event, { project, formats, videoOptions, projectFile }) => {
    checkFormats(formats);
    if (exporting) throw new Error('An export is already running.');
    exporting = true;
    const single = formats.length === 1 ? exportFormats[formats[0]] : null;
    const label = single?.label ?? 'Batch';
    try {
      let destination, directory;
      if (single) {
        destination = await chooseSave(defaultExportName(project, formats[0]), single.title, single.suffix.split('.').at(-1));
        if (!destination) return null;
      } else {
        const result = await fileDialogs.open({ title: 'Choose Export Folder', properties: ['openDirectory', 'createDirectory'] });
        if (result.canceled || !result.filePaths[0]) return null;
        directory = result.filePaths[0];
      }
      const outputs = await runExportQueue({
        project, formats, videoOptions, directory, destination, overwrite: Boolean(single),
        ffmpegPath: preferences.get().ffmpegPath, protectedFiles: [settingsPath(), shortcutsPath(), projectFile],
        confirmReplace: async files => (await dialog.showMessageBox(mainWindow, {
          type: 'warning', message: 'Replace these existing exports?', detail: files.join('\n'),
          buttons: ['Cancel', 'Replace'], defaultId: 0, cancelId: 0,
        })).response === 1,
        onProgress: progress => {
          if (!event.sender.isDestroyed()) event.sender.send('studio:export-progress', progress);
        },
      });
      if (outputs) reportExport('success', label);
      return outputs;
    } catch (error) {
      reportExport('error', label);
      throw error;
    } finally { exporting = false; }
  }));
  let separationBusy = false;
  handleEditor('studio:separate', trackProjectOperation(async (event, input) => {
    if (separationBusy) throw new Error('Stem separation is already running.');
    const job = text(input?.job, 'stem separation job', 36);
    if (!/^[a-f0-9-]{36}$/.test(job)) throw new Error('Could not identify this stem separation job.');
    const onProgress = progress => {
      if (isEditorFrame(event)) event.sender.send('studio:separation-progress', { job, ...progress });
    };
    separationBusy = true;
    try {
      const settings = applyAudioSections(preferences.get(), input?.audioSettings ?? {});
      const { separatorAdapter: adapter, separatorExecutable: executable, separatorModel: model } = settings;
      const cloud = cloudAdapter(adapter);
      const credentials = cloud ? await integrationCredentials(adapter) : null;
      const source = await localFile(input?.sourcePath, adapter === 'dango' ? new Set(['.wav', '.mp3', '.flac']) : AUDIO_EXTENSIONS);
      const canceled = { files: [], outputDirectory: '' };
      const outputDirectory = await projectStemDirectory(input?.project, source);
      if (!isEditorFrame(event)) return canceled;
      if (!cloud) {
        onProgress({ message: 'Preparing the separation model…' });
        const ensembleModels = adapter === 'audio-separator' ? settings.ensembleModels : [];
        const backingModel = adapter === 'audio-separator' ? settings.backingModel : '';
        const modelDirectory = await models.prepare([model, ...ensembleModels, ...(backingModel ? [backingModel] : [])], settings.uvrModelsPath, adapter);
        return await separate({ sourcePath: source, adapter, executable, model, modelDirectory, ensembleModels, backingModel }, outputDirectory, onProgress);
      }

      const serviceName = adapter === 'dango' ? 'Dango AI' : cloudSeparators[adapter].name;
      const { response } = await dialog.showMessageBox(mainWindow, {
        type: 'warning', buttons: ['Cancel', 'Upload and Separate'], defaultId: 0, cancelId: 0,
        title: serviceName + ' Stem Separation', message: 'Upload ' + path.basename(source) + ' to ' + serviceName + '?',
        detail: serviceName + ' processes the selected audio online. This job may use credits or incur a charge on your account.',
      });
      if (response !== 1 || !isEditorFrame(event)) return canceled;
      const options = { credentials, sourcePath: source, outputDirectory, model, onProgress };
      return adapter === 'dango'
        ? await separateWithDango({ ...options, modelOptions: model === '31' ? { separateBackingVocals: true } : {} })
        : await cloudSeparators[adapter].separate(options);
    } finally { separationBusy = false; }
  }));
  let alignmentBusy = false;
  const alignInEditor = trackProjectOperation(async (event, input, flagged = false) => {
    if (alignmentBusy) throw new Error('AI Sync is already running.');
    alignmentBusy = true;
    try {
      const { alignmentEngine: engine, ffmpegPath } = applyAudioSections(preferences.get(), input?.audioSettings ?? {});
      const report = alignmentProgress(event);
      const flaggedInput = flagged ? flaggedAlignmentInput(input) : null;
      const lyrics = flaggedInput ? flaggedInput.cues.filter(cue => flaggedInput.flagged.has(cue.id)).map(cue => cue.text) : input?.lyrics;
      let request = await prepareAlignmentInput({ ...input, lyrics }, engine);
      const repair = input.repair;
      if (repair !== undefined && (!repair || typeof repair !== 'object' || Array.isArray(repair) || request.range)) {
        throw new Error('Choose automatic cue selection or a manual audio range.');
      }
      const cloud = isCloudAlignmentEngine(engine);
      const discovery = flagged ? input : repair;
      const isolatedLead = !discovery?.isolatedVocal && typeof discovery?.discoverLeadForProject === 'string'
        ? await findProjectLeadAudio(discovery.discoverLeadForProject, request.audioPath, ffmpegPath) : null;
      if (isolatedLead) request = { ...request, audioPath: isolatedLead };
      const notify = message => report({ phase: 'aligning', message });
      const flaggedPlan = flaggedInput ? prepareFlaggedAlignment(flaggedInput, await probeAudio(request.audioPath, ffmpegPath), engine) : null;
      if (flaggedPlan && !flaggedPlan.jobs.length) return { sections: [], issues: flaggedPlan.issues };
      const scoped = repair?.startIndex !== undefined || repair?.endIndex !== undefined;
      const synchronize = (align, allowRepairs) => flaggedPlan
        ? alignFlaggedSections(flaggedPlan, request, ffmpegPath, align, notify, () => isEditorFrame(event))
        : repair
        ? alignSmart({
          request, cues: repair.cues, startIndex: repair.startIndex, endIndex: repair.endIndex,
          playheadSeconds: repair.playheadSeconds, ffmpegPath, align, progress: notify, allowRepairs,
          isolatedVocal: repair.isolatedVocal === true || Boolean(isolatedLead),
        })
        : runAlignmentRange(request, ffmpegPath, align);
      if (cloud) {
        const key = await integrationCredentials(engine);
        const service = engine === 'vultr' ? 'Vultr Aligner 1' : 'AudioShake';
        const area = flaggedPlan ? `${flaggedPlan.jobs.length} flagged ${flaggedPlan.jobs.length === 1 ? 'section' : 'sections'} of `
          : request.range || scoped ? 'the selected section of ' : '';
        const window = request.range ? 'Audio section: ' + request.range.startSeconds + ' to ' + request.range.endSeconds + ' seconds.\n\n' : '';
        const { response } = await dialog.showMessageBox(mainWindow, {
          type: 'warning', buttons: ['Cancel', 'Upload and Sync'], defaultId: 0, cancelId: 0,
          title: service + ' Lyric Synchronization', message: 'Upload ' + area + path.basename(request.audioPath) + ' and its lyrics to ' + service + '?',
          detail: window + (flaggedPlan ? 'Only those audio sections and their flagged lyrics will be sent. Each section may incur a charge.'
            : 'The service processes the audio and supplied lyric text online. This request may incur a charge on your account.'),
        });
        if (response !== 1 || !isEditorFrame(event)) return null;
        notify('Synchronizing your supplied lyrics with ' + service + '…');
        const result = await synchronize(clip => runCloudAlignment(clip, key, ffmpegPath), false);
        return result && { ...result, usedDiscoveredLead: Boolean(isolatedLead) };
      }
      const script = path.join(app.isPackaged ? process.resourcesPath : app.getAppPath(), 'scripts', 'align_lyrics.py');
      if (request.range) notify('Preparing the selected audio section…');
      let executable;
      const align = clip => alignLyrics(clip, script, async () => {
        if (executable) return executable;
        executable = await ensureAlignmentRuntime(alignmentRuntimeRoot(), report, engine);
        notify('Synchronizing lyrics with ' + alignmentEngines[engine].label + '…');
        return executable;
      }, engine, report);
      const result = await synchronize(align, true);
      return result && { ...result, usedDiscoveredLead: Boolean(isolatedLead) };
    } finally { alignmentBusy = false; }
  });
  handleEditor('studio:align-lyrics', alignInEditor);
  handleEditor('studio:align-flagged-lyrics', (event, input) => alignInEditor(event, input, true));
  const startupSplash = createStartupSplash(new URL('src/splash/index.html', editorUrl()).href, brandIcon());
  createWindow({ checkForUpdates: true, startupSplash });
});

app.on('before-quit', () => { quitting = true; });
app.on('will-quit', event => {
  if (!finishingUpdateHandoff && recoverySavedForQuit && projectOperations === 0 && updates?.canHandoffOnQuit()) {
    event.preventDefault();
    finishingUpdateHandoff = true;
    // Electron has closed the editor and its recovery write has settled.
    // Continue an existing user quit after the verified installer handoff.
    void updates.handoffOnQuit().catch(() => console.error('KaraStudio could not apply the verified update.'))
      .finally(() => app.quit());
    return;
  }
  updates?.cancel();
  void assetPreviewDirectory?.then(directory => {
    const parent = path.resolve(app.getPath('temp'));
    if (path.dirname(directory) === parent && path.basename(directory).startsWith('tpv-studio-previews-')) {
      try { rmSync(directory, { recursive: true, force: true }); } catch { /* Chromium may still have a frame open. */ }
    }
  }).catch(() => {});
});
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
app.on('activate', () => { if (!quitting && BrowserWindow.getAllWindows().length === 0) createWindow(); });
