// SFAX Print - main process. Keys and decrypted messages never reach the screen (renderer).
const { app, BrowserWindow, ipcMain, safeStorage, dialog, Menu } = require('electron');
const fs = require('fs'), path = require('path');
const C = require('./lib/crypto'), K = require('./lib/core'), L = require('./lib/layout'), I = require('./lib/printer-info'), W = require('./lib/win-printers');
const cfg = require('./config.json');
const cl = K.client(cfg.server, app.getVersion());
let win, pin = null, priv = null;   // priv lives in memory only while logged in

if (!app.requestSingleInstanceLock()) app.quit();
const keyPath = (p) => path.join(app.getPath('userData'), 'key-' + p + '.bin');
const logPath = () => path.join(app.getPath('userData'), 'print-log.jsonl');
function store(p, key) {   // key at rest is encrypted by the OS (Windows DPAPI), tied to this Windows user
  if (!safeStorage.isEncryptionAvailable()) throw new Error('This computer cannot protect keys (OS encryption is unavailable).');
  fs.writeFileSync(keyPath(p), safeStorage.encryptString(key), { mode: 0o600 });
}
const load = (p) => fs.existsSync(keyPath(p)) ? safeStorage.decryptString(fs.readFileSync(keyPath(p))) : null;
const h = (fn) => async (_e, ...a) => { try { return { ok: true, ...(await fn(...a)) }; } catch (e) { return { ok: false, error: e.message, status: e.status }; } };
const publicOf = (privB64) => require('crypto').createPublicKey(require('crypto').createPrivateKey({ key: Buffer.from(privB64, 'base64'), format: 'der', type: 'pkcs8' })).export({ type: 'spki', format: 'der' }).toString('base64');
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');

const logo = (f) => { try { return 'data:image/png;base64,' + fs.readFileSync(path.join(__dirname, 'assets', f)).toString('base64'); } catch (e) { return ''; } };
// Sheet 1 starts with the letterhead: Trigun logo (left), the three heading lines (centre), IIITDM logo (right), then a rule.
// The remaining lines are plain monospaced text exactly as before. If a logo file is missing, the text heading is printed instead.
function sheetHtml(sheets, i) {
  const lines = sheets[i].split('\n'), n = sheets.headerLines || 0, a = logo('trigun-logo.png'), b = logo('iiitdmk-logo.png');
  if (i !== 0 || !n || !a || !b) return '<pre>' + (esc(sheets[i]) || '&nbsp;') + '</pre>';
  const H = L.HEADER, img = (src) => '<img src="' + src + '" style="height:50pt;width:auto;display:block">';
  return '<div class="lh"><table><tr><td style="width:62pt">' + img(a) + '</td><td class="c"><div class="t1">' + esc(H[0]) + '</div><div class="t2">' + esc(H[1]) + '</div><div class="t1">' + esc(H[2]) + '</div></td><td style="width:62pt;text-align:right">' + img(b) + '</td></tr></table></div>'
    + '<pre>' + (esc(lines.slice(n).join('\n')) || '&nbsp;') + '</pre>';
}
async function printSheets(sheets, deviceName) {
  const w = new BrowserWindow({ show: false, webPreferences: { sandbox: true } });
  try {
    const html = '<meta charset="utf-8"><style>body{margin:0}pre{font:12pt/14pt "Courier New",monospace;margin:0;white-space:pre}.pg{page-break-after:always}.pg:last-child{page-break-after:auto}'
      + '.lh{height:56pt;border-bottom:2pt solid #14506e;margin:0 0 0;overflow:hidden}.lh table{width:100%;border-collapse:collapse}.lh td{vertical-align:middle;padding:2pt 0 0}.c{text-align:center;font-family:Arial,sans-serif}.t1{font-weight:700;font-size:11pt;line-height:16pt}.t2{font-size:8.5pt;line-height:14pt}</style>'
      + sheets.map((s, i) => '<div class="pg">' + sheetHtml(sheets, i) + '</div>').join('');
    await w.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html));
    await new Promise((ok, no) => w.webContents.print({ silent: true, deviceName, printBackground: true, margins: { marginType: 'none' } }, (done, why) => done ? ok() : no(new Error('Printer error: ' + why))));
  } finally { w.destroy(); }
}

ipcMain.handle('info', h(async () => ({ version: app.getVersion(), server: cfg.server })));
ipcMain.handle('exportKey', h(async (pass) => {   // move this post office's key to another computer (locked with a passphrase)
  if (!priv) throw new Error('This computer has no key yet.');
  if (!pass || pass.length < 8) throw new Error('Use a passphrase of at least 8 characters.');
  const r = await dialog.showSaveDialog(win, { defaultPath: 'sfax-key-' + pin + '.json', filters: [{ name: 'Key file', extensions: ['json'] }] });
  if (r.canceled) return { canceled: true };
  fs.writeFileSync(r.filePath, JSON.stringify(C.lock(priv, pass, { code: pin, publicKey: publicOf(priv) }), null, 2), { mode: 0o600 });
  return {};
}));
ipcMain.handle('login', h(async (p, pw, create) => { await cl.login(p, pw, create); pin = p; priv = load(p); return { pin: p, hasKey: !!priv }; }));
ipcMain.handle('setup', h(async () => {
  if (!pin) throw new Error('Please login first.');
  const keys = await K.setupKeys(cl, pin, cfg.escrowFingerprint);
  store(pin, keys.privateKey); priv = keys.privateKey;
  return { fingerprint: await C.fingerprint(keys.publicKey) };
}));
ipcMain.handle('recover', h(async (pass) => {   // use a recovery file sent by the SFAX owner
  if (!pin) throw new Error('Please login first.');
  const r = await dialog.showOpenDialog(win, { filters: [{ name: 'Recovery file', extensions: ['json'] }], properties: ['openFile'] });
  if (r.canceled) return { canceled: true };
  const o = JSON.parse(fs.readFileSync(r.filePaths[0], 'utf8'));
  if (o.code !== pin) throw new Error('This recovery file is for post office ' + o.code + ', not ' + pin + '.');
  let k; try { k = C.unlock(o, pass); } catch (e) { throw new Error('Wrong recovery passphrase.'); }
  store(pin, k); priv = k;
  return { fingerprint: await C.fingerprint(o.publicKey) };
}));
ipcMain.handle('inbox', h(async () => ({ items: await cl.inbox() })));
// Every printer on this computer, each marked as dot matrix (allowed) or not. Uses IEEE 1284 / USB details from Windows plus the model database.
async function listPrinters() {
  const raw = await win.webContents.getPrintersAsync();
  let data = null; try { data = await W.collect(); } catch (e) { data = null; }
  return W.enrich(raw, data).map((p) => ({ ...p, ...I.classify(p, I.DB, cfg) }));
}
ipcMain.handle('printers', h(async () => {
  const all = await listPrinters();
  return { printers: all.map((p) => ({ name: p.name, allowed: p.allowed, level: p.level, model: p.model || '', via: p.via || '', reason: p.reason || '', status: p.status || '', isDefault: !!p.isDefault, details: p.details })) };
}));
ipcMain.handle('print', h(async (id, printer) => {
  if (!priv) throw new Error('This computer has no key yet. Set it up first.');
  const p = (await listPrinters()).find(x => x.name === printer);
  if (!p || !p.allowed) throw new Error('Printing is only allowed on a dot matrix printer.');
  if (p.status === 'Offline') throw new Error('That printer is offline. Switch it on, check the cable, then try again.');
  const c = await cl.cipher(id), d = await K.decrypt(priv, c);   // decrypted in memory only
  await printSheets(L.buildSheets(d, { name: c.name, code: c.code, at: c.at, dcode: c.dcode }, cfg.layout), printer);
  await cl.printed(id);
  fs.appendFileSync(logPath(), JSON.stringify({ id, at: Date.now(), printer }) + '\n');   // audit log: no message content
  return {};
}));
ipcMain.handle('logout', h(async () => { pin = null; priv = null; cl.clear(); return {}; }));

app.whenReady().then(() => {
  Menu.setApplicationMenu(null);
  win = new BrowserWindow({ width: 1100, height: 760, title: 'SFAX Print', webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, devTools: !app.isPackaged } });
  win.setContentProtection(true);                 // blocks screenshots / screen capture of this window
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.loadFile(path.join(__dirname, 'renderer.html'));
  try { require('electron-updater').autoUpdater.checkForUpdatesAndNotify(); } catch (e) { /* updates need the publish settings in package.json */ }
});
app.on('window-all-closed', () => app.quit());
