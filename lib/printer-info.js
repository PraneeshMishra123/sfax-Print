// Decides whether a printer is a dot matrix (impact) printer, using three kinds of evidence:
//  1. IEEE 1284 device identification (manufacturer + model the printer reports about itself)
//  2. USB details (manufacturer, product name, vendor and product ID)
//  3. The model database in models.json (verified models and their aliases)
// Nothing here is certain: a printer that reports false details could be accepted. It is a strong check, not a guarantee.
const DB = require('./models.json');
const norm = (s) => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');

function parse1284(id) {   // "MFG:EPSON;CMD:ESCPL2;MDL:LX-350;CLS:PRINTER;" (long names MANUFACTURER, MODEL, COMMAND SET are also read)
  const o = {};
  String(id || '').split(';').forEach(p => { const i = p.indexOf(':'); if (i > 0) o[p.slice(0, i).trim().toUpperCase()] = p.slice(i + 1).trim(); });
  return { manufacturer: o.MFG || o.MANUFACTURER || '', model: o.MDL || o.MODEL || '', commands: o.CMD || o['COMMAND SET'] || '', cls: o.CLS || o.CLASS || '', description: o.DES || o.DESCRIPTION || '' };
}
function usbIds(instanceId) {   // "USB\VID_04B8&PID_0005\..." -> { vid: "04B8", pid: "0005" }
  const m = /VID_([0-9A-F]{4})&PID_([0-9A-F]{4})/i.exec(String(instanceId || ''));
  return m ? { vid: m[1].toUpperCase(), pid: m[2].toUpperCase() } : null;
}
function entries(db) {   // every name a listed model can appear under, as letters and digits only
  return db.models.map(m => ({ label: m.brand + ' ' + m.model, keys: [m.model, m.brand + ' ' + m.model, ...(m.aliases || [])].map(norm).filter(k => k.length >= 5) }));
}
const NOT_IMPACT = /(laserjet|deskjet|officejet|pixma|inkjet|ecotank|\bL\d{3,4}\b|\bHL-?L?\d{3,4}|print to pdf|\bxps\b|onenote|\bfax\b|microsoft|adobe pdf|send to|virtual|snagit)/i;
const TEXT_ONLY = /(text only|generic)/i;

function classify(p, db = DB, cfg = {}) {
  const s = parse1284(p.ieee1284);
  const sources = [];   // in order of trust
  if (s.manufacturer || s.model) sources.push(['IEEE 1284 device ID', [s.manufacturer, s.model].join(' ').trim()]);
  (p.hardwareIds || []).forEach(h => sources.push(['IEEE 1284 device ID (from Windows)', String(h)]));
  if (p.usb && (p.usb.manufacturer || p.usb.product)) sources.push(['USB details', [p.usb.manufacturer, p.usb.product].filter(Boolean).join(' ')]);
  sources.push(['printer name', [p.name, p.displayName, p.description].filter(Boolean).join(' ')]);
  if (p.driver) sources.push(['printer driver', p.driver]);
  const all = sources.map(x => x[1]).join(' | ');
  const base = { details: sources.map(x => x[0] + ': ' + x[1]).concat(p.usb && p.usb.vid ? ['USB ID: ' + p.usb.vid + ':' + p.usb.pid + (db.usbVendors[p.usb.vid] ? ' (' + db.usbVendors[p.usb.vid] + ')' : '')] : []) };
  const hasOwner = (cfg.allowedPrinters || []).some(re => new RegExp(re, 'i').test([p.name, p.displayName, p.description, p.driver].filter(Boolean).join(' | ')));
  if (hasOwner) return { ...base, allowed: true, level: 'approved', model: p.name, via: 'Approved by your administrator' };
  const list = entries(db);
  for (const [kind, text] of sources) {
    const h = norm(text), hit = list.find(e => e.keys.some(k => h.includes(k)));
    if (hit) return { ...base, allowed: true, level: 'verified', model: hit.label, via: 'Recognised from the ' + kind };
  }
  for (const f of db.families) {
    if (new RegExp(f.vendor, 'i').test(all + ' ' + (p.usb && db.usbVendors[p.usb.vid] || '')) && new RegExp(f.model, 'i').test(all))
      return { ...base, allowed: true, level: 'probable', model: f.label, via: 'Matches the ' + f.label + ' (this exact model is not in the list yet)' };
  }
  if (NOT_IMPACT.test(all)) return { ...base, allowed: false, level: 'blocked', reason: 'This is a laser, inkjet or virtual printer, not a dot matrix printer.' };
  if (TEXT_ONLY.test(p.driver || p.name || '')) return { ...base, allowed: false, level: 'blocked', reason: 'A generic text driver does not say which printer is attached. Install the printer\'s own driver, or ask the SFAX team to approve it.' };
  return { ...base, allowed: false, level: 'blocked', reason: 'Could not confirm this is a dot matrix printer.' };
}
const STATE = { 3: 'Low paper', 4: 'Out of paper', 7: 'Door open', 8: 'Paper jam', 9: 'Offline', 10: 'Needs service' };
function statusText(wp) {
  if (!wp) return '';
  if (wp.WorkOffline || wp.PrinterStatus === 7) return 'Offline';
  if (STATE[wp.DetectedErrorState]) return STATE[wp.DetectedErrorState];
  return ({ 3: 'Ready', 4: 'Printing', 5: 'Warming up', 6: 'Stopped' })[wp.PrinterStatus] || '';
}
module.exports = { parse1284, usbIds, classify, statusText, norm, DB };
