// Builds the single-page app (web/standalone.html) and copies it into the desktop bundle as app/index.html.
const { execFileSync } = require('child_process');
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..');
const py = process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
execFileSync(py, [path.join(root, 'web', 'build_standalone.py')], { cwd: root, stdio: 'inherit' });
fs.mkdirSync(path.join(__dirname, 'app'), { recursive: true });
fs.copyFileSync(path.join(root, 'web', 'standalone.html'), path.join(__dirname, 'app', 'index.html'));
console.log('copied web/standalone.html to desktop/app/index.html');
