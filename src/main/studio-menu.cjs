const { app, dialog, Menu, shell } = require('electron');
const path = require('node:path');
const { openDocumentationWindow } = require('./documentation-window.cjs');

function createStudioMenu(window, icon, recentProjects, showLog) {
  const notify = (id, file) => {
    if (!window.isDestroyed()) window.webContents.send('studio:menu-action', id, file);
  };
  const action = (id, label) => ({
    id, label, enabled: false,
    click: () => notify(id),
  });
  const choice = (id, label) => ({ ...action(id, label), type: 'radio' });
  const mac = process.platform === 'darwin';
  const product = 'KaraStudio';
  const showAbout = () => {
    if (window.isDestroyed()) return;
    void dialog.showMessageBox(window, {
      type: 'none', title: 'About ' + product, message: product,
      detail: 'Version ' + app.getVersion() + '\n\n© The Proper Volume',
      icon, buttons: ['OK'], defaultId: 0, cancelId: 0, noLink: true,
    });
  };
  const showPublisher = async () => {
    if (window.isDestroyed()) return;
    const { response } = await dialog.showMessageBox(window, {
      type: 'none', title: 'About The Proper Volume', message: 'The Proper Volume',
      detail: 'The Proper Volume creates KaraStudio for making karaoke tracks and KaraBooth for hosting karaoke shows.',
      buttons: ['Visit Website', 'Close'], defaultId: 1, cancelId: 1, noLink: true,
    });
    if (response === 0) await shell.openExternal('https://thepropervolume.com/');
  };
  const buildMenu = recentItems => Menu.buildFromTemplate([
    // Electron's internal name also identifies its profile and saved credentials.
    ...(mac ? [{ role: 'appMenu', label: product, submenu: [
      { label: 'About ' + product, click: showAbout },
      { type: 'separator' },
      { role: 'services' },
      { type: 'separator' },
      { role: 'hide', label: 'Hide ' + product }, { role: 'hideOthers' }, { role: 'unhide' },
      { type: 'separator' },
      { role: 'quit', label: 'Quit ' + product },
    ] }] : []),
    { label: 'File', submenu: [
      action('open', 'Open…'),
      { id: 'open-recent', label: 'Open Recent…', enabled: false, submenu: recentItems },
      action('save', 'Save'),
      action('save-as', 'Save As…'),
      action('import-url', 'Import Song from URL…'),
      { type: 'separator' },
      { id: 'export', label: 'Export As…', enabled: false, submenu: [
        action('export-mp4', 'Karaoke Video (MP4)…'),
        action('export-cdg', 'CD+G Graphics…'),
        action('export-cdg-original', 'Original CD+G…'),
        { type: 'separator' },
        action('export-lrc', 'Enhanced LRC…'),
        action('export-srt', 'SRT Subtitles…'),
        action('export-json', 'KaraStudio Lyric JSON…'),
        action('export-kit', 'TPV Kit…'),
      ] },
      { type: 'separator' },
      { role: mac ? 'close' : 'quit' },
    ] },
    { label: 'Edit', submenu: [
      action('undo-project', 'Undo Project Edit'), action('redo-project', 'Redo Project Edit'), { type: 'separator' },
      { role: 'undo', label: 'Undo Text Edit' }, { role: 'redo', label: 'Redo Text Edit' }, { type: 'separator' },
      { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' },
      { type: 'separator' },
      action('find-lyrics', 'Find and Replace Lyrics…'),
      action('preferences', 'Preferences…'),
    ] },
    { label: 'View', submenu: [
      { id: 'activity-log', label: 'Activity Log…', click: showLog },
      { type: 'separator' },
      action('appearance', 'App Appearance…'),
      { label: 'Theme', submenu: [choice('theme-day', 'Day'), choice('theme-night', 'Night')] },
      { label: 'Accent Color', submenu: [choice('accent-blue', 'Blue'), choice('accent-pink', 'Pink'), choice('accent-purple', 'Purple')] },
      action('lyrics-style', 'Project Appearance…'),
      { type: 'separator' },
      { role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' },
    ] },
    { label: 'Window', submenu: [
      { role: 'minimize' }, { label: 'Toggle Full Screen', click: () => {
        if (!window.isDestroyed()) window.setFullScreen(!window.isFullScreen());
      } },
      ...(mac ? [{ role: 'front' }] : []),
    ] },
    { label: 'Help', role: 'help', submenu: [
      { id: 'documentation', label: 'Documentation', click: () => void openDocumentationWindow(window) },
      action('keybindings', 'Keyboard Shortcuts'),
      { id: 'whats-new', label: 'What’s New', click: () => void openDocumentationWindow(window, 'whats-new') },
      { type: 'separator' },
      action('check-for-updates', 'Check for Updates'),
      { id: 'about', label: 'About', click: showAbout },
      { id: 'about-publisher', label: 'About The Proper Volume', click: () => {
        void showPublisher().catch(() => dialog.showErrorBox('The Proper Volume', 'KaraStudio could not open the website.'));
      } },
    ] },
  ]);
  let menu;
  let recentPaths;
  let lastState = {};
  const enable = (ids, value) => {
    for (const id of ids) menu.getMenuItemById(id).enabled = value;
  };
  function refresh(state = lastState) {
    lastState = state;
    const files = recentProjects.list();
    // Rebuild the native menu only when the submenu contents change.
    const changed = !recentPaths || files.length !== recentPaths.length || files.some((file, index) => file !== recentPaths[index]);
    if (changed) {
      recentPaths = files;
      const names = files.map(file => path.basename(file).replace(/(?:\.tpv)?\.json$/i, '') || path.basename(file));
      const entries = files.map((file, index) => {
        const name = names[index];
        const label = names.some((other, at) => at !== index && other === name) ? `${name} — ${path.dirname(file)}` : name;
        return { label: label.replace(/[\r\n\t]/g, ' ').replaceAll('&', '&&'), click: () => notify('open-recent', file) };
      });
      menu = buildMenu(entries.length ? [...entries, { type: 'separator' }, { label: 'Clear Recent Projects', click: () => {
        try { recentProjects.clear(); }
        catch { dialog.showErrorBox('Open Recent', 'KaraStudio could not clear the recent project history.'); }
        refresh();
      } }] : [{ label: 'No Recent Projects', enabled: false }]);
    }
    const editing = state.editing === true;
    const stems = editing && state.stems === true, lyrics = editing && state.lyrics === true, cdg = editing && state.cdg === true;
    enable(['open', 'open-recent', 'save-as', 'import-url'], editing && state.projectSwitch !== false);
    enable(['save'], state.save === true);
    enable(['undo-project'], state.undo === true);
    enable(['redo-project'], state.redo === true);
    enable(['preferences', 'appearance', 'theme-day', 'theme-night', 'accent-blue', 'accent-pink', 'accent-purple'], editing);
    enable(['keybindings', 'check-for-updates'], state.help === true);
    enable(['export'], stems || lyrics || cdg);
    enable(['export-mp4', 'export-kit'], stems);
    enable(['export-cdg', 'export-lrc', 'export-srt', 'export-json'], lyrics);
    enable(['export-cdg-original'], cdg);
    enable(['find-lyrics', 'lyrics-style'], editing);
    menu.getMenuItemById(state.theme === 'day' ? 'theme-day' : 'theme-night').checked = true;
    menu.getMenuItemById('accent-' + (['blue', 'pink', 'purple'].includes(state.accent) ? state.accent : 'blue')).checked = true;
    if (changed) Menu.setApplicationMenu(menu);
  }
  refresh();
  return refresh;
}

module.exports = { createStudioMenu };
