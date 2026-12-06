// Planner desktop: the planning app in a native window, with programmes kept as files on disk.
//
// The page is the same single-file app as the web version (web/standalone.html, copied to app/index.html).
// What the desktop adds:
//   - storage on disk: every programme is a JSON file in the user's app-data folder, not browser storage,
//     so size is limited by the disk, not a 5-10 MB browser quota;
//   - .planner files: Save As writes the programme to a file the planner chooses, and every change after
//     that is written to it, as Asta and MS Project users expect; Open reads .planner, P6 XER/XML and
//     MS Project XML;
//   - native menus, Open/Save dialogs, recent files, file associations and a single running instance;
//   - exports and PDFs go through a normal Save dialog.
// No account, licence or network is needed: the scheduling engine runs inside the page.
'use strict';
const { app, BrowserWindow, Menu, dialog, ipcMain, shell, session } = require('electron');
const fs = require('fs');
const path = require('path');

const isMac = process.platform === 'darwin';
// test hooks: a throwaway data folder, and exports written straight to a folder instead of through a Save dialog
if (process.env.PLANNER_USER_DATA) app.setPath('userData', process.env.PLANNER_USER_DATA);
const TEST_EXPORT_DIR = process.env.PLANNER_TEST_EXPORT_DIR || '';
const OPENABLE = ['.planner', '.json', '.xer', '.xml', '.pmxml', '.mspdi'];
let win = null;
let pendingOpen = [];            // files asked for before the page was ready to open them
let pageReady = false;           // set when the page asks for pending files, cleared when it reloads
let settings = null;

// ---------- settings and storage ----------
const dataDir = () => app.getPath('userData');
const storeDir = () => path.join(dataDir(), 'programmes');
const settingsFile = () => path.join(dataDir(), 'desktop.json');
function loadSettings() {
  try { settings = JSON.parse(fs.readFileSync(settingsFile(), 'utf8')); } catch { settings = {}; }
  settings.links = settings.links || {};          // programme id -> .planner file it saves to
  settings.recent = (settings.recent || []).filter(p => typeof p === 'string');
  return settings;
}
function saveSettings() { writeAtomic(settingsFile(), JSON.stringify(settings, null, 1)); }
function writeAtomic(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + '.' + process.pid + '.tmp';
  fs.writeFileSync(tmp, text, 'utf8');
  fs.renameSync(tmp, file);
}
const fileFor = id => path.join(storeDir(), encodeURIComponent(id) + '.json');
function readAll() {
  const out = {};
  let names = [];
  try { names = fs.readdirSync(storeDir()); } catch { return out; }
  for (const n of names) {
    if (!n.endsWith('.json')) continue;
    try { const text = fs.readFileSync(path.join(storeDir(), n), 'utf8'); const p = JSON.parse(text); if (p && p.id && Array.isArray(p.activities)) out[p.id] = text; } catch { /* a damaged file is skipped, not fatal */ }
  }
  return out;
}
function addRecent(file) {
  settings.recent = [file].concat(settings.recent.filter(f => f !== file)).slice(0, 10);
  saveSettings();
  if (isMac || process.platform === 'win32') { try { app.addRecentDocument(file); } catch { } }
  buildMenu();
}

ipcMain.on('store:readAll', e => { e.returnValue = readAll(); });
ipcMain.on('store:write', (e, id, text) => {
  try {
    writeAtomic(fileFor(id), text);
    const linked = settings.links[id];
    if (linked) writeAtomic(linked, text);   // a programme saved to a .planner file keeps that file up to date
  } catch (err) { if (win) win.webContents.send('desktop:error', `Could not save ${id}: ${err.message}`); }
});
ipcMain.on('store:remove', (e, id) => {
  try { fs.rmSync(fileFor(id), { force: true }); } catch { }
  if (settings.links[id]) { delete settings.links[id]; saveSettings(); }
});

// ---------- files the planner opens and saves ----------
function readForPage(file) {
  const bytes = fs.readFileSync(file);
  return { name: path.basename(file), path: file, bytes: new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength) };
}
function openInPage(file) {
  if (!file || !fs.existsSync(file) || !OPENABLE.includes(path.extname(file).toLowerCase())) return;
  if (!win || !pageReady) { pendingOpen.push(file); return; }
  try { win.webContents.send('open-file', readForPage(file)); addRecent(file); }
  catch (err) { dialog.showErrorBox('Could not open the file', `${file}\n\n${err.message}`); }
  if (win.isMinimized()) win.restore(); win.focus();
}
async function openDialog() {
  const r = await dialog.showOpenDialog(win, {
    title: 'Open a programme',
    defaultPath: settings.lastDir || app.getPath('documents'),
    properties: ['openFile'],
    filters: [
      { name: 'Programmes', extensions: ['planner', 'xer', 'xml', 'pmxml', 'mspdi', 'json'] },
      { name: 'Planner programme', extensions: ['planner'] },
      { name: 'Primavera P6 (XER, XML)', extensions: ['xer', 'xml', 'pmxml'] },
      { name: 'Asta Powerproject or MS Project (XML)', extensions: ['xml', 'mspdi'] },
      { name: 'All files', extensions: ['*'] },
    ],
  });
  if (r.canceled || !r.filePaths.length) return null;
  settings.lastDir = path.dirname(r.filePaths[0]); saveSettings();
  return r.filePaths[0];
}
ipcMain.handle('file:open', async () => { const f = await openDialog(); if (!f) return null; addRecent(f); return readForPage(f); });
ipcMain.handle('file:saveAs', async (e, id, name, text) => {
  const safe = String(name || id).replace(/[\\/:*?"<>|]+/g, '-').trim() || 'Programme';
  const r = await dialog.showSaveDialog(win, {
    title: 'Save programme as',
    defaultPath: settings.links[id] || path.join(settings.lastDir || app.getPath('documents'), safe + '.planner'),
    filters: [{ name: 'Planner programme', extensions: ['planner'] }],
  });
  if (r.canceled || !r.filePath) return null;
  const file = path.extname(r.filePath) ? r.filePath : r.filePath + '.planner';
  writeAtomic(file, text);
  for (const [k, v] of Object.entries(settings.links)) if (v === file && k !== id) delete settings.links[k];   // one programme per file
  settings.links[id] = file; settings.lastDir = path.dirname(file); saveSettings(); addRecent(file);
  return file;
});
ipcMain.handle('file:save', (e, id, text) => { const f = settings.links[id]; if (!f) return null; writeAtomic(f, text); return f; });
ipcMain.handle('file:link', (e, id, file) => {
  if (!file || !['.planner', '.json'].includes(path.extname(file).toLowerCase())) return false;
  for (const [k, v] of Object.entries(settings.links)) if (v === file && k !== id) delete settings.links[k];
  settings.links[id] = file; saveSettings(); return true;
});
ipcMain.handle('file:links', () => Object.assign({}, settings.links));
ipcMain.handle('file:findLinked', (e, file) => { const hit = Object.entries(settings.links).find(([, v]) => v === file); return hit && fs.existsSync(fileFor(hit[0])) ? hit[0] : null; });
ipcMain.handle('file:reveal', (e, file) => { if (file && fs.existsSync(file)) shell.showItemInFolder(file); });
ipcMain.handle('file:pending', () => {   // the page has finished starting: hand over the files it was opened with
  pageReady = true;
  const q = pendingOpen.splice(0), out = [];
  for (const f of q) { try { if (fs.existsSync(f) && OPENABLE.includes(path.extname(f).toLowerCase())) { out.push(readForPage(f)); addRecent(f); } } catch { } }
  return out;
});
ipcMain.handle('app:info', () => ({ version: app.getVersion(), platform: process.platform, dataDir: storeDir(), packaged: app.isPackaged }));

// ---------- menus ----------
const send = (cmd, arg) => { if (win) win.webContents.send('menu', cmd, arg); };
// On Windows and Linux the page handles its own shortcuts (Ctrl+Z, Ctrl+C in the grid...), so those menu items
// show the key without capturing it. On macOS the menu sees the key only when the page has not handled it.
const pageKey = isMac ? {} : { registerAccelerator: false };
function buildMenu() {
  const recent = settings && settings.recent.length
    ? settings.recent.map(f => ({ label: f.length > 70 ? '…' + f.slice(-68) : f, click: () => openInPage(f) })).concat([{ type: 'separator' }, { label: 'Clear recent', click: () => { settings.recent = []; saveSettings(); try { app.clearRecentDocuments(); } catch { } buildMenu(); } }])
    : [{ label: 'No recent files', enabled: false }];
  const template = [
    ...(isMac ? [{ role: 'appMenu' }] : []),
    { label: '&File', submenu: [
      { label: 'New programme…', accelerator: 'CmdOrCtrl+N', click: () => send('new') },
      { label: 'New from template…', click: () => send('newTemplate') },
      { label: 'Open…', accelerator: 'CmdOrCtrl+O', click: async () => { const f = await openDialog(); if (f) openInPage(f); } },
      { label: 'Open recent', submenu: recent },
      { type: 'separator' },
      { label: 'Save', accelerator: 'CmdOrCtrl+S', click: () => send('save') },
      { label: 'Save as…', accelerator: 'CmdOrCtrl+Shift+S', click: () => send('saveAs') },
      { label: 'Show the file in its folder', click: () => send('reveal') },
      { type: 'separator' },
      { label: 'Export', submenu: [
        { label: 'Primavera P6 (XER)…', click: () => send('export', 'xer') },
        { label: 'MS Project and Asta (XML)…', click: () => send('export', 'xml') },
        { label: 'All three formats (zip)…', click: () => send('export', 'bundle') },
        { label: 'Excel (CSV) as shown…', click: () => send('export', 'csv') },
        { label: 'Picture or web page…', click: () => send('export', 'pic') },
      ] },
      { label: 'PDF for issue…', accelerator: 'CmdOrCtrl+P', click: () => send('pdf') },
      { type: 'separator' },
      { label: 'All programmes', accelerator: 'CmdOrCtrl+Shift+H', click: () => send('home') },
      ...(isMac ? [] : [{ type: 'separator' }, { role: 'quit', label: 'Exit' }]),
    ] },
    { label: '&Edit', submenu: [
      { label: 'Undo', accelerator: 'CmdOrCtrl+Z', ...pageKey, click: () => send('undo') },
      { label: 'Redo', accelerator: isMac ? 'Cmd+Shift+Z' : 'Ctrl+Y', ...pageKey, click: () => send('redo') },
      { type: 'separator' },
      { role: 'cut', ...pageKey }, { role: 'copy', ...pageKey }, { role: 'paste', ...pageKey }, { role: 'selectAll', ...pageKey },
      { type: 'separator' },
      { label: 'Ask or find a command…', accelerator: 'CmdOrCtrl+K', ...pageKey, click: () => send('palette') },
    ] },
    { label: '&View', submenu: [
      { label: 'Overview', accelerator: 'CmdOrCtrl+1', click: () => send('go', 'overview') },
      { label: 'Plan', accelerator: 'CmdOrCtrl+2', click: () => send('go', 'plan') },
      { label: 'Lookahead', accelerator: 'CmdOrCtrl+3', click: () => send('go', 'look') },
      { label: 'Progress', accelerator: 'CmdOrCtrl+4', click: () => send('go', 'monitor') },
      { type: 'separator' },
      { label: 'Light or dark', click: () => send('theme') },
      { type: 'separator' },
      { role: 'resetZoom', label: 'Actual size' }, { role: 'zoomIn', label: 'Larger text' }, { role: 'zoomOut', label: 'Smaller text' },
      { type: 'separator' },
      { role: 'togglefullscreen' },
      ...(app.isPackaged ? [] : [{ type: 'separator' }, { role: 'reload' }, { role: 'toggleDevTools' }]),
    ] },
    { label: '&Programme', submenu: [
      { label: 'Site update…', click: () => send('site') },
      { label: 'Sequence of works…', click: () => send('sequence') },
      { label: 'Level to crew limits…', click: () => send('level') },
      { type: 'separator' },
      { label: 'Set baseline…', click: () => send('baseline') },
      { label: 'Issue revision…', click: () => send('revision') },
      { label: 'Compare versions…', click: () => send('compare') },
      { type: 'separator' },
      { label: 'Scheduling options…', click: () => send('schedOpts') },
      { label: 'Calendars…', click: () => send('calendars') },
    ] },
    ...(isMac ? [{ role: 'windowMenu' }] : []),
    { role: 'help', label: '&Help', submenu: [
      { label: 'How it works', click: () => send('help') },
      { label: 'Keyboard and mouse shortcuts', click: () => send('shortcuts') },
      { type: 'separator' },
      { label: 'Where programmes are kept', click: () => { fs.mkdirSync(storeDir(), { recursive: true }); shell.openPath(storeDir()); } },
      { label: 'About Planner', click: () => send('about', app.getVersion()) },
    ] },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

// ---------- window ----------
function createWindow() {
  const b = settings.bounds || {};
  win = new BrowserWindow({
    width: b.width || 1440, height: b.height || 900, x: b.x, y: b.y, minWidth: 900, minHeight: 600,
    title: 'Planner', backgroundColor: '#f5f6f8', show: false,
    icon: path.join(__dirname, 'build', 'icon.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: true },
  });
  if (settings.maximised) win.maximize();
  win.once('ready-to-show', () => win.show());
  const remember = () => { if (!win || win.isDestroyed()) return; settings.maximised = win.isMaximized(); if (!win.isMaximized() && !win.isMinimized()) settings.bounds = win.getBounds(); saveSettings(); };
  win.on('close', remember);
  win.on('closed', () => { win = null; });
  // links to the web open in the browser; the window itself never navigates away from the app
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:/i.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e, url) => { if (url !== win.webContents.getURL()) { e.preventDefault(); if (/^https?:/i.test(url)) shell.openExternal(url); } });
  win.webContents.on('did-start-loading', () => { pageReady = false; });
  win.loadFile(path.join(__dirname, 'app', 'index.html'));
}

// exports, PDFs and pictures from the page arrive as downloads: give each a proper Save dialog
function wireDownloads() {
  const kinds = { pdf: 'PDF', xer: 'Primavera P6 XER', xml: 'MS Project XML', zip: 'Zip archive', csv: 'CSV for Excel', png: 'PNG picture', html: 'Web page', json: 'JSON', planner: 'Planner programme' };
  session.defaultSession.on('will-download', (e, item) => {
    const name = item.getFilename(), ext = path.extname(name).slice(1).toLowerCase();
    if (TEST_EXPORT_DIR) { item.setSavePath(path.join(TEST_EXPORT_DIR, name)); return; }
    item.setSaveDialogOptions({ title: 'Save', defaultPath: path.join(settings.lastExportDir || settings.lastDir || app.getPath('documents'), name), filters: kinds[ext] ? [{ name: kinds[ext], extensions: [ext] }, { name: 'All files', extensions: ['*'] }] : [] });
    item.once('done', (ev, state) => { if (state === 'completed') { settings.lastExportDir = path.dirname(item.getSavePath()); saveSettings(); } });
  });
}

const fromArgs = argv => argv.slice(app.isPackaged ? 1 : 2).filter(a => !a.startsWith('-') && OPENABLE.includes(path.extname(a).toLowerCase()));

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', (e, argv) => { fromArgs(argv).forEach(openInPage); if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
  app.on('open-file', (e, file) => { e.preventDefault(); if (app.isReady() && win) openInPage(file); else pendingOpen.push(file); });   // macOS
  app.whenReady().then(() => {
    loadSettings();
    if (process.env.PLANNER_TEST_FILES) pendingOpen.push(...process.env.PLANNER_TEST_FILES.split(path.delimiter).filter(Boolean));
    pendingOpen.push(...fromArgs(process.argv));
    buildMenu(); wireDownloads(); createWindow();
    app.on('activate', () => { if (!BrowserWindow.getAllWindows().length) createWindow(); });
  });
  app.on('window-all-closed', () => { if (!isMac) app.quit(); });
}
