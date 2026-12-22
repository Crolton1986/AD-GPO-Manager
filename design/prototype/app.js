'use strict';
{
// Prototype on sample data. Nothing here talks to a server or to AD.
// AD names are untrusted, so the page is built with h(): strings become text
// nodes, never markup. The real UI keeps this rule.
const $ = s => document.querySelector(s);
const h = (tag, props, ...kids) => {
  const [t, ...cls] = tag.split('.'), e = document.createElement(t);
  if (cls.length) e.className = cls.join(' ');
  for (const [k, v] of Object.entries(props || {})) {
    if (v === false || v == null) continue;
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k === 'value') e.value = v;
    else if (k === 'checked') e.checked = v;
    else e.setAttribute(k, v === true ? '' : v);
  }
  e.append(...kids.flat(9).filter(k => k != null && k !== false));
  return e;
};
const btn = (label, fn, cls, props) => h('button' + (cls ? '.' + cls : ''), { type: 'button', onclick: fn, ...props }, label);
const tag = (text, kind) => h('span.tag.' + kind, null, text);
const count = (n, one, many = one + 's') => n + ' ' + (n === 1 ? one : many);

const ME = 'EXAMPLE\\admin1', DOMAIN = 'DC=example,DC=com';
const L = (name, o) => ({ name, kind: 'prod', on: true, enforced: false, ...o });
const PROD = [
  { id: 'company', name: 'Company', d: 0, links: [L('Company Baseline-20240115', { enforced: true }), L('Password Policy UI-20231004')] },
  { id: 'ws', name: 'Workstations', d: 1, links: [L('C-Workstation Security-2025'), L('CU-Web Browser-20250602')] },
  { id: 'office', name: 'Office', d: 2, links: [L('Office Lock Screen-20240820')] },
  { id: 'sales', name: 'Sales', d: 3, links: [L('Sales Desktop-20250310'), L('Mapped Drives-20250127'), L('Legacy Printers-20220511', { on: false })] },
  { id: 'teama', name: 'TeamA', d: 4, links: [L('TeamA Printers-20240903')] },
  { id: 'teamb', name: 'TeamB', d: 4, links: [L('TeamB Printers-20240903')], block: true },
  { id: 'marketing', name: 'Marketing', d: 3, links: [L('Marketing Apps-20250218')] },
  { id: 'kiosks', name: 'Kiosks', d: 2, links: [L('Kiosk Defaults-20240611')] },
  { id: 'tier0', name: 'Tier0', d: 1, links: [], denied: true },
];
const clone = x => JSON.parse(JSON.stringify(x));
const parentOf = (list, i) => { for (let j = i - 1; j >= 0; j--) if (list[j].d < list[i].d) return j; return -1; };
// Ancestors plus the chosen OU and everything below it.
const pick = id => {
  const i = PROD.findIndex(o => o.id === id), keep = new Set([i]);
  for (let p = parentOf(PROD, i); p >= 0; p = parentOf(PROD, p)) keep.add(p);
  for (let j = i + 1; j < PROD.length && PROD[j].d > PROD[i].d; j++) keep.add(j);
  return PROD.filter((o, j) => keep.has(j)).map(clone);
};
const dnOf = (list, i, base) => {
  const parts = [];
  for (let j = i; j >= 0; j = parentOf(list, j)) parts.push('OU=' + list[j].name);
  return parts.join(',') + ',' + base;
};
const day = n => { const d = new Date(); d.setDate(d.getDate() + n); return d; };
const fmt = d => new Date(d).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
// Date formats use the .NET letters PowerShell uses. Anything else but - _ . and space is refused.
const PRESETS = ['yyyyMMdd', 'yyyy-MM-dd', 'MMddyyyy', 'ddMMyyyy', 'dd-MMM-yyyy', 'yyMMdd', 'yyyy.MM'];
const DATE_PART = /yyyy|yy|MMMM|MMM|MM|dd/g;
const stampDate = (d = new Date(), f = S?.profile.dateFormat || PRESETS[0]) => f.replace(DATE_PART, k => ({ yyyy: d.getFullYear(), yy: String(d.getFullYear()).slice(2), MMMM: d.toLocaleString('en-US', { month: 'long' }), MMM: d.toLocaleString('en-US', { month: 'short' }), MM: String(d.getMonth() + 1).padStart(2, '0'), dd: String(d.getDate()).padStart(2, '0') })[k]);
const dateOk = f => /yy/.test(f) && /^[-_. ]*$/.test(f.replace(DATE_PART, ''));
const datePattern = f => f.replace(/[.]/g, '\\.').replace(DATE_PART, k => k === 'MMMM' || k === 'MMM' ? '[A-Za-z]+' : '\\d{' + k.length + '}');
// Splits an existing GPO name into prefix, name and date. It's a guess, so people can always correct it.
const parts = n => {
  const labels = Object.values(S?.profile.scope || { c: 'C', u: 'U', b: 'CU' }).sort((a, b) => b.length - a.length), pre = labels.map(x => n.match(new RegExp('^' + x.replace(/[.]/g, '\\.') + '[-_ ]'))?.[0]).find(Boolean) || '';
  const rest = n.slice(pre.length);
  for (const f of [S?.profile.dateFormat, ...PRESETS, 'yyyy']) { if (!f || !dateOk(f)) continue; const m = rest.match(new RegExp('([-_ ])' + (f === 'yyyy' ? '(19|20)\\d\\d' : datePattern(f)) + '$')); if (m && m.index) return { pre, name: rest.slice(0, m.index), sep: m[1], date: m[0].slice(1), guess: f === 'yyyy' }; }
  return { pre, name: rest, sep: '-', date: '' };
};
const plain = n => parts(n).name;
// Sample only: the real app checks which halves of the GPO are enabled instead of trusting the name.
const scopeOf = n => { const x = parts(n).pre.slice(0, -1), p = S.profile.scope; return Object.keys(p).find(k => p[k] === x) || 'both'; };

// Raise this whenever saved sample data changes in a way older sessions can't use.
const SHAPE = 1;
let S;
const seed = () => {
  const cp = (ous, src, ticket, o) => ous.forEach(u => u.links.slice().forEach(l => { if (plain(l.name) !== src || l.kind !== 'prod') return;
    u.links.splice(u.links.indexOf(l), 0, L('TEST-' + ticket + '-' + src + '-' + stampDate(day(-2)), { kind: 'copy', src: l.name, ticket, edited: true, by: ME, on: l.on, enforced: l.enforced, ...o })); l.on = false; }));
  const sales = pick('sales'), mk = pick('marketing');
  cp(sales, 'Sales Desktop', 'CHG0041822'); cp(sales, 'Mapped Drives', 'CHG0041822', { stale: true }); cp(sales, 'TeamA Printers', 'CHG0041901');
  cp(mk, 'Marketing Apps', 'CHG0041955'); cp(mk, 'Workstation Security', 'CHG0041955');
  sales.find(o => o.id === 'sales').objects = [{ type: 'Computer', name: 'SALES-TEST-01' }, { type: 'Computer', name: 'SALES-TEST-02' }];
  return {
    ws: [
      { id: 'w1', name: 'admin1 / CHG0041822', source: 'sales', by: ME, state: 'Active', built: +day(-6), ous: sales },
      { id: 'w4', name: 'admin1 / CHG0041955', source: 'marketing', by: ME, state: 'Active', built: +day(-2), ous: mk },
      { id: 'w2', name: 'admin2 / CHG0040967', source: 'marketing', by: 'EXAMPLE\\admin2', state: 'Retired', built: +day(-71), retired: +day(-20), ous: pick('marketing').map(o => ({ ...o, links: o.links.map(l => ({ ...l, on: false, was: l.on })) })) },
      { id: 'w3', name: 'admin1 / CHG0041510', source: 'kiosks', by: ME, state: 'Retired', built: +day(-34), retired: +day(-4), ous: pick('kiosks').map(o => ({ ...o, links: o.links.map(l => ({ ...l, on: false, was: l.on })) })) },
    ],
    runs: [
      { at: +day(-4), what: 'Retire', target: 'admin1 / CHG0041510', result: 'Verified', steps: ['Disabled 6 GPO links', 'Wrote the retire date to 4 OU markers', 'Read all 4 OUs back and compared: match'] },
      { at: +day(-6), what: 'Copy GPO', target: 'admin1 / CHG0041822', result: 'Verified', steps: ['Copied 2 GPOs with their permissions and WMI filters', 'Wrote CHG0041822 and a marker to each Comment', 'Linked each copy above its original', 'Turned off the original links', 'Read the GPOs and links back: match'] },
      { at: +day(-6), what: 'Build', target: 'admin1 / CHG0041822', result: 'Verified', steps: ['Created 6 OUs', 'Linked 10 production GPOs', 'Set Block Inheritance on TeamB', 'Compared effective policy with production: match'] },
      { at: +day(-7), what: 'Build', target: 'admin1 / CHG0041799', result: 'Rolled back', steps: ['Created 2 OUs', 'Linking "C-Workstation Security-2025" failed: access denied', 'Removed the 2 OUs this run created', 'Read the parent OU back: nothing left behind'] },
    ],
    profile: { version: 1, name: 'Example profile', boundary: 'OU=Test,' + DOMAIN, strategy: 'mirror', path: '{Username}', perTicket: true, gpo: 'TEST-{Ticket}-{Name}-{Date}', prodGpo: '{Scope}-{Name}-{Date}', dateFormat: 'yyyyMMdd', scope: { computer: 'C', user: 'U', both: 'CU' },
      tokens: [{ name: 'Site', type: 'fixed', value: 'HQ' }, { name: 'Team', type: 'list', value: 'Desktop, Server' }], ticket: '^CHG\\d{7}$', deny: 'OU=Tier0,OU=Company,' + DOMAIN, hold: 14, group: 'EXAMPLE\\GPO Test Admins' },
    git: { on: true, url: 'https://git.example.com/it/gpo-approvals.git', branch: 'main' },
    reviews: [{ ticket: 'CHG0041822', state: 'Approved', by: 'EXAMPLE\\admin2', items: { 'Sales Desktop': 1, 'Mapped Drives': 1 } }, { ticket: 'CHG0041955', state: 'Waiting', items: { 'Marketing Apps': 1, 'Workstation Security': 1 } }],
    drift: [{ name: 'Office Lock Screen-20240820', what: '“Screen saver timeout” is 900 seconds. The approved value is 600.', at: +day(-1) }],
    shape: SHAPE, page: 'workspaces', vals: {}, open: 'w1', sel: 'sales', build: { step: 1, source: 'sales', ticket: 'CHG0042007' },
  };
};
S = seed();
S.ws.forEach(w => w.ous.forEach(o => o.links.forEach(l => { if (l.kind === 'copy') l.rev = 1; })));

// A short fingerprint so two people can tell if their profiles match. The real app uses SHA-256.
const print = p => { const { version, ...x } = p; let n = 2166136261; const t = JSON.stringify(x, (k, v) => v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a < b ? -1 : 1)) : v); for (let i = 0; i < t.length; i++) n = Math.imul(n ^ t.charCodeAt(i), 16777619); return (n >>> 0).toString(16).padStart(8, '0'); };
S.ws.forEach(w => w.print = w.by === 'EXAMPLE\\admin2' ? '7c1e90ab' : print(S.profile));
// An imported file must have exactly the fields a profile has, with the right types.
const shapeError = x => {
  const want = S.profile;
  if (!x || typeof x !== 'object' || Array.isArray(x)) return 'This isn’t a profile.';
  const extra = Object.keys(x).find(k => !(k in want)), gone = Object.keys(want).find(k => !(k in x));
  if (extra) return 'It has a field this tool doesn’t know: ' + extra + '.';
  if (gone) return 'It’s missing a field: ' + gone + '.';
  const off = Object.keys(want).find(k => typeof x[k] !== typeof want[k] || Array.isArray(x[k]) !== Array.isArray(want[k]));
  if (off) return 'The value of ' + off + ' is the wrong type.';
  if (!['mirror', 'sibling'].includes(x.strategy)) return 'It uses a layout this tool doesn’t know.';
  if (!x.scope || ['computer', 'user', 'both'].some(k => typeof x.scope[k] !== 'string')) return 'The scope labels are wrong.';
  const names = new Set(TOKENS.map(t => t.name.toLowerCase()));
  for (const t of x.tokens) { if (!t || !/^[A-Za-z]\w{0,19}$/.test(t.name) || !Object.hasOwn(KINDS, t.type) || typeof t.value !== 'string' || names.has(t.name.toLowerCase())) return 'One of its tokens isn’t valid.';
    if (t.type !== 'ask' && !(t.type === 'list' ? items(t).length && items(t).every(safe) : safe(t.value))) return 'The value of {' + t.name + '} isn’t valid.'; names.add(t.name.toLowerCase()); }
  return '';
};
const LABELS = { name: 'Profile name', boundary: 'Test boundary', strategy: 'Layout', path: 'Area name', perTicket: 'OU for each ticket', gpo: 'Test GPO name', prodGpo: 'Production GPO name', dateFormat: 'Date format', scope: 'Scope labels', tokens: 'Custom tokens', ticket: 'Ticket format', deny: 'Never clone from', hold: 'Hold period', group: 'Admin group', version: 'Version' };
const text = v => typeof v === 'object' ? Array.isArray(v) ? v.map(t => '{' + t.name + '}' + (t.type === 'ask' ? '' : ' = ' + t.value)).join('; ') || 'None' : Object.values(v).join(', ') : String(v);
const importProfile = () => {
  let got = null; const out = h('div', { role: 'status' }), ok = btn('Load for review', () => { S.draft = got; close(); draw(); toast('Loaded. Check it, then save.'); }, 'main', { disabled: true });
  const read = t => { got = null; let x, e = ''; try { x = JSON.parse(t); e = shapeError(x); } catch { e = 'This isn’t a valid profile file.'; }
    if (!t.trim()) { out.replaceChildren(); ok.disabled = true; return; }
    if (e) out.replaceChildren(h('p.note.bad', null, e));
    else { got = x; const d = Object.keys(LABELS).filter(k => k !== 'version' && JSON.stringify(x[k]) !== JSON.stringify(S.profile[k]));
      out.replaceChildren(h('h2', null, d.length ? 'What’s different from yours' : 'This matches the profile you have'), h('ul.checks.wide2', null, d.map(k => h('li', null, h('strong', null, LABELS[k]), h('span', null, h('span.dim', null, text(S.profile[k])), ' → ', text(x[k])))))); }
    ok.disabled = !got; };
  const box = h('textarea', { id: 'ptext', rows: 5, spellcheck: 'false', oninput: e => read(e.target.value) });
  $('#dlg').replaceChildren(h('h2', null, 'Import a profile'), h('label', null, 'Profile file', h('input', { id: 'pfile', type: 'file', accept: '.json', onchange: async e => { const f = e.target.files[0]; if (!f) return; if (f.size > 1e5) { box.value = ''; out.replaceChildren(h('p.note.bad', null, 'That file is too big to be a profile.')); got = null; ok.disabled = true; return; } box.value = await f.text(); read(box.value); } })),
    h('label', null, 'Or paste it here', box), out, h('div.row', null, btn('Cancel', close), ok));
  $('#dlg').showModal();
};
const exportProfile = () => {
  const t = JSON.stringify(S.profile, null, 2);
  $('#dlg').replaceChildren(h('h2', null, 'Export this profile'), h('p', null, 'Send this to your team to import. The real app saves it as a file.'), h('label', null, 'Profile', h('textarea', { id: 'pout', rows: 12, readonly: true, value: t })),
    h('p.small', null, 'Fingerprint: ', h('code', null, print(S.profile))), h('div.row', null, btn('Close', close), btn('Copy', () => navigator.clipboard.writeText(t).then(() => toast('Copied.'), () => { $('#pout').select(); toast('Press Ctrl+C to copy.'); }), 'main')));
  $('#dlg').showModal();
};

const ws = () => S.ws.find(w => w.id === S.open);
const base = w => { if (w.base) return w.base; const [a, t] = w.name.split(' / '); return (t ? 'OU=' + t + ',' : '') + 'OU=' + a + ',' + S.profile.boundary; };
const ticketOk = t => { try { return new RegExp(S.profile.ticket).test(t); } catch { return false; } };
const holdLeft = w => Math.max(0, S.profile.hold - Math.floor((Date.now() - w.retired) / 864e5));
const objects = w => w.ous.flatMap(o => (o.objects || []).map(x => ({ ...x, ou: o.name })));
const log = (what, target, steps, result = 'Verified') => S.runs.unshift({ at: Date.now(), what, target, result, steps });

let timer;
const toast = t => { $('#toast').textContent = t; clearTimeout(timer); timer = setTimeout(() => $('#toast').textContent = '', 5000); };
const go = (page, extra) => { Object.assign(S, extra, { page }); draw(); $('#main').scrollTop = 0; $('#main').focus(); };
const close = () => $('#dlg').close();

// Every write goes through this: exact changes, warnings, then approve.
const approve = ({ title, changes, warn = [], typed, label = 'Approve and run', kill, fields, valid = () => true, run }) => {
  const box = typed && h('input', { id: 'typed', autocomplete: 'off', oninput: check });
  const yes = btn(label, () => { close(); run(); draw(); }, kill ? 'kill' : 'main');
  const list = h('div');
  const val = x => typeof x === 'function' ? x() : x;
  function check() {
    list.replaceChildren(h('h2', null, 'What will change'), h('ul.checks', null, val(changes).map(([k, v]) => h('li', null, h('strong', null, k), h('span', null, v)))),
      ...val(warn).map(([kind, t]) => h('p.note.' + kind, null, t)));
    yes.disabled = !valid() || (typed && box.value !== typed);
  }
  const f = fields && fields(check);
  check();
  $('#dlg').replaceChildren(h('h2', null, title), f || '', list,
    typed ? h('label', { for: 'typed' }, 'Type the workspace name to confirm', h('small', null, typed), box) : '',
    h('div.row', null, btn('Cancel', close), yes));
  $('#dlg').showModal();
};

const tree = (ous, opt = {}) => h('ul.tree', null, ous.map(o => {
  const pad = 'padding-left:' + (8 + o.d * 18) + 'px';
  const inner = [h('span', null, o.name), o.block && tag('Blocks inheritance', 'off'), o.denied && opt.pick && tag('Not allowed', 'bad'),
    h('span.n', null, o.objects?.length ? count(o.objects.length, 'computer') + ', ' : '', count(o.links.length, 'link'))];
  const el = opt.pick ? h('button', { type: 'button', 'aria-pressed': String(o.id === opt.sel), disabled: o.denied, onclick: () => opt.pick(o.id) }, inner)
    : h('div.line.row', null, inner);
  el.style.cssText = pad;
  const names = opt.names && o.links.length > 0 && h('div.gpos', null, o.links.map(l => h('div' + (l.on ? '' : '.offlink') + '.' + l.kind, null, l.name + (l.on ? '' : ' (off)'))));
  if (names) names.style.paddingLeft = 22 + o.d * 18 + 'px';
  return h('li', null, el, names);
}));

const state = w => w.state === 'Active' ? tag('Active', 'test')
  : holdLeft(w) ? tag('Retired, ' + count(holdLeft(w), 'day') + ' left', 'off') : tag('Ready to purge', 'prod');
const table = (heads, rows) => h('table.stack', null, h('thead', null, h('tr', null, heads.map(x => h('th', null, x)))),
  h('tbody', null, rows.map(r => h('tr', null, r.map((c, i) => h('td', { 'data-l': heads[i] }, h('div', null, c)))))));
const link = (text, fn) => h('a.link', { href: '#', onclick: e => { e.preventDefault(); fn(); } }, text);

// A change is one ticket and every GPO copy made for it, wherever they're linked.
const active = () => S.ws.filter(w => w.state === 'Active');
const places = (test, list = S.ws) => list.flatMap(w => w.ous.flatMap(o => o.links.filter(test).map(l => ({ w, o, l }))));
// The one place tokens are defined. Built-ins get their value from the app; custom ones from the profile.
const TOKENS = [
  { name: 'Ticket', from: 'Typed when you build or copy', use: ['path', 'gpo', 'prodGpo'] },
  { name: 'Name', from: 'Set on each GPO. Starts as the original’s name without its prefix and date', use: ['gpo', 'prodGpo'] },
  { name: 'Date', from: 'Today, in the date format set above', use: ['path', 'gpo', 'prodGpo'] },
  { name: 'Scope', from: 'Which halves of the GPO are enabled, using the labels set above', use: ['gpo', 'prodGpo'] },
  { name: 'Username', from: 'The admin account that’s signed in', use: ['path', 'gpo', 'prodGpo'] },
  { name: 'SourceOU', from: 'The production OU you build from', use: ['path'] },
];
const KINDS = { fixed: 'Always the same text', list: 'Pick from a list each time', ask: 'Type it each time' };
const items = t => t.value.split(',').map(x => x.trim()).filter(Boolean);
const safe = v => /^[\w .-]+$/.test(v) && v.trim() === v;
const custom = (k, p = S.profile) => p.tokens.find(t => t.name === k);
const tokenValue = (k, c = {}, p = S.profile) => {
  const t = custom(k, p);
  if (t) return t.type === 'fixed' ? t.value : (c.vals || S.vals)[k] || (t.type === 'list' ? items(t)[0] : c.sample ? 'typed text' : '(' + k + ')');
  return { Ticket: c.ticket || '(ticket)', Name: c.name ?? (c.src && plain(c.src)), Date: stampDate(new Date(), p.dateFormat), Scope: p.scope[c.src ? scopeOf(c.src) : 'both'], Username: 'admin1', SourceOU: c.ou }[k];
};
const expand = (t, c, p) => t.replace(/\{(\w+)\}/g, (m, k) => tokenValue(k, c, p) ?? m);
// The profile owns both name formats. A GPO only stores what goes in the variables.
const vars = l => ({ src: l.src, ticket: l.ticket, short: l.short ?? plain(l.src), vals: { ...l.vals } });
const build = (pattern, v) => expand(pattern, { src: v.src, ticket: v.ticket, name: v.short, vals: v.vals });
const prodName = l => build(S.profile.prodGpo, vars(l));
const gpoVars = () => asked(S.profile.gpo + S.profile.prodGpo);
const varsOk = v => nameOk(v.short) && gpoVars().every(x => x.type === 'list' || safe(v.vals[x.name] || ''));
const nameOk = n => n.trim() === n && n.length > 0 && !/[\\/:*?"<>|{}]/.test(n);
const nameNote = src => parts(src).guess && '“' + parts(src).date + '” was read as a date. If it’s part of the name, add it back.';
// Custom tokens a pattern needs from the person right now.
const asked = t => [...new Set([...t.matchAll(/\{(\w+)\}/g)].map(m => m[1]))].map(k => custom(k)).filter(x => x && x.type !== 'fixed');
const askedOk = t => asked(t).every(x => x.type === 'list' || safe(S.vals[x.name] || ''));
const askFields = (t, then) => asked(t).map(x => h('label', null, x.name, h('small', null, 'Used in the name'), x.type === 'list'
  ? h('select', { id: 'v-' + x.name, onchange: e => { S.vals[x.name] = e.target.value; then(); } }, items(x).map(v => h('option', { value: v, selected: S.vals[x.name] === v }, v)))
  : h('input', { id: 'v-' + x.name, value: S.vals[x.name] || '', autocomplete: 'off', oninput: e => { S.vals[x.name] = e.target.value.trim(); then(); } })));
const copyName = (v, t) => build(S.profile.gpo, { ...v, ticket: t });
const taken = n => places(l => l.name === n).length || S.ws.some(w => w.loose?.some(x => x.name === n));
const clash = (v, t) => taken(copyName(v, t)) || places(l => l.src === v.src && l.ticket === t).length;
const usesCopy = ({ l }) => l.on;
// The original and any other ticket's copy of the same GPO on this OU.
const rivals = ({ o, l }) => o.links.filter(x => x !== l && (x.src === l.src || (x.kind === 'prod' && x.name === l.src)));
const inUse = p => { const on = p.o.links.filter(x => x.on && (x === p.l || rivals(p).includes(x))); return on.length ? on.map(x => x === p.l ? tag('This copy', 'test') : x.kind === 'copy' ? tag('Copy from ' + x.ticket, 'off') : tag('Original', 'prod')) : tag('Neither', 'off'); };

const nameFields = (v, then) => h('fieldset.names', null, h('legend', null, v.src),
  h('label', null, 'Name', h('small', null, nameNote(v.src) || 'What {Name} means for this GPO'), h('input', { 'data-n': 'short', value: v.short, autocomplete: 'off', oninput: e => { v.short = e.target.value; then(); } })),
  gpoVars().map(x => { if (x.type === 'list') v.vals[x.name] ||= items(x)[0]; const set = e => { v.vals[x.name] = e.target.value; then(); };
    return h('label', null, x.name, h('small', null, 'What {' + x.name + '} means for this GPO'), x.type === 'list' ? h('select', { 'data-n': x.name, onchange: set }, items(x).map(o => h('option', { value: o, selected: v.vals[x.name] === o }, o))) : h('input', { 'data-n': x.name, value: v.vals[x.name] || '', autocomplete: 'off', oninput: set })); }));
const renamePlan = (l, w) => { const v = vars(l);
  approve({ title: 'Name for this GPO', label: 'Approve and save', valid: () => varsOk(v) && nameOk(prodName(v)), fields: ck => nameFields(v, ck),
    changes: () => [['Schema', S.profile.prodGpo + ' (from the profile)'], ['Now', l.name + ' (stays as it is)'], ['Later', prodName(v) + ' when it’s ready for production'], ['Save', 'The name on the copy’s marker, so other admins see it']],
    run: () => { each(l.name, x => { x.short = v.short; x.vals = v.vals; }); log('Set name', w.name, ['Saved the name for "' + l.name + '"', 'Read the marker back: match']); toast('Saved and verified.'); } }); };
const copyGpos = (w, start = []) => {
  const chosen = new Map(), pickIt = n => chosen.set(n, vars({ src: n })), names = [...new Set(places(l => l.kind === 'prod', [w]).map(p => p.l.name))];
  let t = (w.name.split(' / ')[1]) || '';
  start.forEach(pickIt);
  const at = n => places(l => l.kind === 'prod' && l.name === n, [w]), cn = n => copyName(chosen.get(n), t), pn = n => prodName({ ...chosen.get(n), ticket: t });
  const uniq = f => new Set([...chosen.keys()].map(f)).size === chosen.size;
  const details = h('div'), rows = ck => details.replaceChildren(...[...chosen.values()].map(c => nameFields(c, ck)));
  approve({ title: 'Make test copies', label: 'Approve and copy',
    valid: () => chosen.size && ticketOk(t) && uniq(cn) && uniq(pn) && ![...chosen.keys()].some(n => !varsOk(chosen.get(n)) || clash(chosen.get(n), t) || !nameOk(cn(n)) || !nameOk(pn(n))),
    fields: ck => h('div', null,
      h('label', null, 'Ticket', h('small', null, 'Copies with the same ticket are tracked as one change'), h('input', { id: 'cticket', value: t, autocomplete: 'off', oninput: e => { t = e.target.value.trim(); ck(); } })),
      h('fieldset', null, h('legend', null, 'GPOs to copy'), names.map(n => h('label.tick', null, h('input', { type: 'checkbox', checked: chosen.has(n), onchange: e => { e.target.checked ? pickIt(n) : chosen.delete(n); rows(ck); ck(); } }), h('span', null, n, h('small', null, 'On ' + at(n).map(p => p.o.name).join(', ')))))), (rows(ck), details)),
    changes: () => chosen.size ? [...[...chosen.keys()].flatMap(n => [['Create', cn(n)], ['Later', pn(n) + ' when it’s ready for production']]), ['Link', 'Each copy just above its original'], ['Turn off', 'The original’s link on these test OUs. Production isn’t touched.']] : [['Nothing', 'Pick at least one GPO']],
    warn: () => [!uniq(cn) && ['bad', 'Two of these copies would get the same test name.'], !uniq(pn) && ['bad', 'Two of these GPOs would get the same production name.']].filter(Boolean).concat([...chosen.keys()].flatMap(n => {
      const others = places(l => l.kind === 'copy' && l.src === n && l.ticket !== t), here = others.filter(p => p.w === w), away = others.filter(p => p.w !== w);
      return [clash(chosen.get(n), t) && ['bad', 'A copy of “' + n + '” for this ticket already exists. Use another ticket or edit the existing copy.'],
        here.length && ['prod', here[0].l.ticket + ' already has a copy of “' + n + '” in this workspace. The new copy starts off so the two don’t mix. Switch between them on the GPOs screen, or turn both on and the higher link wins. To run them at the same time, build a separate workspace.'],
        away.length && ['note', '“' + n + '” is also being changed in ' + away[0].l.ticket + ' (' + away[0].w.name + '). Whoever goes second will need to merge.']].filter(Boolean); })),
    run: () => {
      const made = new Map([...chosen.keys()].map(n => [n, cn(n)]));
      for (const [n, c] of chosen) for (const { o, l } of at(n)) { o.links.splice(o.links.indexOf(l), 0, L(made.get(n), { kind: 'copy', src: n, short: c.short, vals: c.vals, rev: 1, ticket: t, by: ME, on: l.on && !o.links.some(x => x.src === n && x.on), enforced: l.enforced })); if (!o.links.some(x => x.src === n && x.on)) continue; l.on = false; }
      log('Copy GPO', w.name, ['Copied ' + count(chosen.size, 'GPO') + ' with permissions and WMI filters', 'Wrote ' + t + ' and a marker to each Comment', 'Linked the copies and turned off the original links', 'Read the GPOs and links back: match']);
      toast(count(chosen.size, 'copy', 'copies') + ' made and verified. Edit in GPMC.'); } });
};

// Flip test OUs between a copy and the original, to see what one change does.
const switchTo = (list, copy, label) => approve({ title: 'Use ' + (copy ? 'the test copy' : 'the original') + ': ' + label, label: 'Approve and switch',
  changes: list.flatMap(p => { const all = [p.l, ...rivals(p)], want = x => copy ? x === p.l : x.kind === 'prod'; return all.filter(x => x.on !== want(x)).map(x => [want(x) ? 'Turn on' : 'Turn off', x.name + ' on ' + p.o.name]); }),
  warn: [['note', 'Test computers in these OUs pick this up at the next policy refresh. Nothing is deleted.']],
  run: () => { list.forEach(p => { p.l.on = copy; rivals(p).forEach(x => { x.on = !copy && x.kind === 'prod'; }); }); log('Switch GPO', label, ['Changed ' + count(list.length, 'link pair'), 'Read the links back: match']); toast('Switched and verified.'); } });

// Sample settings: side, area, setting, value when copied, production now, test copy.
const SETTINGS = {
  'Sales Desktop': [['Computer', 'Security options', 'Machine inactivity limit', '900 seconds', '900 seconds', '600 seconds'], ['User', 'Desktop', 'Remove Recycle Bin icon', 'Enabled', 'Enabled', null], ['User', 'Personalization', 'Prevent changing desktop background', null, null, 'Enabled'], ['User', 'Personalization', 'Screen saver timeout', '600 seconds', '600 seconds', '600 seconds'], ['User', 'Start menu', 'Remove Run menu', 'Enabled', 'Enabled', 'Enabled']],
  'Mapped Drives': [['User', 'Drive maps', 'Drive S:', '\\\\files01\\sales', '\\\\files02\\sales', '\\\\files01\\sales'], ['User', 'Drive maps', 'Drive T:', null, null, '\\\\files02\\templates'], ['User', 'Drive maps', 'Drive H:', '\\\\files01\\home', '\\\\files01\\home', '\\\\files01\\home']],
};
const settings = l => [...(SETTINGS[plain(l.src)] || [['Computer', 'Administrative templates', 'Sample setting A', 'Enabled', 'Enabled', 'Disabled'], ['User', 'Administrative templates', 'Sample setting B', 'Enabled', 'Enabled', 'Enabled']]),
  ['Scope', 'Security filtering', 'Applies to', 'Authenticated Users', 'Authenticated Users', 'Authenticated Users'], ['Scope', 'WMI filter', 'Filter', 'None', 'None', 'None']].map(x => l.edited ? x : [...x.slice(0, 3), x[4], x[4], x[4]]);
const verdict = ([, , , was, now, test]) => now === test ? (was === test ? 'Same' : 'Same change in both') : was === now ? (now == null ? 'You added' : test == null ? 'You removed' : 'You changed') : was === test ? 'Production changed' : 'Both changed';
const findCopy = () => places(l => l.kind === 'copy' && l.name === S.gpo, active())[0];
const prodPlaces = l => PROD.flatMap((o, i) => o.links.map((x, k) => ({ dn: dnOf(PROD, i, DOMAIN), x, k }))).filter(p => p.x.name === l.src);
const each = (name, fn) => S.ws.forEach(w => [...w.ous.flatMap(o => o.links), ...(w.loose || [])].filter(l => l.name === name).forEach(fn));

// Sample: pretend the person changed something in GPMC, so its content no longer matches a review.
const editGpo = l => { each(l.name, x => { x.rev = (x.rev || 1) + 1; x.edited = true; }); draw(); toast('The real app opens the Group Policy editor. Pretend you just changed a setting.'); };
const review = t => S.reviews.find(x => x.ticket === t);
// What the approval covers is the content, so any later edit cancels it.
const approval = l => { const v = review(l.ticket), key = plain(l.src); return !v || !(key in v.items) ? 'Not submitted' : v.items[key] !== l.rev ? 'Changed since submitted' : v.state === 'Approved' ? 'Approved' : 'Waiting for approval'; };
const approvalTag = x => tag(x, x === 'Approved' ? 'test' : x === 'Waiting for approval' ? 'off' : 'prod');
const ticketCopies = t => [...new Map(places(l => l.kind === 'copy' && l.ticket === t && !l.ready, active()).map(p => [p.l.name, p.l])).values()];
const submit = t => { const ls = ticketCopies(t);
  approve({ title: 'Submit ' + t + ' for review', label: 'Approve and submit',
    changes: [['Push', count(ls.length, 'GPO') + ' to the branch change/' + t], ...ls.map(l => [plain(l.src), 'XML report for reviewers, and a full backup']), ['Check', 'No saved passwords found in these GPOs'], ['Next', 'Open the pull request in your Git service. Someone else approves it there.']],
    warn: [['note', 'Anyone who can read the repo can read these settings.']],
    run: () => { S.reviews = S.reviews.filter(x => x.ticket !== t); S.reviews.unshift({ ticket: t, state: 'Waiting', items: Object.fromEntries(ls.map(l => [plain(l.src), l.rev])) }); log('Submit for review', t, ['Exported ' + count(ls.length, 'GPO'), 'Checked for saved passwords: none', 'Pushed change/' + t, 'Read the branch back: match']); toast('Pushed. Now open the pull request.'); } }); };

const views = {
  approvals: () => {
    const g = S.git;
    if (!g.on) {
      let url = g.url, priv = false; const err = h('p.small', { role: 'status' });
      const yes = btn('Connect', () => approve({ title: 'Connect approvals', changes: [['Repo', url], ['From now on', 'Get ready needs an approved pull request'], ['Profile', 'Comes from the repo, and changes need a pull request too']], run: () => { Object.assign(g, { on: true, url }); S.draft = null; log('Connect Git', url, ['Checked that the repo isn’t public', 'Read the main branch']); toast('Connected.'); } }), 'main');
      const check = () => { const ok = /^(https:\/\/|ssh:\/\/|git@)[\w.@:\/~-]+$/.test(url); err.textContent = ok ? '' : 'Use an https:// or SSH address.'; yes.disabled = !ok || !priv; };
      check();
      return [h('h1', null, 'Approvals'), h('p', null, 'Optional. Connect a Git repo, and every GPO needs an approved pull request before it can be made ready for production. It works with GitHub, Azure DevOps, GitLab or any other Git server.'),
        h('div.half', null, h('div', null, h('label', null, 'Repo address', h('input', { id: 'giturl', value: url, autocomplete: 'off', oninput: e => { url = e.target.value.trim(); check(); } })),
          h('label.tick', null, h('input', { type: 'checkbox', id: 'priv', onchange: e => { priv = e.target.checked; check(); } }), h('span', null, 'This repo is private and only for GPOs')), err, yes),
          h('div.pane', null, h('h2', null, 'Set this up in your Git service first'), h('ul', null, ['A private repo, separate from everything else', 'A rule on main that blocks direct pushes', 'At least one approval, from someone other than the author', 'Approvals reset when new commits are pushed'].map(x => h('li', null, x)))))];
    }
    const tickets = [...new Set(places(l => l.kind === 'copy' && !l.ready, active()).map(p => p.l.ticket))].sort();
    return [h('div.head', null, h('div', null, h('h1', null, 'Approvals'), h('p.dim', null, 'Connected to ', h('code', null, g.url), ', branch ' + g.branch + '.')),
        h('div.row', null, btn('Check for updates', () => toast('Up to date with ' + g.branch + '.')), btn('Disconnect', () => approve({ title: 'Disconnect approvals', kill: true, label: 'Disconnect', changes: [['Get ready', 'Stops needing an approved pull request'], ['Repo', 'Not changed'], ['Profile', 'You keep the current one']], run: () => { g.on = false; S.profRev = null; log('Disconnect Git', g.url, ['Approvals turned off on this machine']); } })))),
      h('h2', null, 'Pull requests'), (tickets.length || S.profRev) ? table(['Change', 'What’s in it', 'Status', ''], [
        ...(S.profRev ? [[h('strong', null, 'Profile'), 'Fingerprint ' + print(S.profRev), approvalTag('Waiting for approval'), btn('Sample: approve and merge', () => { if (JSON.stringify(S.draft) === JSON.stringify(S.profile)) S.draft = null; S.profile = S.profRev; S.profRev = null; S.build.step = 1; draw(); toast('Merged. The app pulled the new profile.'); })]] : []),
        ...tickets.map(t => { const ls = ticketCopies(t), st = ls.map(approval), v = review(t), stale = st.some(x => x === 'Not submitted' || x === 'Changed since submitted');
          return [h('strong', null, t), ls.map((l, i) => h('div.row', null, plain(l.src), approvalTag(st[i]))), v ? v.state === 'Approved' ? stale ? tag('Needs another review', 'prod') : tag('Merged', 'test') : tag('Open', 'off') : tag('No pull request', 'off'),
            h('div.row', null, stale && btn(v ? 'Submit again' : 'Submit for review', () => submit(t), 'main'), v && v.state !== 'Approved' && !stale && btn('Sample: approve and merge', () => { v.state = 'Approved'; v.by = 'EXAMPLE\\admin2'; draw(); toast('Pretend a teammate approved it in your Git service.'); }))]; })])
        : h('p.note', null, 'Nothing to review.'),
      h('h2', null, 'Production changes nobody approved'), S.drift.length ? [h('p.dim', null, 'These don’t match the approved version in the repo. The app only reports this. Fix it in GPMC, or submit the change so it gets reviewed.'),
        table(['GPO', 'What’s different', 'Noticed', ''], S.drift.map(d => [h('strong', null, d.name), d.what, fmt(d.at), btn('Submit for review', () => approve({ title: 'Submit the production version', changes: [['Push', d.name + ' as it is now, for review'], ['Production', 'Not changed']], run: () => { S.drift = S.drift.filter(x => x !== d); log('Submit for review', d.name, ['Exported the production GPO', 'Pushed it for review']); toast('Pushed for review.'); } }))]))] : h('p.note', null, 'Every production GPO matches what was approved.')];
  },

  compare: () => {
    const p = findCopy(); if (!p) return views.gpos();
    const { l } = p, rows = settings(l), diff = rows.filter(x => !verdict(x).startsWith('Same')), side = S.cmp === 'full';
    const show = v => v == null ? h('span.dim', null, 'Not set') : v;
    const report = (title, col, kind) => h('div.pane.' + kind, null, h('h2', null, title), ['Computer', 'User', 'Scope'].map(sd => { const r = rows.filter(x => x[0] === sd && x[col] != null);
      return [h('h3', null, { Computer: 'Computer Configuration', User: 'User Configuration', Scope: 'Scope' }[sd]), r.length ? h('table', null, h('tbody', null, r.map(x => h('tr' + (x[4] !== x[5] ? '.hit' : ''), null, h('td', null, x[2], h('div.small.dim', null, x[1])), h('td', null, x[col]))))) : h('p.small.dim', null, 'No settings defined')]; }));
    return [h('div.head', null, h('div', null, h('h1', null, 'Compare'), h('p', null, h('strong', null, l.name), h('span.dim', null, ' against '), h('strong', null, l.src))),
        h('div.row', null, btn('Back to GPOs', () => go('gpos')), btn(l.ready ? 'Handoff steps' : 'Get ready for production', () => go('ready', { gpo: l.name }), 'main'))),
      l.stale && h('p.note.prod', null, 'Production was edited after this copy was made. Check the “Production changed” rows before you promote.'),
      h('div.row.views', null, btn('Differences (' + diff.length + ')', () => { S.cmp = ''; draw(); }, '', { 'aria-pressed': String(!side) }), btn('Full reports', () => { S.cmp = 'full'; draw(); }, '', { 'aria-pressed': String(side) }), btn('Save HTML reports', () => toast('The real app saves both reports to a folder you pick.'))),
      side ? [h('p.small.dim', null, 'Highlighted rows differ. The real app shows the same HTML report GPMC does.'), h('div.half', null, report('Production now', 4, 'prod'), report('Test copy', 5, 'test'))]
        : diff.length ? table(['Setting', 'When copied', 'Production now', 'Test copy', 'What happened'], diff.map(x => [[h('strong', null, x[2]), h('div.small.dim', null, x[0] + ' › ' + x[1])], show(x[3]), show(x[4]), show(x[5]), tag(verdict(x), verdict(x).startsWith('You') ? 'test' : verdict(x) === 'Both changed' ? 'bad' : 'prod')]))
        : h('p.note', null, 'Every setting matches production. Edit the copy in GPMC, then compare again.'),
      !side && h('p.small.dim', null, count(rows.length - diff.length, 'setting') + ' match, including security filtering and the WMI filter.')];
  },

  ready: () => {
    const p = findCopy(); if (!p) return views.gpos();
    const { l, w } = p, at = prodPlaces(l);
    if (l.ready) {
      const steps = ['In GPMC, link “' + l.name + '” to the production OUs below, at the position shown.', 'Turn off the link to “' + l.src + '” on the same OUs. Don’t delete it yet.', 'Run gpupdate on a computer in one of those OUs and check the result with gpresult.', 'Watch it for as long as your change process asks. To back out, turn the old link on and the new one off.', 'Remove the old GPO later, under its own change.'];
      const text = l.ticket + '\n' + steps.map((x, i) => i + 1 + '. ' + x).join('\n') + '\n' + at.map(a => a.dn + ' (position ' + (a.k + 1) + (a.x.enforced ? ', enforced' : '') + ')').join('\n');
      return [h('div.head', null, h('div', null, h('h1', null, 'Ready for production'), h('p', null, h('strong', null, l.name))), btn('Back to GPOs', () => go('gpos'))),
        h('p.note', null, 'This tool won’t link it to production, edit it or delete it. From here it’s treated as a production GPO.'),
        h('h2', null, 'What to do in GPMC'), h('ol', null, steps.map(x => h('li', null, x))),
        h('h2', null, 'Where the current one is linked'), table(['Production OU', 'Position', 'State'], at.map(a => [h('span.dn', null, a.dn), String(a.k + 1), [a.x.on ? 'On' : 'Off', a.x.enforced && ', enforced']])),
        h('div.row.views', null, btn('Copy these steps', () => navigator.clipboard.writeText(text).then(() => toast('Copied.'), () => toast('Your browser blocked the copy.')), 'main'),
          btn('Back to testing', () => approve({ title: 'Put it back in testing', changes: [['Rename', l.name + ' to ' + l.testName], ['Marker', 'Back to test copy']], warn: [['note', 'Only possible while it isn’t linked in production.']], run: () => { const n = l.name, t = l.testName; each(n, x => { x.name = t; delete x.ready; }); S.gpo = t; log('Back to testing', w.name, ['Renamed "' + n + '" to "' + t + '"', 'Read the GPO back: match']); } })))];
    }
    let seen = false; const c = vars(l); let ack = !l.stale;
    const out = h('div'), signed = !S.git.on || approval(l) === 'Approved', yes = btn('Review and make ready', () => { const old = l.name, name = target(); approve({ title: 'Make ready for production', label: 'Approve and rename',
      changes: [['Back up', old], ['Rename', old + ' to ' + name], ['Comment', l.ticket + ', replaces ' + l.src], ['Links', 'Not changed, in test or production']],
      run: () => { each(old, x => { x.testName = old; x.name = name; x.short = c.short; x.vals = c.vals; x.ready = Date.now(); }); S.gpo = name; log('Make ready', w.name, ['Backed up the GPO', 'Renamed "' + old + '" to "' + name + '"', 'Marked it as handed over', 'Read the GPO back: match']); toast('Renamed and verified.'); } }); }, 'main');
    const target = () => prodName(c);
    const show = () => { const n = target(), used = !!taken(n) || PROD.some(o => o.links.some(x => x.name === n)), clean = nameOk(n) && varsOk(c);
      out.replaceChildren(h('div.pane.test', null, h('p.small', null, 'Test name'), h('p.dn', null, l.name), h('p.small', null, 'Production name'), h('p.dn.big', null, n), h('p.small', null, 'The date is today, the day it’s made ready.')),
        h('ul.checks', null, [[!used, used ? 'A GPO with this name already exists. Change the name for this one.' : 'No other GPO has this name'], [clean, clean ? 'The name follows the profile’s schema' : 'The name is empty or has a character that isn’t allowed'], [true, 'Security filtering and WMI filter match the original'], [true, 'The AD and SYSVOL versions match'], [seen, 'You reviewed the differences'], ...(S.git.on ? [[signed, signed ? 'Pull request approved by ' + review(l.ticket).by + ', and nothing changed since' : 'Pull request: ' + approval(l).toLowerCase()]] : []), [ack, l.stale ? 'Production changed after you copied it' : 'Production hasn’t changed since you copied it']].map(([ok, t]) => h('li', null, h('span', null, tag(ok ? 'Pass' : 'To do', ok ? 'test' : 'prod')), h('span', null, t)))));
      yes.disabled = used || !clean || !seen || !ack || !signed; };
    show();
    return [h('h1', null, 'Get ready for production'), h('p.dim', null, 'Gives the copy its production name and lists the steps. Linking it is up to you, in GPMC.'),
      h('div.half', null, h('div', null, nameFields(c, () => show()), h('p.small.dim', null, 'Schema from the profile: ' + S.profile.prodGpo),
        h('label.tick', null, h('input', { type: 'checkbox', id: 'seen', onchange: e => { seen = e.target.checked; show(); } }), h('span', null, 'I reviewed the differences. ', link('Compare', () => go('compare')))),
        l.stale && h('label.tick', null, h('input', { type: 'checkbox', id: 'ack', onchange: e => { ack = e.target.checked; show(); } }), h('span', null, 'I added the newer production edit to this copy, or it’s fine to drop it.')),
        h('div.row', null, btn('Cancel', () => go('gpos')), !signed && btn('Go to Approvals', () => go('approvals')), yes)), out)];
  },

  gpos: () => {
    const list = active(), copies = places(l => l.kind === 'copy', list), tickets = [...new Set(copies.map(p => p.l.ticket))].sort();
    const where = p => link(p.w.name + ' › ' + p.o.name, () => go('workspace', { open: p.w.id, sel: p.o.id }));
    const target = h('div'), fill = () => {
      const q = (S.gq || '').toLowerCase(), all = places(() => true, list.filter(w => !S.gw || w.id === S.gw)).filter(p => p.l.name.toLowerCase().includes(q) || p.o.name.toLowerCase().includes(q));
      const by = new Map(); all.forEach(p => by.set(p.l.name, [...(by.get(p.l.name) || []), p]));
      target.replaceChildren(by.size ? table(['GPO', 'Type', 'Attached to'], [...by].sort(([a], [b]) => a.localeCompare(b)).map(([n, ps]) => [h('strong', null, n), ps[0].l.kind === 'copy' ? tag('Copy', 'test') : tag('Original', 'prod'), ps.map(p => h('div.row', null, where(p), !p.l.on && tag('Link off', 'off'), p.l.enforced && tag('Enforced', 'off')))])) : h('p.note', null, 'No GPO matches.'));
    };
    fill();
    return [h('h1', null, 'GPOs'), h('p.dim', null, 'What you’re changing, and everything attached to your test OUs.'),
      h('h2', null, 'Changes in progress'), !tickets.length && h('p.note', null, 'No copies yet. Open a workspace and choose Copy GPOs.'),
      tickets.map(t => { const ps = copies.filter(p => p.l.ticket === t), on = ps.some(usesCopy);
        return h('section.pane.change', null, h('div.head', null, h('h2', null, t, ' ', h('span.dim.small', null, count(new Set(ps.map(p => p.l.name)).size, 'GPO'))),
          h('div.row', null, S.git.on && ps.some(p => !p.l.ready && ['Not submitted', 'Changed since submitted'].includes(approval(p.l))) && btn('Submit for review', () => submit(t), 'main'), ps.length > 1 && btn(on ? 'Use all originals' : 'Use all copies', () => switchTo(ps, !on, t)), btn('Add GPOs', () => copyGpos(ps[0].w)))),
          table(['Copy', 'Attached to', 'In use', ''], ps.map(p => { const c = usesCopy(p), also = [...new Set(copies.filter(x => x.l.src === p.l.src && x.l.ticket !== t).map(x => x.l.ticket))];
            return [[h('strong', null, p.l.name), h('div.small.dim', null, 'Copy of ' + p.l.src), !p.l.ready && h('div.small.dim', null, 'Will become ' + prodName(p.l)), p.l.ready && h('div', null, tag('Ready for production', 'test')), S.git.on && !p.l.ready && h('div', null, approvalTag(approval(p.l))), p.l.stale && !p.l.ready && h('div', null, tag('Original changed since', 'prod')), also.length > 0 && h('div', null, tag('Also in ' + also.join(', '), 'prod'))],
              where(p), h('div', null, inUse(p)), h('div.row', null, btn('Compare', () => go('compare', { gpo: p.l.name, cmp: '' })), btn(p.l.ready ? 'Handoff steps' : 'Get ready', () => go('ready', { gpo: p.l.name })), !p.l.ready && btn('Name', () => renamePlan(p.l, p.w)), !p.l.ready && btn('Edit in GPMC', () => editGpo(p.l)), btn(c ? 'Use original' : 'Use copy', () => switchTo([p], !c, p.l.name)))]; }))); }),
      list.some(w => w.loose?.length) && [h('h2', null, 'Copies not attached to anything'), table(['Copy', 'Workspace'], list.flatMap(w => (w.loose || []).map(x => [h('strong', null, x.name), link(w.name, () => go('workspace', { open: w.id, sel: w.source }))])))],
      h('h2', null, 'Everything attached'),
      h('div.half', null, h('label', null, 'Search', h('input', { id: 'gq', type: 'search', value: S.gq || '', placeholder: 'GPO or OU name', oninput: e => { S.gq = e.target.value; fill(); } })),
        h('label', null, 'Workspace', h('select', { id: 'gw', onchange: e => { S.gw = e.target.value; fill(); } }, h('option', { value: '' }, 'All active workspaces'), list.map(w => h('option', { value: w.id, selected: S.gw === w.id }, w.name))))),
      target];
  },

  workspaces: () => [
    h('div.head', null, h('div', null, h('h1', null, 'Workspaces'), h('p.dim', null, 'Every test tree carrying the tool’s marker in this boundary, whoever built it.')),
      btn('Build a workspace', () => go('build', { build: { step: 1, source: 'sales', ticket: 'CHG0042007' } }), 'main')),
    table(['Workspace', 'Built from', 'GPO copies', 'Built by', 'State'], S.ws.map(w => [
      link(w.name, () => go('workspace', { open: w.id, sel: w.source })), PROD.find(o => o.id === w.source).name,
      [...new Set(places(l => l.kind === 'copy', [w]).map(p => p.l.name))].map(n => h('div', null, n)), w.by === ME ? 'You' : w.by, state(w)])),
    !S.ws.length && h('p.note', null, 'Nothing here yet. Build a workspace to get started.'),
  ],

  build: () => {
    const b = S.build, src = PROD.find(o => o.id === b.source), at = PROD.indexOf(src), sib = S.profile.strategy === 'sibling' && at > 0;
    const ous = sib ? pick(b.source).filter(o => o.d >= src.d).map(o => ({ ...o, d: o.d - src.d })) : pick(b.source);
    const links = ous.reduce((n, o) => n + o.links.length, 0), p = S.profile;
    const areaNow = () => expand(p.path, { ticket: b.ticket, ou: src.name }), area = areaNow(), name = area + (p.perTicket ? ' / ' + b.ticket : '');
    const root = (p.perTicket ? 'OU=' + b.ticket + ',' : '') + 'OU=' + area + ',' + (sib ? 'OU=Test,' + dnOf(PROD, parentOf(PROD, at), DOMAIN) : p.boundary);
    const steps = h('ol.steps', null, ['Choose source', 'Review', 'Result'].map((t, i) => h('li', { 'aria-current': b.step === i + 1 && 'step' }, t)));
    if (b.step === 1) {
      const next = btn('Preview changes', () => { b.step = 2; draw(); }, 'main', { disabled: !ticketOk(b.ticket) || S.ws.some(w => w.name === name) });
      const msg = h('p.small', { role: 'status' });
      const check = () => {
        const nm = areaNow() + (p.perTicket ? ' / ' + b.ticket : ''), dup = S.ws.some(w => w.name === nm);
        next.disabled = !ticketOk(b.ticket) || dup || !askedOk(p.path);
        msg.textContent = !ticketOk(b.ticket) ? 'That doesn’t match your company’s ticket format.' : dup ? 'A workspace with this name already exists.' : '';
        t.setAttribute('aria-invalid', String(next.disabled));
      };
      const t = h('input', { id: 'ticket', value: b.ticket, autocomplete: 'off', oninput: e => { b.ticket = e.target.value.trim(); check(); } });
      check();
      return [h('h1', null, 'Build a workspace'), steps, h('div.split', null,
        h('div', null, h('label', null, 'Ticket', t), askFields(p.path, check), msg, h('p', null, 'Selected: ', h('strong', null, src.name), '. You’ll get ' + count(ous.length, 'OU') + ' and ' + count(links, 'GPO link') + '. No users or computers are copied.'), next),
        h('div.pane', null, h('h2', null, 'Production OUs ', tag('Read only', 'prod')), tree(PROD, { sel: b.source, pick: id => { b.source = id; draw(); } })))];
    }
    if (b.step === 2) return [h('h1', null, 'Review before anything is written'), steps,
      h('div.half', null,
        h('div.pane.prod', null, h('h2', null, 'Production'), h('p.dn', null, DOMAIN), tree(ous)),
        h('div.pane.test', null, h('h2', null, 'New test OUs'), h('p.dn', null, root), tree(ous))),
      h('h2', null, 'Checks'),
      h('ul.checks', null, [['Pass', 'Every new OU is inside the test boundary'], ['Pass', 'Link order, enforcement and Block Inheritance will match production'], ['Pass', 'Your account can create OUs and link GPOs here'],
        ['Warning', '“Mapped Drives” targets a production OU by name in its preferences. That setting won’t apply in the test OU.']].filter(c => c[0] === 'Pass' || ous.some(o => o.id === 'sales')).map(([k, t]) => h('li', null, h('span', null, tag(k, k === 'Pass' ? 'test' : 'prod')), h('span', null, t)))),
      h('div.row', null, btn('Back', () => { b.step = 1; draw(); }), btn('Approve and build ' + count(ous.length, 'OU'), () => {
        const id = 'w' + Date.now();
        S.ws.unshift({ id, name, source: b.source, by: ME, state: 'Active', built: Date.now(), ous, base: root, print: print(S.profile) });
        log('Build', name, ['Created ' + count(ous.length, 'OU'), 'Linked ' + count(links, 'production GPO'), 'Read everything back and compared: match']);
        b.step = 3; b.id = id; b.made = [ous.length, links]; draw();
      }, 'main'))];
    return [h('h1', null, 'Built and verified'), steps,
      h('ul.checks', null, [b.made[0] + ' of ' + b.made[0] + ' OUs exist and carry the marker', b.made[1] + ' of ' + b.made[1] + ' links match in order, enforcement and state', 'Effective policy matches production'].map(t => h('li', null, h('span', null, tag('Verified', 'test')), h('span', null, t)))),
      btn('Open workspace', () => go('workspace', { open: b.id, sel: b.source }), 'main')];
  },

  workspace: () => {
    const w = ws(); if (!w) return views.workspaces();
    const o = w.ous.find(x => x.id === S.sel) || w.ous[0], i = w.ous.indexOf(o), live = w.state === 'Active';
    const hit = w.ous.filter((x, j) => j === i || (j > i && w.ous.slice(i + 1, j + 1).every(y => y.d > o.d))).reduce((n, x) => n + (x.objects?.length || 0), 0);
    const impact = ['note', hit ? count(hit, 'computer') + ' in or below this OU will pick this up at the next policy refresh.' : 'No users or computers are in or below this OU.'];
    const swap = (a, b) => { [o.links[a], o.links[b]] = [o.links[b], o.links[a]]; };
    const move = (k, d) => approve({ title: 'Change link order on ' + o.name, changes: [['Order', '“' + o.links[k].name + '” goes from ' + (k + 1) + ' to ' + (k + d + 1)]], warn: [impact], run: () => { swap(k, k + d); log('Change link order', w.name, ['Updated link order on ' + o.name, 'Read the links back: match']); } });
    const back = k => { const c = o.links[k]; return c.kind === 'copy' && c.on && !o.links.some(x => x !== c && x.on && x.src === c.src) && o.links.find(x => x.kind === 'prod' && x.name === c.src && !x.on); };
    const unlink = k => approve({ title: 'Unlink GPO', label: 'Approve and unlink', changes: [...(back(k) ? [['Turn on', 'The original, “' + back(k).name + '”, so the OU isn’t left without it']] : []), ['Unlink', '“' + o.links[k].name + '” from ' + dnOf(w.ous, i, base(w))], ['GPO', 'Not changed or deleted']], warn: [impact],
      run: () => { const orig = back(k); if (orig) orig.on = o.links[k].on; const [l] = o.links.splice(k, 1); if (l.kind === 'copy' && !w.ous.some(y => y.links.some(z => z.name === l.name))) (w.loose ||= []).push(l); log('Unlink GPO', w.name, ['Unlinked "' + l.name + '" from ' + o.name + ' (was position ' + (k + 1) + ')', 'Read the links back: match']); toast('Unlinked. The GPO itself wasn’t touched.'); } });
    const add = () => {
      const have = new Set(o.links.map(l => l.name)), all = new Map([...(w.loose || []).map(x => [x.name, 'copy']), ...[...PROD, ...S.ws.flatMap(x => x.ous)].flatMap(x => x.links).map(l => [l.name, l.kind])]);
      const names = [...all.keys()].filter(n => !have.has(n)).sort(); let g = names[0];
      approve({ title: 'Link a GPO to ' + o.name, label: 'Approve and link', warn: [impact],
        fields: ck => h('label', null, 'GPO', h('select', { id: 'gpo', onchange: e => { g = e.target.value; ck(); } }, names.map(n => h('option', { value: n }, n + (all.get(n) === 'copy' ? ' (test copy)' : ' (production)'))))),
        changes: () => [['Link', '“' + g + '” to ' + dnOf(w.ous, i, base(w))], ['Position', 'Last (' + (o.links.length + 1) + ')'], ['GPO', 'Not changed']],
        run: () => { const known = places(l => l.name === g && l.kind === 'copy')[0]?.l || w.loose?.find(x => x.name === g); o.links.push(known ? { ...known, on: true } : L(g)); w.loose = (w.loose || []).filter(x => x.name !== g); log('Link GPO', w.name, ['Linked "' + g + '" to ' + o.name, 'Read the links back: match']); toast('Linked and verified.'); } });
    };
    const flip = k => { const l = o.links[k]; approve({ title: (l.on ? 'Turn off' : 'Turn on') + ' this link', changes: [[l.on ? 'Turn off' : 'Turn on', '“' + l.name + '” on ' + dnOf(w.ous, i, base(w))], ['GPO', 'Not changed']], warn: [impact], run: () => { l.on = !l.on; log('Change link', w.name, ['Turned ' + (l.on ? 'on' : 'off') + ' "' + l.name + '" on ' + o.name, 'Read the links back: match']); } }); };
    // Inherited: enforced links always arrive, others stop at Block Inheritance.
    const inherited = []; for (let p = i, blocked = false; p >= 0; p = parentOf(w.ous, p)) { if (p !== i) inherited.push(...w.ous[p].links.filter(l => l.on && (l.enforced || !blocked)).map(l => ({ l, from: w.ous[p].name }))); blocked ||= !!w.ous[p].block; }
    return [
      h('div.head', null, h('div', null, h('h1', null, w.name), h('div.row.small', null, state(w), h('span.dim', null, 'Built from ' + PROD.find(x => x.id === w.source).name + ' by ' + (w.by === ME ? 'you' : w.by) + ', ' + fmt(w.built)))),
        btn('Clean up', () => go('cleanup', { open: w.id }))),
      w.print !== print(S.profile) && h('p.note.prod', null, 'This was built with an older or different profile (' + w.print + '). Yours is ' + print(S.profile) + ', so names here may not follow your schema.'),
      !live && h('p.note', null, 'This workspace is retired. Its links are off and can’t be changed. Undo the retire from Cleanup to use it again.'),
      h('div.split', null,
        h('div.pane', null, h('h2', null, 'Test OUs and their GPOs'), tree(w.ous, { names: true, sel: o.id, pick: id => { S.sel = id; draw(); } })),
        h('div', null, h('div.head', null, h('div', null, h('h2', null, o.name), h('div.dn.dim', null, dnOf(w.ous, i, base(w)))), h('div.row', null, btn('Copy GPOs', () => copyGpos(w), 'main', { disabled: !live }), btn('Link a GPO', add, '', { disabled: !live }))),
          o.links.some(l => l.kind === 'prod') && h('p.note.prod', null, 'Original means the real production GPO. Editing one in GPMC changes production. Make a test copy instead.'),
          o.links.length ? h('ul.checks', { id: 'links' }, o.links.map((l, k) => { const li = h('li', null, h('strong', null, String(k + 1)),
            h('div', null, h('div.row', null, h('strong', null, l.name), tag(l.kind === 'copy' ? 'Copy' : 'Original', l.kind === 'copy' ? 'test' : 'prod'), l.ticket && tag(l.ticket, 'off'), l.ready && tag('Ready for production', 'test'), l.stale && !l.ready && tag('Original changed since', 'prod'), l.enforced && tag('Enforced', 'off'), !l.on && tag('Link off', 'off')),
              live && h('div.row.acts', null, l.kind === 'prod' ? btn('Make test copy', () => copyGpos(w, [l.name])) : [btn('Compare', () => go('compare', { gpo: l.name, cmp: '' })), !l.ready && btn('Edit in GPMC', () => editGpo(l))],
                btn(l.on ? 'Turn off' : 'Turn on', () => flip(k)), btn('Unlink', () => unlink(k)), btn('↑', () => move(k, -1), '', { disabled: !k, 'aria-label': 'Move ' + l.name + ' up' }), btn('↓', () => move(k, 1), '', { disabled: k === o.links.length - 1, 'aria-label': 'Move ' + l.name + ' down' })))); li.style.gridTemplateColumns = '20px minmax(0,1fr)'; return li; })) : h('p.dim', null, 'No GPOs are linked here.'),
          inherited.length > 0 && [h('h2', null, 'Inherited from OUs above'), h('ul.checks.wide', null, inherited.map(({ l, from }) => h('li', null, h('span', null, l.name, ' ', l.kind === 'copy' ? tag('Copy', 'test') : tag('Original', 'prod'), ' ', l.enforced && tag('Enforced', 'off')), h('span.dim', null, from))))],
          w.loose?.length > 0 && [h('h2', null, 'Copies not linked anywhere'), h('p', null, w.loose.map(x => x.name).join(', ')), h('p.small.dim', null, 'Still part of this workspace. Link them again, or they’ll be removed when it’s purged.')],
          o.objects && [h('h2', null, 'In this OU'), h('p', null, o.objects.map(x => x.name).join(', ')), h('p.small.dim', null, 'The tool can’t move or delete these. Use ADUC.')]))];
  },

  cleanup: () => {
    const w = ws() || S.ws[0]; if (!w) return [h('h1', null, 'Cleanup'), h('p.note', null, 'There’s nothing to clean up.')];
    S.open = w.id;
    const found = objects(w), copies = [...new Set([...(w.loose || []), ...w.ous.flatMap(o => o.links)].filter(l => l.kind === 'copy' && !l.ready).map(l => l.name))], kept = [...new Set([...(w.loose || []), ...w.ous.flatMap(o => o.links)].filter(l => l.ready).map(l => l.name))], retired = w.state === 'Retired', left = retired ? holdLeft(w) : null;
    const outside = copies.filter(c => S.ws.some(x => x !== w && x.ous.some(o => o.links.some(l => l.name === c))));
    const checks = [
      [true, 'All ' + w.ous.length + ' OUs are inside the test boundary'],
      [true, 'All OUs and GPO copies carry a valid marker'],
      [!found.length, found.length ? 'Objects are still inside: ' + found.map(x => x.name + ' (' + x.ou + ')').join(', ') + '. Move them out in ADUC, then check again.' : 'The OUs contain nothing except other OUs in this workspace'],
      [!outside.length, outside.length ? 'Linked outside this workspace: ' + outside.join(', ') : 'No GPO copy is linked anywhere else'],
      ...(retired ? [[!left, left ? 'Hold period has ' + count(left, 'day') + ' left' : 'The hold period is over']] : []),
    ];
    const ok = checks.every(c => c[0]), warn = w.by === ME ? [] : [['prod', 'This workspace was built by ' + w.by + ', not you.']];
    const retire = () => approve({ title: 'Retire ' + w.name, label: 'Approve and retire', warn, changes: [['Turn off', 'Every GPO link in this workspace'], ['Delete', 'Nothing'], ['Next', 'Purge opens in ' + count(S.profile.hold, 'day')]],
      run: () => { w.state = 'Retired'; w.retired = Date.now(); w.ous.forEach(o => o.links.forEach(l => { l.was = l.on; l.on = false; })); log('Retire', w.name, ['Disabled every GPO link', 'Wrote the retire date to each marker', 'Read everything back: match']); toast('Retired. You can undo this.'); } });
    const undo = () => approve({ title: 'Undo retire', label: 'Approve and restore', warn, changes: [['Turn on', 'The links that were on before']], run: () => { w.state = 'Active'; delete w.retired; w.ous.forEach(o => o.links.forEach(l => { l.on = l.was; })); log('Undo retire', w.name, ['Restored link states from the markers', 'Read everything back: match']); toast('Restored and verified.'); } });
    const purge = () => approve({ title: 'Purge ' + w.name, kill: true, label: 'Delete permanently', typed: w.name, warn,
      changes: [['Back up', 'OU structure' + (copies.length ? ' and ' + count(copies.length, 'GPO copy', 'GPO copies') : '')], ...(copies.length ? [['Delete', copies.join(', ')]] : []), ['Delete', count(w.ous.length, 'OU') + ', deepest first: ' + [...w.ous].sort((a, b) => b.d - a.d).map(o => o.name).join(', ')], ['Keep', 'Every production GPO and OU' + (kept.length ? ', and ' + kept.join(', ') + ', which is ready for production' : '')]],
      run: () => { S.ws = S.ws.filter(x => x !== w); log('Purge', w.name, ['Wrote and read back the backup', ...(copies.length ? ['Deleted ' + count(copies.length, 'GPO copy', 'GPO copies')] : []), 'Deleted ' + count(w.ous.length, 'OU') + ' one at a time, rechecking each', 'Read the boundary back: nothing left behind']); S.page = 'runs'; toast('Purged and verified.'); } });
    return [h('h1', null, 'Cleanup'), h('p.dim', null, 'Retire first, wait out the hold period, then purge. Each needs its own approval.'),
      h('div.split', null,
        h('div', null, h('label', null, 'Workspace', h('select', { id: 'cws', onchange: e => { S.open = e.target.value; draw(); } }, S.ws.map(x => h('option', { value: x.id, selected: x === w }, x.name)))),
          h('p', null, state(w)), warn.map(([k, t]) => h('p.note.' + k, null, t)), h('p.small.dim', null, 'Built ' + fmt(w.built), retired && '. Retired ' + fmt(w.retired) + '.')),
        h('div', null, h('h2', null, retired ? 'Purge checks' : 'Retire checks'),
          h('ul.checks', null, checks.map(([p, t]) => h('li', null, h('span', null, tag(p ? 'Pass' : 'Blocked', p ? 'test' : 'bad')), h('span', null, t)))),
          h('div.row', null, retired ? [btn('Purge', purge, 'kill', { disabled: !ok }), btn('Undo retire', undo)] : btn('Retire', retire, 'main', { disabled: !ok }),
            btn('Check again', () => { draw(); toast('Checked again.'); }),
            found.length > 0 && btn('Sample: empty the OU', () => { w.ous.forEach(o => delete o.objects); draw(); toast('Pretend you moved them out in ADUC.'); })),
          !ok && h('p.small.dim', null, 'There’s no way to force this.')))];
  },

  runs: () => [h('h1', null, 'Runs'), h('p.dim', null, 'What this account’s copy of the tool has done. Nothing here can be edited.'),
    table(['When', 'Action', 'Workspace', 'Result', 'Steps'], S.runs.map(r => [fmt(r.at), r.what, r.target, tag(r.result, r.result === 'Verified' ? 'test' : 'bad'),
      h('details', null, h('summary', null, count(r.steps.length, 'step')), h('ol', null, r.steps.map(s => h('li', null, s))))]))],

  profile: () => {
    // Unsaved edits live in S.draft, so they survive a look at another screen.
    const p = S.draft ||= clone(S.profile), out = h('div.pane.test');
    const save = btn(S.git.on ? 'Submit for review' : 'Save profile', () => { if (S.git.on) { S.profRev = { ...clone(p), version: S.profile.version + 1 }; S.draft = null; log('Submit for review', 'Profile', ['Pushed the new profile', 'Read the branch back: match']); draw(); toast('Pushed. It applies once the pull request is merged.'); return; } S.profile = { ...clone(p), version: Math.max(p.version, S.profile.version) + 1 }; S.draft = null; S.build.step = 1; toast('Saved as a new version. Existing workspaces keep theirs.'); draw(); }, 'main');
    const discard = btn('Discard changes', () => { S.draft = null; draw(); });
    const FIELDS = { path: 'Area name', gpo: 'Test GPO name', prodGpo: 'Production GPO name' };
    const usable = f => [...TOKENS.filter(t => t.use.includes(f)), ...p.tokens].map(t => t.name);
    const usedIn = k => Object.keys(FIELDS).filter(f => p[f].includes('{' + k + '}')).map(f => FIELDS[f]);
    const errs = h('p.small', { role: 'status' });
    const show = () => {
      const bad = [];
      if (!/^OU=.+,DC=.+/i.test(p.boundary)) bad.push('The boundary has to be an OU, never the whole domain.');
      if (/^OU=Domain Controllers,/i.test(p.boundary)) bad.push('Domain Controllers can’t be a boundary.');
      for (const f in FIELDS) {
        for (const m of p[f].matchAll(/\{(.*?)\}/g)) if (!usable(f).includes(m[1])) bad.push(FIELDS[f] + ': {' + m[1] + '} ' + (TOKENS.some(t => t.name === m[1]) ? 'can’t be used here.' : 'isn’t defined. Add it under Tokens.'));
        if (!p[f].trim() || /[{}\\/:*?"<>|,=+;#]/.test(p[f].replace(/\{\w+\}/g, ''))) bad.push(FIELDS[f] + ' is empty or has characters that aren’t allowed.');
      }
      if (!dateOk(p.dateFormat)) bad.push('The date format needs a year, and can only use yyyy, yy, MMMM, MMM, MM, dd and - _ . or spaces.');
      if (!Object.values(p.scope).every(safe)) bad.push('Every scope label needs text.');
      if (!p.gpo.includes('{Name}') || !p.prodGpo.includes('{Name}')) bad.push('Both GPO names need {Name}.');
      try { new RegExp(p.ticket); } catch { bad.push('The ticket format isn’t valid.'); }
      if (!(p.hold >= 1)) bad.push('The hold period can’t be less than 1 day.');
      if (!p.name.trim()) bad.push('Give the profile a name.');
      errs.textContent = bad.join(' '); const same = JSON.stringify(p) === JSON.stringify(S.profile); save.disabled = !!bad.length || same; discard.disabled = same;
      tokens();
      const ous = pick('sales'), area = expand(p.path, sample, p);
      const top = (p.perTicket ? 'OU=CHG0042007,' : '') + 'OU=' + area;
      const sib = p.strategy === 'sibling';
      out.replaceChildren(h('h2', null, 'What this produces'), h('p', null, 'Building from Sales would create:'),
        h('p.dn', null, sib ? top + ',OU=Test,OU=Office,OU=Workstations,OU=Company,' + DOMAIN : top + ',' + p.boundary),
        tree(sib ? ous.slice(3).map(o => ({ ...o, d: o.d - 3 })) : ous),
        h('p.small', null, sib ? 'Policy from Office and above is inherited from production. Register one boundary for each branch.' : 'The OUs above Sales are rebuilt with their links, so policy matches.'),
        h('h2', null, 'GPO names, if done today'), h('p.small', null, 'Copying ' + sample.src), ...[['Test copy', p.gpo], ['Production', p.prodGpo]].flatMap(([k, f]) => [h('p.small', null, k), h('p.dn', null, expand(f, sample, p))]));
    };
    const sample = { ticket: 'CHG0042007', src: 'C-Workstation Security-2025', ou: 'Sales', sample: true };
    const list = h('div');
    const edit = t => {
      const n = t ? { ...t } : { name: '', type: 'fixed', value: '' }, err = h('p.small', { role: 'status' }), box = h('div');
      const ok = btn(t ? 'Update token' : 'Add token', () => { if (t) Object.assign(t, n); else p.tokens.push(n); close(); show(); chips(); }, 'main');
      const check = () => { const e = !/^[A-Za-z]\w{0,19}$/.test(n.name) ? 'Use letters and numbers for the name, starting with a letter.' : !t && [...TOKENS, ...p.tokens].some(x => x.name.toLowerCase() === n.name.toLowerCase()) ? 'That token already exists.' : n.type !== 'ask' && !(n.type === 'list' ? items(n).length && items(n).every(safe) : safe(n.value)) ? 'Enter a value using letters, numbers, spaces, - _ or .' : ''; err.textContent = e; ok.disabled = !!e; };
      const value = () => { box.replaceChildren(n.type === 'ask' ? h('p.small.dim', null, 'Whoever builds or copies types this in.') : h('label', null, n.type === 'list' ? 'Choices' : 'Text', n.type === 'list' && h('small', null, 'Separate them with commas'), h('input', { id: 'tvalue', value: n.value, autocomplete: 'off', oninput: e => { n.value = e.target.value; check(); } }))); check(); };
      value();
      $('#dlg').replaceChildren(h('h2', null, t ? 'Edit {' + t.name + '}' : 'Add a token'),
        !t ? h('label', null, 'Name', h('small', null, 'Without the braces, such as Region'), h('input', { id: 'tname', autocomplete: 'off', oninput: e => { n.name = e.target.value.trim(); check(); } })) : '',
        h('label', null, 'Where the value comes from', h('select', { id: 'ttype', onchange: e => { n.type = e.target.value; value(); } }, Object.entries(KINDS).map(([k, v]) => h('option', { value: k, selected: n.type === k }, v)))),
        box, err, h('div.row', null, btn('Cancel', close), ok));
      $('#dlg').showModal();
    };
    function tokens() {
      list.replaceChildren(table(['Token', 'Where the value comes from', 'Example', ''], [...TOKENS.map(t => [h('code', null, '{' + t.name + '}'), t.from, tokenValue(t.name, sample, p), tag('Built in', 'off')]),
        ...p.tokens.map(t => { const u = usedIn(t.name); return [h('code', null, '{' + t.name + '}'), KINDS[t.type] + (t.type === 'list' ? ': ' + items(t).join(', ') : ''), tokenValue(t.name, sample, p),
          h('div.row', null, btn('Edit', () => edit(t)), btn('Remove', () => { p.tokens.splice(p.tokens.indexOf(t), 1); show(); chips(); }, '', { disabled: u.length > 0, title: u.length > 0 && 'Used in ' + u.join(', ') }), u.length > 0 && h('span.small.dim', null, 'In use'))]; })]));
    }
    const pattern = (k, hint) => { const chip = h('div.row.chips', { 'data-f': k }); return h('div.pat', null, field(FIELDS[k], k, hint), chip); };
    const chips = () => document.querySelectorAll('.chips').forEach(fillChips);
    const fillChips = c => { const k = c.dataset.f; c.replaceChildren(...usable(k).map(n => btn('{' + n + '}', () => { const e = $('#p-' + k), at = e.selectionStart ?? e.value.length; e.setRangeText('{' + n + '}', at, e.selectionEnd ?? at, 'end'); p[k] = e.value; e.focus(); show(); }, '', { 'aria-label': 'Insert ' + n + ' into ' + FIELDS[k] }))); };
    const field = (label, k, hint, type = 'text') => h('label', null, label, hint && h('small', null, hint), h('input', { id: 'p-' + k, type, min: type === 'number' && 1, value: p[k], autocomplete: 'off', oninput: e => { p[k] = type === 'number' ? +e.target.value : e.target.value; show(); } }));
    show(); setTimeout(chips);
    return [h('div.head', null, h('div', null, h('h1', null, 'Profile'), h('p.dim', null, 'How your company lays out and names test OUs. The safety rules aren’t here because they can’t be changed.'), h('p.small', null, 'Fingerprint ', h('code', null, print(S.profile)), '. If a teammate’s fingerprint is different, so is their profile.')),
      h('div.row', null, !S.git.on && btn('Import', importProfile), btn('Export', exportProfile))),
      S.git.on && h('p.note', null, S.profRev ? 'A profile change is waiting for approval. This is still the approved one. ' : 'This profile comes from your Git repo, so changes need a pull request. ', link('Approvals', () => go('approvals'))),
      h('div.half', null, h('div', null,
        field('Profile name', 'name'), field('Test boundary', 'boundary', 'The tool can’t write anywhere outside this OU'),
        h('label', null, 'Layout', h('select', { id: 'p-strategy', onchange: e => { p.strategy = e.target.value; show(); } }, [['mirror', 'Mirror production under the test boundary'], ['sibling', 'Test OU next to production']].map(([v, t]) => h('option', { value: v, selected: p.strategy === v }, t)))),
        pattern('path', 'Click a token to insert it, or type your own text around it'),
        h('label.tick', null, h('input', { type: 'checkbox', id: 'p-tick', checked: p.perTicket, onchange: e => { p.perTicket = e.target.checked; show(); } }), h('span', null, 'Put each ticket in its own OU')),
        pattern('gpo', 'Include {Ticket} so two changes can copy the same GPO'), 
        pattern('prodGpo', 'Every GPO made ready for production is named this way. Admins fill in {Name}, not the format.'),
        h('label', null, 'Date format', h('small', null, 'Used for every {Date}. Pick one or type your own: yyyy or yy, MM, MMM or MMMM, dd.'), h('input', { id: 'p-dateFormat', list: 'dates', value: p.dateFormat, autocomplete: 'off', oninput: e => { p.dateFormat = e.target.value; show(); } }), h('datalist', { id: 'dates' }, PRESETS.map(f => h('option', { value: f }, stampDate(new Date(), f))))),
        h('fieldset', null, h('legend', null, 'Labels for {Scope}'), h('div.three', null, [['computer', 'Computer only'], ['user', 'User only'], ['both', 'Both']].map(([k, t]) => h('label', null, t, h('input', { id: 'p-scope-' + k, value: p.scope[k], autocomplete: 'off', oninput: e => { p.scope[k] = e.target.value; show(); } }))))),
        field('Ticket format', 'ticket', 'A regular expression'),
        field('Never clone from', 'deny'), field('Admin group with rights on GPO copies', 'group', 'Lets a teammate clean up copies you made'), field('Hold period, in days', 'hold', 'Between retire and purge', 'number'),
        errs, h('div.row', null, save, discard)), out),
      h('div.head', null, h('div', null, h('h2', null, 'Tokens'), h('p.dim', null, 'Everything you can use in braces, and where each value comes from. Add your own for anything your company needs.')), btn('Add a token', () => edit())), list];
  },
};

const NAV = [['workspaces', 'Workspaces'], ['gpos', 'GPOs'], ['build', 'Build'], ['cleanup', 'Cleanup'], ['approvals', 'Approvals'], ['runs', 'Runs'], ['profile', 'Profile']];
function draw() {
  $('#who').textContent = 'Running as ' + ME + ' on DC01.example.com';
  const at = { workspace: 'workspaces', compare: 'gpos', ready: 'gpos' }[S.page] || S.page;
  $('#nav').replaceChildren(...NAV.map(([id, t]) => h('a', { href: '#', 'aria-current': at === id && 'page', onclick: e => { e.preventDefault(); go(id, id === 'build' && S.build.step === 3 ? { build: { step: 1, source: 'sales', ticket: 'CHG0042007' } } : {}); } }, t)), h('p', null, 'Prototype with sample data. Nothing touches a real domain.'));
  let body;
  try { body = views[S.page]().flat(3).filter(x => x); }
  catch (e) { console.error(e); body = [h('h1', null, 'This screen couldn’t load'), h('p', null, 'The sample data may be out of date. Resetting clears what you clicked so far.'), btn('Reset sample data', () => { S = {}; location.reload(); }, 'main'), h('p.small.dim', null, String(e.message))]; }
  $('#main').replaceChildren(...body);
}
$('#signout').addEventListener('click', () => toast('The real app stops the server and closes the session.'));
// A page update can hand back a session saved by an older version. Use it only if it has the same shape; otherwise start fresh.
const sameShape = (a, b) => Object.keys(b).every(k => k in a && typeof a[k] === typeof b[k] && (!b[k] || typeof b[k] !== 'object' || Array.isArray(b[k]) || k === 'vals' || k === 'build' || sameShape(a[k] || {}, b[k])));
const start = d => { if (d?.shape === SHAPE && sameShape(d, S)) S = d; draw(); };
self.claude?.hot?.snapshot?.(() => S);
self.claude?.hot?.ready ? self.claude.hot.ready(start) : start(self.claude?.hot?.data);
}
