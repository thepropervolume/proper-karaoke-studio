/* This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. */
const { credentialHelperFlag } = require('./credential-stdio.cjs');

const args = process.argv.slice(process.defaultApp ? 2 : 1);
const headlessSwitches = ['--headless', '--ozone-platform=headless'];
if (args[0] === credentialHelperFlag && args.slice(1).every(arg => headlessSwitches.includes(arg))) {
  void require('./credential-helper.cjs').runCredentialHelper(require('electron'));
} else {
  require('./main.cjs');
}
