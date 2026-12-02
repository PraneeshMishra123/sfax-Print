// Run: node test/ui-smoke.js  -- runs renderer.js with stand-ins for the page and for the main process
const fs = require('fs'), path = require('path'), assert = require('assert');
const mkEl = (id) => { const e = { id, children: [], className: '', value: '', disabled: false, title: '', attrs: {}, tabIndex: 0, _h: {},
  classList: { toggle(c, f) { const s = new Set(e.className.split(' ').filter(Boolean)); (f === undefined ? !s.has(c) : f) ? s.add(c) : s.delete(c); e.className = [...s].join(' '); }, add(c) { this.toggle(c, true); }, remove(c) { this.toggle(c, false); }, contains(c) { return e.className.split(' ').includes(c); } },
  appendChild(c) { e.children.push(c); return c; }, setAttribute(k, v) { e.attrs[k] = v; }, querySelector(sel) { return find(e, sel); }, focus() {}, addEventListener() {} }; Object.defineProperty(e, 'textContent', { get() { return e._t || ''; }, set(v) { e._t = v; if (v === '') e.children = []; } }); return e; };
const find = (e, sel) => { for (const c of e.children) { if (sel === 'b' && c.tag === 'b') return c; const r = find(c, sel); if (r) return r; } return null; };
const els = {}; global.document = { getElementById: (id) => (els[id] = els[id] || mkEl(id)), createElement: (t) => { const e = mkEl(t); e.tag = t; return e; }, querySelectorAll: (sel) => (els.plist ? els.plist.children : []) };
const store = {}; global.localStorage = { getItem: (k) => store[k] || null, setItem: (k, v) => { store[k] = v; } };
global.window = { addEventListener() {} }; global.navigator = { onLine: true }; global.setTimeout = global.setTimeout; 
let printed = []; const PRINTERS = [
  { name: 'EPSON LX-350 ESC/P', allowed: true, level: 'verified', model: 'Epson LX-350', via: 'Recognised from the IEEE 1284 device ID', status: 'Ready', details: ['IEEE 1284 device ID: EPSON LX-350'] },
  { name: 'TVS MSP 250 Star', allowed: true, level: 'verified', model: 'TVS MSP 250', via: 'Recognised from the printer name', status: 'Offline', details: [] },
  { name: 'HP LaserJet Pro M404', allowed: false, level: 'blocked', reason: 'This is a laser, inkjet or virtual printer, not a dot matrix printer.', details: [] },
  { name: 'Generic / Text Only', allowed: false, level: 'blocked', reason: 'A generic text driver does not say which printer is attached.', details: [] }];
const items = [{ id: 'a', name: 'Rahul', code: '500016', at: Date.now(), printed: false }, { id: 'b', name: 'Rahul', code: '500016', at: Date.now() - 1e6, printed: true }];
global.sfax = { login: async () => ({ ok: true, pin: '500016', hasKey: true }), info: async () => ({ ok: true, version: '1.0.2', server: 'x' }), printers: async () => ({ ok: true, printers: PRINTERS }), inbox: async () => ({ ok: true, items }), print: async (id, p) => { printed.push([id, p]); return { ok: true }; }, logout: async () => ({ ok: true }) };
const intervals = []; global.setInterval = (f) => { intervals.push(f); return 1; }; global.clearInterval = () => {};
eval(fs.readFileSync(path.join(__dirname, '..', 'renderer.js'), 'utf8') + ';globalThis.__r={chosen:()=>chosen,draw,loadPrinters};');
const E = (id) => document.getElementById(id);
const ok = (n, c) => { console.log((c ? 'PASS ' : 'FAIL ') + n); if (!c) process.exitCode = 1; };
(async () => {
  E('pin').value = '500016'; E('pw').value = 'x'; await E('bLogin').onclick(); await new Promise(r => setTimeout(r, 50));
  const rows = E('plist').children;
  ok('all 4 printers are listed', rows.length === 4);
  ok('dot matrix printers have a green tick', rows[0].children[0].textContent === '\u2713' && rows[0].children[0].className === 'tick' && rows[1].children[0].className === 'tick');
  ok('other printers show a lock and cannot be chosen', rows[2].children[0].className === 'lock' && rows[2].className.includes('no') && !rows[2].onclick);
  ok('blocked printers explain why', /laser/i.test(rows[2].children[1].children[1].textContent));
  ok('first ready dot matrix printer is chosen automatically', __r.chosen() === 'EPSON LX-350 ESC/P' && rows[0].className.includes('sel'));
  ok('an offline printer is shown as such', rows[1].children[2].textContent === 'Offline' && rows[1].children[2].className.includes('bad'));
  ok('choice is remembered', store['sfax-printer'] === 'EPSON LX-350 ESC/P');
  ok('tabs show counts', E('t1').textContent === 'To print (1)' && E('t2').textContent === 'Printed (1)');
  const tb = E('rows').children; ok('only unprinted messages in the To print list', tb.length === 1);
  const btn = tb[0].children[4].children[0]; ok('Print button is enabled', btn.disabled === false);
  await btn.onclick(); await new Promise(r => setTimeout(r, 50)); ok('print is sent for the chosen dot matrix printer', JSON.stringify(printed) === '[["a","EPSON LX-350 ESC/P"]]');
  E('t2').onclick(); ok('Printed tab lists the finished message', E('rows').children.length === 1 && E('rows').children[0].children[3].children[0].textContent === 'PRINTED');
  PRINTERS.splice(0, 2); await E('bRef').onclick(); ok('with no dot matrix printer a clear notice shows and printing is off', /No dot matrix printer found/.test(E('note').textContent) && E('note').className.includes('on'));
  E('t1').onclick(); ok('Print button disabled when no dot matrix printer is available', E('rows').children[0].children[4].children[0].disabled === true);
})();
