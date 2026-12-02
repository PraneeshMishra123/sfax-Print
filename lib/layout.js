// Builds the 3 sheets as plain fixed-width text for an impact (dot matrix) printer.
// Sheet 1: receiver (left) + sender (right), tear line, ACKNOWLEDGMENT. Sheet 2: the message. Sheet 3: blank.
const clean = (s) => String(s == null ? '' : s).replace(/\r/g, '').replace(/[\u2018\u2019]/g, "'").replace(/[\u201C\u201D]/g, '"').replace(/[^\x20-\x7E\n]/g, '?');
function wrap(text, w) {
  const out = [];
  for (const para of clean(text).split('\n')) {
    if (!para.trim()) { out.push(''); continue; }
    let line = '';
    for (const word of para.trim().split(/\s+/)) {
      let wd = word;
      while (wd.length > w) { if (line) { out.push(line); line = ''; } out.push(wd.slice(0, w)); wd = wd.slice(w); }
      if (!line) line = wd; else if ((line + ' ' + wd).length <= w) line += ' ' + wd; else { out.push(line); line = wd; }
    }
    if (line) out.push(line);
  }
  return out;
}
const center = (s, w) => ' '.repeat(Math.max(0, Math.floor((w - s.length) / 2))) + s;
const pad = (s, n) => s + ' '.repeat(Math.max(0, n - s.length));
// First-page letterhead (Trigun Robotics + IIITDM Kurnool). Edit these three lines to change the heading.
const HEADER = ['TRIGUN ROBOTIC SYSTEMS PRIVATE LIMITED KURNOOL', 'Indian institute of information technology design and manufacturing Kurnool', 'SFAX MESSAGE'];
function buildSheets(d, m, o = {}) {
  const printedAt = new Date(o.now || Date.now()), p2 = (n) => String(n).padStart(2, '0'), dateStr = p2(printedAt.getDate()) + '/' + p2(printedAt.getMonth() + 1) + '/' + printedAt.getFullYear(), timeStr = p2(printedAt.getHours()) + ':' + p2(printedAt.getMinutes()), stamp = 'Date: ' + dateStr + '  Time: ' + timeStr;
  const cols = o.cols || 76, rows = o.rows || 60, copies = Math.max(1, Math.min(9, o.messageSheets || 3)), cw = Math.floor((cols - 1) / 2), inner = cw - 4;
  const lines = (title, name, email, addr, pin) => [title, '', ...wrap(name, inner), ...wrap('Email: ' + email, inner), ...wrap(addr, inner), ...(pin ? ['', 'Post office PIN: ' + pin] : [])].flatMap(x => x === '' ? [''] : wrap(x, inner));
  const L = lines('TO (RECEIVER)', d.to, d.receiverEmail, d.toAddress, m.code), R = lines('FROM (SENDER)', m.name, d.senderEmail, d.senderAddress);
  const h = Math.max(L.length, R.length), edge = '+' + '-'.repeat(cw - 2) + '+';
  const row = (a, i) => '| ' + pad(a[i] || '', inner) + ' |';
  const top = [...HEADER.map(x => center(x, cols)), '='.repeat(cols), '', edge + ' ' + edge];   // letterhead: 5 lines (the app draws the logos over these lines)
  for (let i = 0; i < h; i++) top.push(row(L, i) + ' ' + row(R, i));
  const note = 'Do not open: message is on the next sheet.';
  top.push(edge + ' ' + edge, '', stamp + ' '.repeat(Math.max(2, cols - stamp.length - note.length)) + note);   // date + time of printing on the left, note on the right
  const sig = '_'.repeat(Math.min(26, cw - 2));
  const bottom = [('- '.repeat(cols)).slice(0, cols), '', center('ACKNOWLEDGMENT', cols), ...wrap('Sender: ' + m.name, cols), ...wrap('Receiver: ' + d.to, cols),
    stamp, ...(m.dcode ? ['', 'Collection code: *** ' + m.dcode + ' ***', ...wrap('Post office: after the receiver signs, enter this code on the SFAX website.', cols), '', ''] : ['', '', '']),   // the code sits on the tear-off slip, under ACKNOWLEDGMENT
    pad(sig, cw + 1) + sig, pad(center('Post Officer Sign', sig.length), cw + 1) + center('Receiver Sign', sig.length)];
  const fill = Math.max(1, rows - top.length - bottom.length);
  // The message goes on as many sheets as it needs. The first sheet (addresses + tear-off) and the last (blank) stay as they were.
  const per = rows - 4, pages = []; let cur = [];
  for (const line of wrap(d.message, cols)) {
    if (cur.length >= per) { pages.push(cur); cur = []; }
    if (!cur.length && line === '') continue;            // never start a sheet with an empty line
    cur.push(line);
  }
  if (cur.length || !pages.length) pages.push(cur);
  const n = pages.length;
  const msg = pages.map((p, i) => (n > 1 ? [center('Message for ' + d.to + ' - sheet ' + (i + 1) + ' of ' + n, cols), ''] : []).concat(p).join('\n'));
  const out = [[...top, ...Array(fill).fill(''), ...bottom].join('\n'), ...msg.flatMap(x => Array(copies).fill(x)), ''];   // each message sheet is printed `copies` times (default 3)
  out.headerLines = 4;                                   // letterhead lines (3 heading lines + rule); the date line below them is normal text
  return out;
}
module.exports = { buildSheets, wrap, clean, HEADER };
