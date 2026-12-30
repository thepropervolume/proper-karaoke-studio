/* This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. */
const { credentialHelperFlag } = require('./credential-stdio.cjs');

const args = process.argv.slice(process.defaultApp ? 2 : 1);
const headlessSwitches = ['--headless', '--ozone-platform=headless'];
if (args[0] === credentialHelperFlag && args.slice(1).every(arg => headlessSwitches.includes(arg))) {
  void require('./credential-helper.cjs').runCredentialHelper(require('electron'));
} else if (args.length === 1 && /^--studio-notify=(success|error)$/.test(args[0])) {
  const { app, Notification } = require('electron');
  app.dock?.hide();
  void app.whenReady().then(() => {
    if (process.platform === 'win32') app.setAppUserModelId('com.thepropervolume.karaokestudio');
    const shown = require('./notify.cjs').notify(Notification, args[0].split('=')[1], 'CLI export');
    setTimeout(() => app.quit(), shown ? 5000 : 0);
  });
} else {
  require('./main.cjs');
}
