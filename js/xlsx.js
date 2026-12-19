// Lecture minimale d'un fichier .xlsx (sans bibliothèque) pour importer l'onglet "Saisie hebdo"
import { sanitizeWeek } from './store.js';

async function unzip(buf) {
  const v = new DataView(buf);
  let eocd = -1;
  for (let i = buf.byteLength - 22; i >= 0; i--) if (v.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error('Ce fichier n’est pas un Excel valide.');
  const count = v.getUint16(eocd + 10, true);
  let p = v.getUint32(eocd + 16, true);
  const files = {};
  for (let k = 0; k < count; k++) {
    const method = v.getUint16(p + 10, true), csize = v.getUint32(p + 20, true);
    const nlen = v.getUint16(p + 28, true), elen = v.getUint16(p + 30, true), clen = v.getUint16(p + 32, true);
    const off = v.getUint32(p + 42, true);
    const name = new TextDecoder().decode(new Uint8Array(buf, p + 46, nlen));
    files[name] = { method, csize, off };
    p += 46 + nlen + elen + clen;
  }
  return async (name) => {
    const f = files[name];
    if (!f) return null;
    const lnl = v.getUint16(f.off + 26, true), lel = v.getUint16(f.off + 28, true);
    const data = new Uint8Array(buf, f.off + 30 + lnl + lel, f.csize);
    if (f.method === 0) return new TextDecoder().decode(data);
    const ds = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    return await new Response(ds).text();
  };
}

const xml = (s) => new DOMParser().parseFromString(s, 'application/xml');
const colIndex = (ref) => { let n = 0; for (const ch of ref.replace(/\d+/g, '')) n = n * 26 + ch.charCodeAt(0) - 64; return n - 1; };
const norm = (s) => String(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z&]/g, '');

const HEADERS = [
  ['date', (h) => h.includes('debut') && h.includes('semaine') || h === 'date' || h.includes('semaine')],
  ['capital', (h) => h.includes('capital')],
  ['deposits', (h) => h.includes('apport')],
  ['pnl', (h) => h.startsWith('p&l') && !h.includes('moyen') || h === 'pnl'],
  ['trades', (h) => h.startsWith('nbtrade') || h === 'trades'],
  ['wins', (h) => h.includes('gagnant')],
  ['planOk', (h) => h.includes('plan')],
];

export async function readXlsx(file) {
  const get = await unzip(await file.arrayBuffer());
  const shared = [];
  const ss = await get('xl/sharedStrings.xml');
  if (ss) xml(ss).querySelectorAll('si').forEach((si) => shared.push([...si.querySelectorAll('t')].map((t) => t.textContent).join('')));
  const wb = xml(await get('xl/workbook.xml'));
  const rels = xml(await get('xl/_rels/workbook.xml.rels'));
  const sheets = [...wb.getElementsByTagName('sheet')];
  const target = sheets.find((s) => norm(s.getAttribute('name')).includes('saisie')) || sheets[0];
  const rid = target.getAttribute('r:id') || target.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id');
  const rel = [...rels.getElementsByTagName('Relationship')].find((r) => r.getAttribute('Id') === rid);
  let path = rel.getAttribute('Target').replace(/^\//, '');
  if (!path.startsWith('xl/')) path = 'xl/' + path;
  const sheet = xml(await get(path));

  const rows = [...sheet.getElementsByTagName('row')].map((r) => {
    const out = [];
    for (const c of r.getElementsByTagName('c')) {
      const t = c.getAttribute('t');
      const vEl = c.getElementsByTagName('v')[0];
      let val = vEl ? vEl.textContent : null;
      if (t === 's' && val !== null) val = shared[+val];
      else if (t === 'inlineStr') val = c.textContent;
      else if (val !== null && t !== 'str' && t !== 'b' && t !== 'e') val = +val;
      out[colIndex(c.getAttribute('r'))] = val;
    }
    return out;
  });
  if (!rows.length) throw new Error('Feuille vide.');
  const head = rows[0].map((h) => norm(h ?? ''));
  const map = {};
  for (const [key, test] of HEADERS) {
    const i = head.findIndex((h, idx) => h && test(h) && !Object.values(map).includes(idx));
    if (i >= 0) map[key] = i;
  }
  if (map.date === undefined || map.pnl === undefined) throw new Error('Colonnes "Début de semaine" et "P&L net" introuvables.');

  const weeks = [];
  for (const r of rows.slice(1)) {
    const d = r[map.date];
    if (d === null || d === undefined || d === '') continue;
    let iso;
    if (typeof d === 'number') iso = new Date(Date.UTC(1899, 11, 30) + Math.round(d) * 86400000).toISOString().slice(0, 10);
    else { const p = String(d).match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/); iso = p ? `${p[3]}-${p[2].padStart(2, '0')}-${p[1].padStart(2, '0')}` : String(d).slice(0, 10); }
    const g = (k) => (map[k] === undefined ? null : r[map[k]]);
    weeks.push(sanitizeWeek({ date: iso, capital: g('capital'), deposits: g('deposits'), pnl: g('pnl'), trades: g('trades'), wins: g('wins'), planOk: g('planOk'), account: 'demo' }));
  }
  return weeks;
}
