// Ad-hoc integrity signature for local macOS builds only. This is not
// Developer ID signing or Apple notarization.
const { execFileSync } = require('node:child_process');
const path = require('node:path');
module.exports = async ({ electronPlatformName, appOutDir }) => {
  if (electronPlatformName !== 'darwin') return;
  execFileSync('codesign', ['--force','--deep','--sign','-',path.join(appOutDir, 'TimeScope.app')], {stdio:'inherit'});
};
