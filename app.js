import * as fb from './vendor/firebase.js';
import { firebaseConfig, familyEmail } from './config.js?v=7';

const $ = s => document.querySelector(s);
const el = (t, c, txt) => { const e = document.createElement(t); if (c) e.className = c; if (txt != null) e.textContent = txt; return e; };
const CW = 156, CH = 64, PG = 18, RH = 160, GS = 26, GD = 70;
const HUES = [205, 28, 285, 345, 168, 48, 100, 8];
let PEOPLE = [], byId = {}, units = [], uOf = {}, kOf = {}, rows = [], pos = {}, BR = {}, BRL = [], BRI = {}, groups = [], bounds = {x0: 0, y0: 0, x1: 1, y1: 1};
let sel = null, fcs = null, ready = false, db = null, remote = {}, moreOpen = false, firstView = true, cards = {}, kin = null;

// ---- family relations
const spousesOf = p => [...(p.spouse && byId[p.spouse] ? [byId[p.spouse]] : []), ...PEOPLE.filter(x => x.spouse === p.id)];
const tieFormer = (a, b) => b.spouse === a.id ? !!b.former : a.spouse === b.id ? !!a.former : false;
const curPartners = p => spousesOf(p).filter(x => !tieFormer(p, x));
// the second parent: written down, or "-" for "not in the tree", or else the first parent's only partner
const p2Of = x => { if (x.parent2 === '-') return null; if (x.parent2) return byId[x.parent2] || null; if (x.solo) return null; const a = byId[x.parent]; if (!a) return null; const s = spousesOf(a); return s.length === 1 ? s[0] : null; };
const realParents = x => { const a = byId[x.parent]; if (!a) return []; const b = p2Of(x); return b && b !== a ? [a, b] : [a]; };
const kidsOf = p => PEOPLE.filter(x => realParents(x).includes(p));
const stepKidsOf = p => { const ps = curPartners(p); return PEOPLE.filter(x => { const r = realParents(x); return r.length && !r.includes(p) && r.some(y => ps.includes(y)); }); };
const stepParentsOf = p => { const r = realParents(p), out = []; r.forEach(a => curPartners(a).forEach(x => { if (!r.includes(x) && !out.includes(x)) out.push(x); })); return out; };
const pset = x => realParents(x).map(y => y.id).sort().join('|');
const sibsOf = p => { const k = pset(p); return k ? PEOPLE.filter(x => x.id !== p.id && pset(x) === k) : []; };
const halfOf = p => { const r = realParents(p), full = sibsOf(p); return PEOPLE.filter(x => x.id !== p.id && !full.includes(x) && realParents(x).some(y => r.includes(y))); };
const stepSibsOf = p => { const r = realParents(p), near = r.flatMap(curPartners); return PEOPLE.filter(x => { const q = realParents(x); return x.id !== p.id && !q.some(y => r.includes(y)) && q.some(y => near.includes(y)); }); };
const yr = s => { const m = /\d{4}/.exec(s || ''); return m ? +m[0] : null; };
const byBorn = (a, b) => (yr(a.born) || 9999) - (yr(b.born) || 9999);
const initials = n => (n.replace(/\(.*?\)/g, '').trim().split(/\s+/).map(w => w[0]).filter(Boolean).slice(0, 2).join('') || '?').toUpperCase();
const years = p => p.died ? `${p.born || '?'} – ${p.died}` : p.born ? `b. ${p.born}` : '';
const first = p => p.name.replace(/\(.*?\)/g, '').trim().split(/\s+/)[0] || p.name;
const fnL = (x, all) => all.filter(y => first(y) === first(x)).length > 1 ? x.name : first(x);
const newId = () => 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
// partners in one row: former partners to the left, current to the right, so each marriage reads as its own pair
const rowOf = p => {
  const seen = new Set([p.id]), ss = spousesOf(p).filter(x => !seen.has(x.id)); ss.forEach(x => seen.add(x.id));
  const sub = x => { const o = []; spousesOf(x).forEach(y => { if (!seen.has(y.id)) { seen.add(y.id); o.push(y, ...sub(y)); } }); return o; };
  const half = Math.floor(ss.length / 2), anyF = ss.some(x => tieFormer(p, x)), left = anyF ? ss.filter(x => tieFormer(p, x)) : ss.slice(0, half), right = anyF ? ss.filter(x => !tieFormer(p, x)) : ss.slice(half);
  return [...left.flatMap(x => [...sub(x).reverse(), x]), p, ...right.flatMap(x => [x, ...sub(x)])];
};
const ancestors = p => { const st = new Set(), go = x => realParents(x).forEach(y => { if (!st.has(y.id)) { st.add(y.id); go(y); } }); go(p); return st; };
const descendants = p => { const st = new Set(), go = x => kidsOf(x).forEach(y => { if (!st.has(y.id)) { st.add(y.id); go(y); } }); go(p); return st; };

// ---- layout: one row per generation, partners side by side, children centred under their parents
let order = {};
function layout() {
  // 1. households: everyone joined by partner links shares a row block
  const par = {}, f = i => par[i] === i ? i : (par[i] = f(par[i]));
  PEOPLE.forEach(p => par[p.id] = p.id);
  PEOPLE.forEach(p => { if (p.spouse && byId[p.spouse]) par[f(p.id)] = f(p.spouse); });
  const gm = {}; PEOPLE.forEach(p => (gm[f(p.id)] = gm[f(p.id)] || []).push(p));
  units = Object.values(gm).map(ms => {
    const hub = ms.slice().sort((a, b) => (realParents(b).length ? 1 : 0) - (realParents(a).length ? 1 : 0) || spousesOf(b).length - spousesOf(a).length)[0];
    const row = ms.length > 1 ? rowOf(hub) : [hub]; ms.forEach(m => { if (!row.includes(m)) row.push(m); });
    return {row, w: row.length * CW + (row.length - 1) * PG, x: 0, g: 0, par: new Set(), kids: new Set()};
  });
  uOf = {}; kOf = {}; units.forEach(u => u.row.forEach((m, k) => { uOf[m.id] = u; kOf[m.id] = k; }));
  PEOPLE.forEach(c => realParents(c).forEach(p => { const a = uOf[p.id], b = uOf[c.id]; if (a !== b) { b.par.add(a); a.kids.add(b); } }));
  // 2. generations: below every parent, and as close above the children as possible, so nobody is stranded rows away from their family
  const down = () => { for (let it = 0; it < units.length + 2; it++) { let ch = false; units.forEach(u => u.par.forEach(p => { if (u.g < p.g + 1 && p.g < 80) { u.g = p.g + 1; ch = true; } })); if (!ch) return; } };
  // pull(Math.max) also lines brothers and sisters up in one row; it can't settle if relatives married across generations, then pull(Math.min) does
  const pull = pick => { units.forEach(u => u.g = 0); down(); for (let it = 0; it < units.length + 2; it++) { let ch = false; units.forEach(u => { if (!u.kids.size) return; const m = pick(...[...u.kids].map(k => k.g)) - 1; if (m > u.g) { u.g = m; ch = true; } }); if (!ch) return true; down(); if (units.some(u => u.g > units.length)) return false; } return false; };
  if (!pull(Math.max)) pull(Math.min);
  const g0 = Math.min(...units.map(u => u.g)); units.forEach(u => u.g -= g0);
  // 3. sibling groups: children who share the same parents
  const gk = {}; groups = [];
  PEOPLE.slice().sort(byBorn).forEach(c => { const ps = realParents(c); if (!ps.length) return; const k = ps.map(p => p.id).sort().join('|'); if (!gk[k]) { gk[k] = {ps, kids: []}; groups.push(gk[k]); } gk[k].kids.push(c); });
  const cx = p => uOf[p.id].x + kOf[p.id] * (CW + PG) + CW / 2;
  const ax = g => g.ps.reduce((t, p) => t + cx(p), 0) / g.ps.length;
  const gOf = {}; groups.forEach(g => g.kids.forEach(c => gOf[c.id] = g));
  const parentDes = u => { let s = 0, n = 0; u.row.forEach((m, k) => { const g = gOf[m.id]; if (g && uOf[g.ps[0].id] !== u) { s += ax(g) - (k * (CW + PG) + CW / 2); n++; } }); return n ? s / n : null; };
  const childDes = u => { let s = 0, n = 0; groups.forEach(g => { if (uOf[g.ps[0].id] !== u) return; const t = g.kids.reduce((a, c) => a + cx(c), 0) / g.kids.length, off = ax(g) - u.x; s += (t - off) * g.kids.length; n += g.kids.length; }); return n ? s / n : null; };
  // 4. starting order: walk down from the biggest family
  const size = u => { const st = new Set(), go = x => x.kids.forEach(k => { if (!st.has(k)) { st.add(k); go(k); } }); go(u); return st.size; };
  rows = []; const seen = new Set();
  const visit = u => { if (seen.has(u)) return; seen.add(u); (rows[u.g] = rows[u.g] || []).push(u); [...u.kids].sort((a, b) => byBorn(a.row.find(m => gOf[m.id]) || a.row[0], b.row.find(m => gOf[m.id]) || b.row[0])).forEach(visit); };
  units.filter(u => !u.par.size).sort((a, b) => size(b) - size(a)).forEach(visit); units.forEach(visit);
  for (let i = 0; i < rows.length; i++) rows[i] = rows[i] || [];
  rows.forEach(r => { let x = 0; r.forEach(u => { u.x = x; x += u.w + GD; }); });
  const gap = (a, b) => [...a.par].some(p => b.par.has(p)) ? GS : GD;
  // keep the order, put everyone as close to where they want to be as the row allows, with no overlaps
  const place = (r, des) => {
    const bl = [];
    r.forEach((u, i) => {
      let b = {us: [u], off: [0], w: u.w, sum: des[i], n: 1};
      while (bl.length) {
        const p = bl[bl.length - 1], sh = p.w + gap(p.us[p.us.length - 1], b.us[0]);
        if (p.sum / p.n + sh <= b.sum / b.n) break;
        bl.pop(); p.us.push(...b.us); p.off.push(...b.off.map(o => o + sh)); p.sum += b.sum - sh * b.n; p.n += b.n; p.w = sh + b.w; b = p;
      }
      bl.push(b);
    });
    bl.forEach(b => b.us.forEach((u, k) => u.x = b.sum / b.n + b.off[k]));
  };
  // order a row by where everyone wants to be, but never let another family in between brothers and sisters
  const mid = (u, des) => des.get(u) + u.w / 2, mean = a => a.reduce((t, v) => t + v, 0) / a.length;
  const arrange = (r, des) => {
    const fam = new Map();
    r.forEach(u => { const home = [...u.par].sort((a, b) => b.kids.size - a.kids.size)[0] || u; if (!fam.has(home)) fam.set(home, []); fam.get(home).push(u); });
    const fs = [...fam].map(([home, us]) => ({home, us, m: mean(us.map(u => mid(u, des)))})).sort((a, b) => a.m - b.m);
    // someone who married into another family in this row stands at the end nearest to it
    const side = (u, f) => { const o = [...u.par].find(p => p !== f.home); return !o ? 0 : o.x + o.w / 2 < f.home.x + f.home.w / 2 ? -1 : 1; };
    return fs.flatMap(f => f.us.sort((a, b) => side(a, f) - side(b, f) || mid(a, des) - mid(b, des)));
  };
  const settle = (from, to) => {
    for (let it = from; it < to; it++) {
      const down = it % 2 === 0, both = it >= 20, seq = down ? rows.keys() : [...rows.keys()].reverse();
      for (const i of seq) {
        const r = rows[i]; if (!r.length) continue; const des = new Map();
        r.forEach(u => { const a = parentDes(u), b = childDes(u); des.set(u, both ? (a != null && b != null ? (a + b) / 2 : a ?? b ?? u.x) : down ? a ?? b ?? u.x : b ?? a ?? u.x); });
        if (it < 14) rows[i] = arrange(r, des);
        place(rows[i], rows[i].map(u => des.get(u)));
      }
    }
  };
  // how badly families are pulled apart: the width of every parents-and-children group, plus a lot for each outsider standing between siblings
  const spread = () => {
    let t = 0;
    groups.forEach(g => {
      const xs = [...g.ps, ...g.kids].map(cx); t += Math.max(...xs) - Math.min(...xs);
      const home = uOf[g.ps[0].id], own = new Set(g.kids.map(c => uOf[c.id]));
      rows.forEach(r => { const at = r.map((u, i) => own.has(u) ? i : -1).filter(i => i >= 0); if (at.length > 1) for (let i = at[0]; i < at[at.length - 1]; i++) if (!r[i].par.has(home)) t += 900; });
    });
    return t;
  };
  const take = () => ({rows: rows.map(r => r.slice()), x: units.map(u => u.x), row: units.map(u => u.row), s: spread()});
  const put = b => { rows = b.rows.map(r => r.slice()); units.forEach((u, i) => { u.x = b.x[i]; u.row = b.row[i]; u.row.forEach((m, k) => kOf[m.id] = k); }); };
  // turn a couple around when their own parents stand the other way round
  const turn = () => units.forEach(u => {
    const own = u.row.filter(m => gOf[m.id] && uOf[gOf[m.id].ps[0].id] !== u); if (own.length < 2) return;
    if (ax(gOf[own[0].id]) > ax(gOf[own[own.length - 1].id])) { u.row = u.row.slice().reverse(); u.row.forEach((m, k) => kOf[m.id] = k); }
  });
  // finding the best order takes a moment, so only do it again when the family links have changed
  const key = PEOPLE.map(p => [p.id, p.parent, p.parent2, p.spouse, p.solo, p.former, yr(p.born)].join()).sort().join(';');
  let best;
  if (key === order.key) { const at = Object.fromEntries(units.map(u => [u.row.map(m => m.id).sort().join(), u])); rows = order.rows.map(r => r.map(o => { const u = at[o.ids.slice().sort().join()]; u.x = o.x; u.row = o.ids.map(i => byId[i]); u.row.forEach((m, k) => kOf[m.id] = k); return u; })); }
  else {
    // try a few starting points and keep the one that holds families closest together
    settle(0, 30); best = take();
    for (let n = 0; n < 4; n++) { turn(); if (n % 2) rows.forEach(r => { r.reverse(); let x = 0; r.forEach(u => { u.x = x; x += u.w + GD; }); }); settle(0, 30); const t = take(); if (t.s < best.s - 1) best = t; }
    put(best);
    // then swap neighbours, one person or one whole set of siblings at a time, while that brings families closer
    const runs = r => { const o = []; r.forEach(u => { const l = o[o.length - 1]; if (l && [...u.par].some(p => l.every(x => x.par.has(p)))) l.push(u); else o.push([u]); }); return o; };
    let left = 400;
    for (let better = true; better && left > 0;) {
      better = false;
      const attempt = change => { if (left-- <= 0) return; change(); settle(20, 30); const t = take(); if (t.s < best.s - 1) { best = t; better = true; } else put(best); };
      for (let i = 0; i < rows.length; i++) {
        for (let k = 0; k < runs(rows[i]).length - 1; k++) attempt(() => { const o = runs(rows[i]); [o[k], o[k + 1]] = [o[k + 1], o[k]]; rows[i] = o.flat(); });
        for (let k = 0; k < rows[i].length - 1; k++) attempt(() => { const r = rows[i]; [r[k], r[k + 1]] = [r[k + 1], r[k]]; });
        for (let k = 0; k < rows[i].length; k++) if (rows[i][k].row.length > 1) attempt(() => { const u = rows[i][k]; u.row = u.row.slice().reverse(); u.row.forEach((m, j) => kOf[m.id] = j); });
      }
    }
    order = {key, rows: rows.map(r => r.map(u => ({ids: u.row.map(m => m.id), x: u.x})))};
  }
  const x0 = Math.min(...units.map(u => u.x)); units.forEach(u => u.x -= x0);
  pos = {}; PEOPLE.forEach(p => { const u = uOf[p.id]; pos[p.id] = {x: u.x + kOf[p.id] * (CW + PG), y: u.g * RH}; });
  bounds = {x0: 0, y0: 0, x1: Math.max(...units.map(u => u.x + u.w)), y1: (rows.length - 1) * RH + CH};
  // 5. family lines: everyone keeps the colour of the line they were born into
  const lin = (p, n = 0) => n > 60 ? p.id : p.parent && byId[p.parent] ? lin(byId[p.parent], n + 1) : p.spouse && byId[p.spouse] ? lin(byId[p.spouse], n + 1) : p.id;
  BR = {}; PEOPLE.forEach(p => BR[p.id] = lin(p));
  const cnt = {}; PEOPLE.forEach(p => cnt[BR[p.id]] = (cnt[BR[p.id]] || 0) + 1);
  const nm = r => r.name.replace(/\(.*?\)/g, '').replace(/\s+/g, ' ').trim();
  BRL = Object.keys(cnt).sort((a, b) => cnt[b] - cnt[a]).map((id, i) => { const w = nm(byId[id]).split(' '); return {id, hue: HUES[i % HUES.length], n: cnt[id], name: w[w.length - 1]}; });
  BRL.forEach(b => { if (BRL.filter(x => x.name === b.name).length > 1) b.name = nm(byId[b.id]); });
  BRI = {}; BRL.forEach(b => BRI[b.id] = b);
}

// ---- drawing
const view = $('#view'), world = $('#world'), wiresEl = $('#wires'), cardsEl = $('#cards'), gensEl = $('#gens');
const hueOf = id => (BRI[BR[id]] || {hue: 120}).hue;
const photoCache = {};
// kind is 'thumbs' (small, for circles and galleries) or 'photos' (full size)
function loadPhoto(id, kind) {
  const k = kind + '/' + id;
  return photoCache[k] = photoCache[k] || fb.getDoc(fb.doc(db, kind, id)).then(s => { if (!s.exists()) throw new Error('missing photo'); return s.data().d; }).catch(e => { delete photoCache[k]; throw e; });
}
const showPhoto = (im, id, kind, fail) => loadPhoto(id, kind).then(d => { im.src = d; }, fail || (() => {}));
function setAvatar(n, p) { n.replaceChildren(); const id = (p.photos || [])[0]; if (id) { const im = el('img'); im.alt = ''; n.textContent = initials(p.name); showPhoto(im, id, 'thumbs'); im.onload = () => n.replaceChildren(im); } else n.textContent = initials(p.name); }
const NS = 'http://www.w3.org/2000/svg';
let wireList = [];
function draw() {
  cardsEl.replaceChildren(); cards = {};
  PEOPLE.forEach(p => {
    const b = el('button', 'p' + (p.died ? ' gone' : '')), av = el('span', 'av'), w = el('span');
    setAvatar(av, p); w.append(el('b', '', p.name), el('small', '', years(p))); b.append(av, w);
    b.style.cssText = `left:${pos[p.id].x}px;top:${pos[p.id].y}px;--h:${hueOf(p.id)}`; b.type = 'button';
    b.setAttribute('aria-label', p.name + (years(p) ? ', ' + years(p) : '') + (p.maybe ? ', not confirmed' : p.check ? ', may need a correction' : ''));
    if (spec) b.classList.add(p.maybe ? 'maybe' : 'known'); if (spec && p.check) b.classList.add('check');
    b.onclick = () => { if (!moved) select(p.id); };
    cardsEl.append(b); cards[p.id] = b;
  });
  wiresEl.replaceChildren(); wireList = [];
  wiresEl.setAttribute('width', bounds.x1 + 40); wiresEl.setAttribute('height', bounds.y1 + 40);
  const add = (d, cls, ids) => { const pth = document.createElementNS(NS, 'path'); pth.setAttribute('d', d); if (cls) pth.setAttribute('class', cls); wiresEl.append(pth); wireList.push({el: pth, ids, cls}); };
  // partner links
  PEOPLE.forEach(p => { const s = p.spouse && byId[p.spouse]; if (!s) return; const a = pos[p.id], b = pos[s.id]; if (uOf[p.id] !== uOf[s.id]) return;
    const l = Math.min(a.x, b.x) + CW, r = Math.max(a.x, b.x), y = a.y + CH / 2, gapN = Math.abs(kOf[p.id] - kOf[s.id]);
    add(gapN > 1 ? `M${l} ${y - 8}H${l + 6}V${a.y - 10}H${r - 6}V${y - 8}H${r}` : `M${l} ${y}H${r}`, 'pt' + (p.former ? ' fm' : ''), [p.id, s.id]); });
  // children, each with its own line from the parents' link down to their card
  const byRow = {};
  groups.forEach(g => { const pg = uOf[g.ps[0].id].g; (byRow[pg] = byRow[pg] || []).push(g); });
  Object.values(byRow).forEach(gs => {
    // sibling groups whose lines would run side by side each get their own level
    const lanes = [], sp = g => { const xs = [...g.ps.map(cxOf), ...g.kids.map(cxOf)]; return [Math.min(...xs) - 6, Math.max(...xs) + 6]; };
    gs.sort((a, b) => sp(a)[0] - sp(b)[0]).forEach(g => { const [l, r] = sp(g); let k = lanes.findIndex(e => e < l); if (k < 0) { k = lanes.length; lanes.push(r); } else lanes[k] = r; g.lane = k; });
    gs.forEach(g => {
    const pg = uOf[g.ps[0].id].g, top = pg * RH, bus = top + CH + (RH - CH) / 2 + (g.lane - (lanes.length - 1) / 2) * 14;
    const adj = g.ps.length === 2 && uOf[g.ps[0].id] === uOf[g.ps[1].id] && Math.abs(kOf[g.ps[0].id] - kOf[g.ps[1].id]) === 1;
    const ax = g.ps.reduce((t, p) => t + cxOf(p), 0) / g.ps.length;
    const startD = adj ? `M${ax} ${top + CH / 2}V${bus}` : g.ps.map(p => `M${cxOf(p)} ${top + CH}V${bus}H${ax}`).join('');
    g.kids.forEach(c => { const cx = cxOf(c), cy = pos[c.id].y; add(`${startD}M${ax} ${bus}H${cx}V${cy}`, '', [c.id, ...g.ps.map(p => p.id)]); });
  }); });
  // generation bands and labels
  const bands = $('#bands'); bands.replaceChildren(); gensEl.replaceChildren(); $('#wgens').replaceChildren();
  rows.forEach((r, g) => {
    if (g % 2 === 0) { const d = el('div'); d.style.cssText = `top:${g * RH - (RH - CH) / 2}px;height:${RH}px`; bands.append(d); }
    const ys = PEOPLE.filter(p => uOf[p.id].g === g).map(p => yr(p.born)).filter(Boolean), lab = el('div');
    const dec = y => Math.floor(y / 10) * 10 + 's', span = ys.length ? (dec(Math.min(...ys)) === dec(Math.max(...ys)) ? dec(Math.min(...ys)) : `${dec(Math.min(...ys))}–${dec(Math.max(...ys))}`) : '';
    lab.append(el('b', '', `Gen ${rows.length - g}`), el('span', 'y', span ? ' · ' + span : '')); lab.dataset.g = g; gensEl.append(lab);
    const wl = el('div', '', `Gen ${rows.length - g}`); if (span) wl.append(el('small', '', span)); wl.style.top = (g * RH + 10) + 'px'; $('#wgens').append(wl);
  });
}
const cxOf = p => pos[p.id].x + CW / 2;
function paintState() {
  const qy = $('#find').value.trim().toLowerCase();
  kin = sel && byId[sel] ? new Set([sel, ...ancestors(byId[sel]), ...descendants(byId[sel]), ...spousesOf(byId[sel]).map(x => x.id)]) : null;
  const step = new Set(kin ? [...stepParentsOf(byId[sel]), ...stepKidsOf(byId[sel])].map(x => x.id).filter(i => !kin.has(i)) : []);
  Object.entries(cards).forEach(([id, c]) => {
    const p = byId[id], hit = qy && (p.name + ' ' + (p.maiden || '') + ' ' + (p.note || '')).toLowerCase().includes(qy);
    c.classList.toggle('sel', id === sel); c.classList.toggle('kin', !!kin && kin.has(id) && id !== sel);
    c.classList.toggle('hit', !!hit); c.classList.toggle('step', step.has(id));
    c.classList.toggle('dim', kin ? !kin.has(id) && !step.has(id) : (!!qy && !hit) || (!!fcs && BR[id] !== fcs));
    c.classList.toggle('lit', !kin && !!fcs && BR[id] === fcs);
  });
  wireList.forEach(w => {
    const on = kin && w.ids.every(i => kin.has(i)) && (w.cls || kin.has(w.ids[0]) && (w.ids[0] === sel || descendants(byId[sel]).has(w.ids[0]) || ancestors(byId[sel]).has(w.ids[1]) || w.ids.slice(1).includes(sel)));
    const off = kin ? !on : !!fcs && !w.ids.every(i => BR[i] === fcs);
    w.el.classList.toggle('on', !!on && !w.cls); w.el.classList.toggle('off', !!off);
    const lit = !kin && !!fcs && !off; w.el.classList.toggle('lit', lit); if (lit) w.el.style.setProperty('--h', BRI[fcs].hue);
  });
}

// ---- moving around
const V = {s: 1, tx: 0, ty: 0}, GL = {s: 1, tx: 0, ty: 0}; let anim = false, moved = false;
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
function apply() {
  world.style.transform = `translate(${V.tx}px,${V.ty}px) scale(${V.s})`;
  world.classList.toggle('far', V.s < .5);
  [...gensEl.children].forEach(d => { const g = +d.dataset.g; d.style.top = (V.ty + (g * RH + CH / 2) * V.s) + 'px'; d.hidden = RH * V.s < 22; });
}
function tick() {
  const k = .2; V.s += (GL.s - V.s) * k; V.tx += (GL.tx - V.tx) * k; V.ty += (GL.ty - V.ty) * k;
  if (Math.abs(GL.s - V.s) < .001 && Math.abs(GL.tx - V.tx) < .5 && Math.abs(GL.ty - V.ty) < .5) { Object.assign(V, GL); anim = false; }
  apply(); if (anim) requestAnimationFrame(tick);
}
function go(s, tx, ty, now) { Object.assign(GL, {s, tx, ty}); if (now || reduced) { Object.assign(V, GL); anim = false; apply(); return; } if (!anim) { anim = true; requestAnimationFrame(tick); } }
const clampS = s => Math.max(.12, Math.min(1.6, s));
function area() {
  const w = view.clientWidth, h = view.clientHeight, top = $('#bar').offsetHeight + ($('#legend').hidden ? 0 : $('#legend').offsetHeight) + 14;
  const wide = w > 760, cardOn = !$('#card').hidden, cardH = cardOn && !wide ? $('#card').offsetHeight + 16 : 0;
  return {l: w < 640 ? 16 : 92, t: top, r: cardOn && wide ? 420 : w < 640 ? 16 : 74, b: cardH || 70, w, h};
}
function fitBox(b, maxS = 1.1) {
  setOrigin(); const A = area(), aw = A.w - A.l - A.r, ah = A.h - A.t - A.b, bw = b.x1 - b.x0 + 40, bh = b.y1 - b.y0 + 40;
  const s = clampS(Math.min(maxS, aw / bw, ah / bh * (tilted ? 1.35 : 1)) * (tilted ? .92 : 1));
  go(s, A.l + aw / 2 - (b.x0 + b.x1) / 2 * s, A.t + ah / 2 - (b.y0 + b.y1) / 2 * s);
  return s;
}
function centerOn(ids, s) {
  const ps = ids.map(i => pos[i]).filter(Boolean); if (!ps.length) return; setOrigin(); const A = area();
  const x = ps.reduce((t, q) => t + q.x + CW / 2, 0) / ps.length, y = ps.reduce((t, q) => t + q.y + CH / 2, 0) / ps.length;
  go(s, A.l + (A.w - A.l - A.r) / 2 - x * s, A.t + (A.h - A.t - A.b) / 2 - y * s);
}
const boxOf = ids => { const ps = ids.map(i => pos[i]).filter(Boolean); return {x0: Math.min(...ps.map(q => q.x)), y0: Math.min(...ps.map(q => q.y)), x1: Math.max(...ps.map(q => q.x + CW)), y1: Math.max(...ps.map(q => q.y + CH))}; };
function home() {
  if (!PEOPLE.length) return;
  if (fcs) return fitBox(boxOf(PEOPLE.filter(p => BR[p.id] === fcs).map(p => p.id)));
  const A = area(), s = Math.min(1.1, (A.w - A.l - A.r) / (bounds.x1 + 40), (A.h - A.t - A.b) / (bounds.y1 + 40) * (tilted ? 1.35 : 1));
  if (s >= .42) return fitBox(bounds);
  // too big to read on this screen: start on the most connected person and their close family
  let best = PEOPLE[0], bn = -1; PEOPLE.forEach(p => { const n = ancestors(p).size + descendants(p).size; if (n > bn) { bn = n; best = p; } });
  const near = [best, ...spousesOf(best), ...sibsOf(best)].map(p => p.id);
  const b = boxOf(near), A2 = area(); centerOn(near, Math.max(.55, Math.min(.9, (A2.w - A2.l - A2.r) / (b.x1 - b.x0 + 40))));
}
const zoomAt = (f, x, y) => { const s = clampS(GL.s * f), r = s / GL.s; go(s, x - (x - GL.tx) * r, y - (y - GL.ty) * r, true); };
const ptrs = new Map(); let pinch = 0, sx = 0, sy = 0;
view.addEventListener('pointerdown', e => { if (e.button > 0) return; ptrs.set(e.pointerId, [e.clientX, e.clientY]); if (ptrs.size === 1) { moved = false; sx = e.clientX; sy = e.clientY; } view.classList.add('drag'); pinch = 0; anim = false; Object.assign(GL, V); });
addEventListener('pointermove', e => {
  if (!ptrs.has(e.pointerId)) return; const p = ptrs.get(e.pointerId), dx = e.clientX - p[0], dy = e.clientY - p[1];
  ptrs.set(e.pointerId, [e.clientX, e.clientY]);
  if (ptrs.size === 1) { if (Math.hypot(e.clientX - sx, e.clientY - sy) > 6) moved = true; if (moved) go(GL.s, GL.tx + dx, GL.ty + dy * (tilted ? 1.7 : 1), true); }
  else if (ptrs.size === 2) { const [a, b] = [...ptrs.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]), mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2; if (pinch) { if (tilted) zc(d / pinch); else zoomAt(d / pinch, mx, my); } pinch = d; moved = true; }
});
const up = e => { if (!ptrs.delete(e.pointerId)) return; pinch = 0; if (!ptrs.size) { view.classList.remove('drag'); setTimeout(() => moved = false, 0); } };
addEventListener('pointerup', up); addEventListener('pointercancel', up);
view.addEventListener('click', e => { if (!moved && !e.target.closest('.p')) closeCard(); });
view.addEventListener('wheel', e => {
  e.preventDefault(); anim = false; Object.assign(GL, V);
  if (e.ctrlKey || (e.deltaMode !== 0) || (Math.abs(e.deltaY) >= 40 && !e.deltaX)) { const f = Math.exp(-e.deltaY * (e.ctrlKey ? .01 : .0015)); if (tilted) zc(f); else zoomAt(f, e.clientX, e.clientY); }
  else go(GL.s, GL.tx - e.deltaX, GL.ty - e.deltaY * (tilted ? 1.7 : 1), true);
}, {passive: false});
const zc = f => { const A = area(); zoomAt(f, A.l + (A.w - A.l - A.r) / 2, A.t + (A.h - A.t - A.b) / 2); };
let tilted = false;
const setOrigin = () => { const A = area(); $('#tilt').style.transformOrigin = `${A.l + (A.w - A.l - A.r) / 2}px ${A.t + (A.h - A.t - A.b) / 2}px`; };
$('#tlt').onclick = e => { tilted = !tilted; e.currentTarget.setAttribute('aria-pressed', String(tilted)); setOrigin(); view.classList.toggle('tilted', tilted); try { localStorage.setItem('tree3d', tilted ? '1' : ''); } catch (err) {} if (!sel) home(); };
try { if (localStorage.getItem('tree3d')) { tilted = true; $('#tlt').setAttribute('aria-pressed', 'true'); view.classList.add('tilted'); } } catch (err) {}
$('#zin').onclick = () => zc(1.3); $('#zout').onclick = () => zc(1 / 1.3);
$('#fit').onclick = () => { fcs = null; renderLegend(); closeCard(true); paintState(); fitBox(bounds); };
addEventListener('resize', () => { setOrigin(); if (PEOPLE.length) apply(); });
addEventListener('keydown', e => {
  if (e.key === 'Escape') { if (!$('#wiz').hidden) return wizClose(); if (!$('#lb').hidden) return closeLb(); if (!$('#modal').hidden) return closeForm(); return closeCard(); }
  if (/INPUT|TEXTAREA|SELECT/.test(e.target.tagName) || !$('#modal').hidden || !$('#wiz').hidden) return;
  const m = {ArrowLeft: [60, 0], ArrowRight: [-60, 0], ArrowUp: [0, 60], ArrowDown: [0, -60]}[e.key];
  if (m) { e.preventDefault(); go(GL.s, GL.tx + m[0], GL.ty + m[1]); }
  if (e.key === '+' || e.key === '=') zc(1.25); if (e.key === '-') zc(.8);
});

// ---- status, the person card
function setStatus(t, err) { const s = $('#status'); s.hidden = !t; s.textContent = t || ''; s.className = err ? 'err' : ''; }
function chip(p) { const b = el('button', '', first(p)); b.type = 'button'; b.title = p.name; b.onclick = () => select(p.id); return b; }
function relBlock(label, people) { if (!people.length) return null; const d = el('div', 'rel', label), c = el('div', 'chips'); people.forEach(p => c.append(chip(p))); d.append(c); return d; }
function partnerBlocks(p) { const sp = spousesOf(p), cur = sp.filter(x => !tieFormer(p, x)), old = sp.filter(x => tieFormer(p, x)); return [relBlock(cur.length > 1 ? 'Partners' : 'Partner', cur), relBlock(old.length > 1 ? 'Former partners' : 'Former partner', old)]; }
function childBlocks(p) {
  const ss = spousesOf(p), ks = kidsOf(p).sort(byBorn); if (ss.length < 2) return [relBlock('Children', ks), relBlock('Step-children', stepKidsOf(p))];
  const out = ss.map(sp => relBlock(`Children with ${fnL(sp, ss)}`, ks.filter(c => realParents(c).includes(sp))));
  out.push(relBlock('Children, other parent not in the tree', ks.filter(c => !ss.some(sp => realParents(c).includes(sp)))), relBlock('Step-children', stepKidsOf(p)));
  return out;
}
function removal(p) {
  const R = new Set([p.id]); let grew = true; const add = x => { if (!R.has(x.id)) { R.add(x.id); grew = true; } };
  while (grew) { grew = false; PEOPLE.forEach(x => { if (x.spouse && R.has(x.spouse) && !realParents(x).length && !kidsOf(x).some(k => !R.has(k.id))) add(x); }); }
  return [...R];
}
function select(id, keepCam) {
  const p = byId[id]; if (!p) return; sel = id; if (spec) return specCard(p, keepCam);
  const c = $('#card'); c.hidden = false; c.replaceChildren();
  const x = el('button', '', '×'); x.id = 'close'; x.type = 'button'; x.setAttribute('aria-label', 'Close'); x.onclick = () => closeCard();
  const top = el('div', 'top'), t = el('div'), av = el('span', 'av'); setAvatar(av, p); av.style.setProperty('--h', hueOf(id)); av.style.background = `hsl(${hueOf(id)} 50% var(--avl))`;
  t.append(el('h2', '', p.name), ...(p.maiden ? [el('div', 'yrs', `née ${p.maiden}`)] : []), ...(years(p) ? [el('div', 'yrs', years(p))] : [])); top.append(av, t);
  c.append(x, top); if (p.note) c.append(el('p', 'note', p.note));
  if ((p.photos || []).length) { const g = el('div', 'gal'); p.photos.forEach((pid, i) => { const b = el('button'), im = el('img'); im.alt = ''; showPhoto(im, pid, 'thumbs'); b.type = 'button'; b.setAttribute('aria-label', `Open photo ${i + 1} of ${p.name}`); b.append(im); b.onclick = () => openLb(p.id, i); g.append(b); }); c.append(g); }
  [relBlock('Child of', realParents(p)), relBlock('Step-parent', stepParentsOf(p)), ...partnerBlocks(p), relBlock('Siblings', sibsOf(p).sort(byBorn)), relBlock('Half-siblings', halfOf(p).sort(byBorn)), relBlock('Step-siblings', stepSibsOf(p).sort(byBorn)), ...childBlocks(p)].forEach(b => b && c.append(b));
  const k = el('div', 'key'); k.append(el('i'), el('span', '', `Blue lines show ${first(p)}’s direct ancestors and descendants.`)); c.append(k);
  if (stepParentsOf(p).length || stepKidsOf(p).length) { const d = el('div', 'key'); d.append(el('i', 'dash'), el('span', '', 'Dashed cards are step-parents and step-children.')); c.append(d); }
  const a = el('div', 'acts'), more = el('div', 'acts sub'), adder = box => (txt, fn, cls) => { const b = el('button', 'pill' + (cls ? ' ' + cls : ''), txt); b.type = 'button'; b.onclick = fn; box.append(b); return b; };
  const add = adder(a), extra = adder(more);
  add('Edit details', () => openForm({mode: 'edit', id}), 'pri');
  add('Add a relative', () => relativeFlow(id));
  add('Add photos', () => { $('#picker').dataset.id = id; $('#picker').value = ''; $('#picker').click(); });
  const mb = add(moreOpen ? 'Less' : 'More…', () => { moreOpen = !moreOpen; more.hidden = !moreOpen; mb.textContent = moreOpen ? 'Less' : 'More…'; mb.setAttribute('aria-expanded', String(moreOpen)); });
  mb.setAttribute('aria-expanded', String(moreOpen)); more.hidden = !moreOpen;
  extra('Guided questions', () => wizOpen(id));
  extra('Change parents or partner', () => famOpen(id));
  if (stepChoices(p).length) extra('Parent or step-parent?', () => stepOpen(id));
  extra('Merge with a duplicate', () => mergePick(id));
  if (p.spouse) extra(p.former ? 'Mark as current partner' : 'Mark as former partner', () => { if (p.former) delete p.former; else p.former = 1; commit([p]); refresh(); select(id, true); });
  const n = removal(p).length, d = extra(n > 1 ? `Delete ${n} people` : 'Delete', () => { if (!d.dataset.arm) { d.dataset.arm = 1; d.textContent = n > 1 ? `Yes, delete all ${n}` : 'Yes, delete'; return; } removePeople(removal(p)); }, 'warn');
  c.append(a, more);
  $('#hint').hidden = true; paintState();
  if (!keepCam) centerOn([id], Math.max(GL.s, .85));
}
function relativeFlow(id) {
  const p = byId[id], go = fn => () => { wizClose(); fn(); }, ch = [
    ['Child', go(() => addChildFlow(id))],
    [spousesOf(p).length ? 'Another partner' : 'Partner', go(() => openForm({mode: 'add', rel: 'partner', of: id}))],
    ['Brother or sister', go(() => openForm({mode: 'add', rel: 'sibling', of: id}))]];
  if (!p.parent) ch.push(['Parent', go(() => openForm({mode: 'add', rel: 'parent', of: id}))]);
  else if (realParents(p).length === 1) ch.push(['Other parent', go(() => openForm({mode: 'add', rel: 'parent2', of: id}))]);
  if (realParents(p).length) ch.push(['Half-brother or half-sister', () => addHalfSibling(id)], ['Step-brother or step-sister', () => addStepSibling(id)], ['Step-parent', () => addStepParent(id)]);
  if (curPartners(p).length) ch.push(['Stepchild', () => addStepChild(id)]);
  wizShow({h: `Who do you want to add for ${first(p)}?`, chips: ch, btns: [['Cancel', wizClose]]});
}
function closeCard(quiet) { if (!sel) return; sel = null; $('#card').hidden = true; $('#hint').hidden = false; paintState(); }

// ---- editing
let ctx = null;
function openForm(c) {
  ctx = c; const f = $('#pf'), p = c.mode === 'edit' ? byId[c.id] : null, of = c.of && byId[c.of];
  $('#mt').textContent = p ? `Edit ${p.name}` : c.ex && c.ex.as ? c.ex.as : c.rel === 'first' ? 'Add the first person' : c.rel === 'child' ? `Add a child of ${of.name}` : c.rel === 'partner' ? `Add a partner for ${of.name}` : c.rel === 'sibling' ? `Add a sibling of ${of.name}` : `Add ${c.rel === 'parent2' ? 'the other' : 'a'} parent of ${of.name}`;
  f.name.value = p ? p.name : ''; f.maiden.value = p ? p.maiden || '' : ''; f.born.value = p ? p.born || '' : ''; f.died.value = p ? p.died || '' : ''; f.note.value = p ? p.note || '' : '';
  c.was = p ? {name: p.name, maiden: p.maiden || '', born: p.born || '', died: p.died || '', note: p.note || ''} : null;
  $('#modal').hidden = false; f.name.focus();
}
const closeForm = () => { $('#modal').hidden = true; ctx = null; };
$('#cancel').onclick = closeForm;
$('#pf').addEventListener('submit', e => {
  e.preventDefault(); const f = e.target, v = {name: f.name.value.trim(), maiden: f.maiden.value.trim(), born: f.born.value.trim(), died: f.died.value.trim(), note: f.note.value.trim()}; if (!v.name || !ctx) return;
  const ops = []; let focus = null;
  if (ctx.mode === 'edit') { const p = byId[ctx.id]; if (!p) { closeForm(); return setStatus('Someone else just removed this person.', true); }
    // only touch what was changed here, so two people editing at once don’t undo each other
    let ch = false; Object.keys(v).forEach(k => { if (v[k] !== ctx.was[k]) { p[k] = v[k]; ch = true; } }); if (!p.maiden) delete p.maiden; focus = p.id; if (!ch) { closeForm(); return select(focus, true); } ops.push(p); }
  else { if (ctx.of && !byId[ctx.of]) { closeForm(); return setStatus('Someone else just removed this person.', true); } const r = addRel(ctx.rel, ctx.of, v, ctx.ex || {}); focus = r.np.id; ops.push(...r.ops); }
  closeForm(); commit(ops); refresh(); select(focus);
});
$('#seedFirst').onclick = () => openForm({mode: 'add', rel: 'first'});
function removePeople(ids) {
  const set = new Set(ids), lost = PEOPLE.filter(x => !set.has(x.id) && (p2Of(x) && set.has(p2Of(x).id)));
  PEOPLE = PEOPLE.filter(p => !set.has(p.id));
  const fix = PEOPLE.filter(x => lost.includes(x) || set.has(x.parent) || (x.spouse && set.has(x.spouse)));
  fix.forEach(x => {
    if (x.spouse && set.has(x.spouse)) { delete x.spouse; delete x.former; }
    let a = set.has(x.parent) ? '' : x.parent, b = lost.includes(x) ? '-' : x.parent2;
    if (!a && b && b !== '-') { a = b; b = '-'; delete x.solo; }
    if (!a) { delete x.parent; delete x.parent2; delete x.solo; } else { x.parent = a; if (b) x.parent2 = b; else delete x.parent2; }
  });
  sel = null; $('#card').hidden = true; $('#hint').hidden = false; commit(fix, ids); refresh();
}
function addRel(rel, of, v, ex) {
  const o = byId[of], np = {id: newId(), name: v.name, born: v.born || '', died: v.died || '', note: v.note || ''}, ops = [np]; if (v.maiden) np.maiden = v.maiden;
  if (rel === 'child') { np.parent = o.id; if (ex.parent2) np.parent2 = ex.parent2; }
  if (rel === 'partner') { const ss = spousesOf(o); np.spouse = o.id; if (ss.length === 1) PEOPLE.filter(x => x.parent === o.id && !x.parent2 && !x.solo).forEach(x => { x.parent2 = ss[0].id; ops.push(x); }); else if (ex.step && !ss.length) PEOPLE.filter(x => x.parent === o.id && !x.parent2 && !x.solo).forEach(x => { x.parent2 = '-'; ops.push(x); }); }
  if (rel === 'sibling') { ensureParent(of, ops); np.parent = o.parent; if (o.parent2) np.parent2 = o.parent2; if (o.solo) np.solo = 1; }
  if (rel === 'parent') { o.parent = np.id; ops.push(o); }
  if (rel === 'parent2') { const a = byId[o.parent] || realParents(o)[0]; if (curPartners(a).length) np.former = 1; np.spouse = a.id; o.parent2 = np.id; delete o.solo; ops.push(o); const ss = spousesOf(a); if (ss.length === 1) PEOPLE.filter(x => x !== o && x.parent === a.id && !x.parent2 && !x.solo).forEach(x => { x.parent2 = ss[0].id; ops.push(x); }); else if (!ss.length) PEOPLE.filter(x => x !== o && x.parent === a.id && !x.parent2 && !x.solo).forEach(x => { x.parent2 = '-'; ops.push(x); }); }
  PEOPLE.push(np); return {np, ops};
}
function ensureParent(of, ops) {
  const c = byId[of]; if (c.parent && byId[c.parent]) return;
  const ph = {id: newId(), name: `Parent of ${first(c)}`, born: '', died: '', note: ''};
  c.parent = ph.id; PEOPLE.push(ph); ops.push(ph, c);
}
function kidChoices(id) {
  const o = byId[id], ss = spousesOf(o), on = first(o);
  if (ss.length === 0 || (!o.spouse && ss.length < 2)) return null;
  return ss.map(x => [`${on} and ${fnL(x, ss)}’s child`, {parent2: x.id}]).concat([[`${on}’s child with someone not in the tree`, {parent2: '-'}]]);
}
function addChildFlow(id) {
  const ch = kidChoices(id); if (!ch) return openForm({mode: 'add', rel: 'child', of: id});
  wizShow({h: 'Whose child is this?', chips: ch.map(([t, ex]) => [t, () => { wizClose(); openForm({mode: 'add', rel: 'child', of: id, ex}); }]), btns: [['Cancel', wizClose]]});
}
const pickField = (w, lab, opts, cur) => { const l = el('label', '', lab), sl = el('select'); opts.forEach(([t, v]) => { const o = el('option', '', t); o.value = v; sl.append(o); }); sl.value = cur; l.append(sl); w.append(l); return sl; };
// change family links: re-point a person's parents or partner without deleting anyone
function belowSet(p) {
  const st = new Set([p.id]); let grew = true; const add = id => { if (id && !st.has(id)) { st.add(id); grew = true; } };
  spousesOf(p).forEach(x => add(x.id));
  while (grew) { grew = false; PEOPLE.forEach(x => { if (realParents(x).some(y => st.has(y.id))) { add(x.id); spousesOf(x).forEach(y => add(y.id)); } }); }
  return st;
}
function famOpen(id) {
  const p = byId[id]; if (!p) return;
  const bad = belowSet(p), w = $('#wz'); w.replaceChildren(); $('#wiz').hidden = false;
  w.append(el('h2', '', `Change ${first(p)}’s family links`), el('p', 'sub', 'Fix who someone’s parents or partner are. Nobody is deleted.'));
  const field = (lab, opts, cur) => pickField(w, lab, opts, cur);
  const po = [], byName = (a, b) => a.name.localeCompare(b.name), pairs = new Set();
  PEOPLE.filter(A => !bad.has(A.id)).sort(byName).forEach(A => {
    spousesOf(A).filter(B => !bad.has(B.id)).forEach(B => { const kk = [A.id, B.id].sort().join('|'); if (pairs.has(kk)) return; pairs.add(kk); po.push({t: `${A.name} and ${B.name}`, d: {parent: A.id, parent2: B.id}, k: kk}); });
    po.push({t: `${A.name} only (other parent not in the tree)`, d: {parent: A.id, parent2: '-'}, k: A.id});
  });
  const mi = pset(p) ? po.findIndex(o => o.k === pset(p)) : -1, cur = !p.parent ? 'none' : mi < 0 ? 'keep' : String(mi);
  const popts = [['No parents in the tree', 'none'], ...po.map((o, i) => [o.t, String(i)])]; if (cur === 'keep') popts.unshift(['Keep as it is', 'keep']);
  const pv = field('Parents', popts, cur);
  const tied = PEOPLE.some(x => x.parent === p.id || x.parent2 === p.id || x.spouse === p.id); let ps = null;
  if (!tied) ps = field('Partner', [['No partner', ''], ...PEOPLE.filter(X => X.id !== p.id && X.id !== p.parent && X.id !== p.parent2 && !bad.has(X.id)).sort(byName).map(X => [X.name, X.id])], p.spouse || '');
  else if (p.spouse) w.append(el('p', 'sub', `${first(p)} has children or partners linked to them, so the partner can’t move yet. Change those links first, then come back.`));
  const a = el('div', 'acts'), b1 = el('button', 'pill', 'Cancel'), b2 = el('button', 'pill pri', 'Save'); b1.type = b2.type = 'button'; b1.onclick = wizClose;
  b2.onclick = () => {
    const ops = [p]; let ch = false;
    if (ps && ps.value !== (p.spouse || '')) {
      if (ps.value) { const X = byId[ps.value], ex = spousesOf(X); if (ex.length === 1) PEOPLE.filter(x => x.parent === X.id && !x.parent2 && !x.solo).forEach(x => { x.parent2 = ex[0].id; ops.push(x); }); p.spouse = ps.value; } else delete p.spouse;
      delete p.former; ch = true;
    }
    if (pv.value !== cur && pv.value !== 'keep') { delete p.parent; delete p.parent2; delete p.solo; if (pv.value !== 'none') { const d = po[+pv.value].d; p.parent = d.parent; p.parent2 = d.parent2; } ch = true; }
    if (ch) { commit(ops); refresh(); }
    wizClose(); if (byId[id]) select(id, true);
  };
  a.append(b1, b2); w.append(a);
}

// ---- half or step: which of a couple are someone's parents
// A step-parent is never written down: it is the current partner of a parent who isn't a parent themselves.
function stepChoices(p) {
  const r = realParents(p), says = (a, b) => [`${first(a)} is ${first(p)}’s parent, ${first(b)} is the step-parent`, [a.id]], both = (a, b) => [`${first(a)} and ${first(b)} are both ${first(p)}’s parents`, [a.id, b.id]];
  if (r.length === 2) return curPartners(r[0]).includes(r[1]) ? [both(...r), says(r[0], r[1]), says(r[1], r[0])] : [];
  return r.length ? curPartners(r[0]).flatMap(s => [says(r[0], s), says(s, r[0]), both(r[0], s)]) : [];
}
function stepOpen(id) {
  const p = byId[id], now = pset(p), sibs = sibsOf(p).sort(byBorn).map(x => x.id);
  const save = (who, ids) => { const ops = who.map(i => byId[i]).filter(Boolean); if (ids.some(i => !byId[i])) { wizClose(); return setStatus('Someone else just removed this person.', true); } ops.forEach(x => { x.parent = ids[0]; x.parent2 = ids[1] || '-'; delete x.solo; }); wizClose(); commit(ops); refresh(); if (byId[id]) select(id, true); };
  const picked = ids => {
    if (ids.slice().sort().join('|') === now) return wizClose();
    if (!sibs.length) return save([id], ids);
    wizShow({h: 'Is the same true for the others?', sub: `${sibs.map(i => byId[i] && byId[i].name).filter(Boolean).join(', ')} ${sibs.length > 1 ? 'have' : 'has'} the same parents as ${first(p)} right now.`, chips: [[sibs.length > 1 ? 'Yes, change all of them' : 'Yes, change both', () => save([id, ...sibs], ids)], [`No, only ${first(p)}`, () => save([id], ids)]], btns: [['Cancel', wizClose]]});
  };
  wizShow({h: `Who are ${first(p)}’s parents?`, sub: 'Half- and step-brothers and sisters are worked out from this.', chips: stepChoices(p).map(([t, ids]) => [ids.slice().sort().join('|') === now ? t + ' (now)' : t, () => picked(ids)]), btns: [['Cancel', wizClose]]});
}
// ask only when there is more than one answer
function choose(h, list, label, then) { if (list.length === 1) return then(list[0]); wizShow({h, chips: list.map(x => [label(x), () => then(x)]), btns: [['Cancel', wizClose]]}); }
const addForm = (rel, of, ex) => { wizClose(); openForm({mode: 'add', rel, of, ex}); };
function addStepChild(id) { const p = byId[id]; choose(`Whose child is ${first(p)}’s stepchild?`, curPartners(p), x => x.name, s => addForm('child', s.id, {parent2: '-', as: `Add a stepchild of ${p.name}`})); }
function addStepParent(id) { const p = byId[id]; choose('Whose partner is the step-parent?', realParents(p), x => x.name, a => addForm('partner', a.id, {step: 1, as: `Add a step-parent of ${p.name}`})); }
function addStepSibling(id) {
  const p = byId[id], st = stepParentsOf(p);
  if (!st.length) return wizShow({h: `Add ${first(p)}’s step-parent first`, sub: 'A step-brother or step-sister is the child of a step-parent.', btns: [['Cancel', wizClose], ['Add a step-parent', () => addStepParent(id), 'pri']]});
  choose('Whose child are they?', st, x => x.name, s => addForm('child', s.id, {parent2: '-', as: `Add a step-sibling of ${p.name}`}));
}
function addHalfSibling(id) {
  const p = byId[id], r = realParents(p);
  // with one known parent, a half-sibling would look the same as a full one
  if (r.length < 2) return wizShow({h: `Add ${first(p)}’s other parent first`, sub: 'Half-brothers and half-sisters share one parent, so the tree needs to know both.', btns: [['Cancel', wizClose], ['Add the other parent', () => addForm('parent2', id), 'pri']]});
  choose('Which parent do they share?', r, x => x.name, a => {
    const as = `Add a half-sibling of ${p.name}`, others = spousesOf(a).filter(x => !r.includes(x));
    choose('Who is their other parent?', [...others, null], x => x ? x.name : 'Someone not in the tree', b => addForm('child', a.id, {parent2: b ? b.id : '-', as}));
  });
}

// ---- merging two entries for the same person
const words = t => t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').match(/\p{L}{2,}/gu) || [];
const nameWords = p => new Set(words(p.name + ' ' + (p.maiden || '')));
// how likely two entries are the same person: names, birth or married names, and years
function alike(a, b) {
  const A = nameWords(a), B = nameWords(b), fa = [...A][0], fb = [...B][0]; let n = B.has(fa) || A.has(fb) ? 3 : 0;
  n += Math.min(2, [...A].filter(w => B.has(w)).length - (n ? 1 : 0)); if (words(a.name).join(' ') === words(b.name).join(' ')) n += 2;
  const by = yr(a.born) && yr(b.born) ? Math.abs(yr(a.born) - yr(b.born)) : null, dy = yr(a.died) && yr(b.died) ? Math.abs(yr(a.died) - yr(b.died)) : null;
  if (by != null) n += by === 0 ? 3 : by <= 2 ? 1 : by <= 10 ? -1 : -4;
  if (dy != null) n += dy === 0 ? 2 : dy > 15 ? -2 : 0;
  return n;
}
const mergeable = (a, b) => a !== b && !spousesOf(a).includes(b) && !ancestors(a).has(b.id) && !ancestors(b).has(a.id) && !kidsOf(a).some(k => realParents(k).includes(b));
function entry(p) {
  const r = realParents(p), s = spousesOf(p), k = kidsOf(p), nm = l => l.map(x => x.name).join(' and ');
  return [p.name, years(p), r.length ? 'child of ' + nm(r) : s.length ? 'partner of ' + nm(s) : k.length ? 'parent of ' + k[0].name : ''].filter(Boolean).join(', ');
}
function mergePick(id) {
  const p = byId[id], all = PEOPLE.filter(x => mergeable(p, x)), near = all.map(x => [alike(p, x), x]).filter(x => x[0] >= 4).sort((a, b) => b[0] - a[0]).slice(0, 6).map(x => x[1]);
  wizShow({h: `Who is the same person as ${first(p)}?`, sub: near.length ? 'These look most alike. You can also choose anyone from the list.' : 'Choose the other entry for this person.', chips: near.map(x => [entry(x), () => mergeStart(id, x.id)]), btns: [['Cancel', wizClose]]});
  const sl = pickField($('#wz'), 'Everyone', [['Choose…', ''], ...all.sort((a, b) => a.name.localeCompare(b.name)).map(x => [entry(x), x.id])], ''); $('#wz .acts').before(sl.parentNode);
  sl.onchange = () => sl.value && mergeStart(id, sl.value);
}
function dupesOpen() {
  const out = []; PEOPLE.forEach((a, i) => PEOPLE.slice(i + 1).forEach(b => { const n = alike(a, b); if (n >= 6 && mergeable(a, b)) out.push([n, a, b]); }));
  out.sort((a, b) => b[0] - a[0]);
  wizShow({h: 'Is anyone in the tree twice?', sub: out.length ? 'These entries look alike. Tap a pair to compare them. Nothing changes until you confirm.' : 'No two entries look alike. If you know of one, tap that person, then More…, then Merge with a duplicate.', chips: out.slice(0, 20).map(([, a, b]) => [`${entry(a)} / ${entry(b)}`, () => mergeStart(a.id, b.id)]), btns: [['Close', wizClose]]});
}
// The whole merge is worked out first (this person, then partners, parents and children who also look doubled) and saved as one change.
let mg = null;
const FIELDS = [['name', 'Name to show'], ['maiden', 'Maiden or birth name'], ['born', 'Born'], ['died', 'Died']];
const rep = id => { while (mg.into[id]) id = mg.into[id]; return id; };
const reps = ids => [...new Set(ids.map(rep))];
const pairKey = (a, b) => [a, b].sort().join('|');
function mergeStart(a, b) { mg = {into: {}, picks: [], asked: new Set(), queue: [[a, b]], par: {}}; mergeNext(); }
function mergeNext() {
  while (mg.queue.length) { const [a, b] = mg.queue.shift(), k = pairKey(a, b); if (!byId[a] || !byId[b]) return mergeStop('Someone else just changed these entries. Please start again.'); if (rep(a) === rep(b) || mg.asked.has(k)) continue; mg.asked.add(k); return mergeAsk(a, b); }
  // two entries can each have their own parents: find out whether those are the same people, or which are right
  const kept = [...new Set(Object.keys(mg.into).map(rep))];
  for (const k of kept) {
    if (mg.par[k]) continue;
    const sets = []; PEOPLE.filter(p => rep(p.id) === k).forEach(p => { const s = reps(realParents(p).map(x => x.id)); if (s.length && !sets.some(t => s.every(i => t.includes(i)))) { for (let i = sets.length; i--;) if (sets[i].every(j => s.includes(j))) sets.splice(i, 1); sets.push(s); } });
    if (sets.length < 2) { mg.par[k] = sets[0] || []; continue; }
    const [l, r] = [sets[0].filter(i => !sets[1].includes(i)), sets[1].filter(i => !sets[0].includes(i))];
    if (l.length === 1 && r.length === 1 && !mg.asked.has(pairKey(l[0], r[0])) && mergeable(byId[l[0]], byId[r[0]])) { mg.queue.push([l[0], r[0]]); return mergeNext(); }
    const all = [...new Set(sets.flat())], nm = s => s.map(i => byId[i].name).join(' and '), opts = all.length === 2 ? [all, ...sets] : sets;
    return wizShow({h: `Who are ${first(byId[k])}’s parents?`, sub: 'The two entries have different parents. If they are the same couple entered twice, cancel and merge the parents first.', chips: opts.map(s => [nm(s), () => { mg.par[k] = s; mergeNext(); }]), btns: [['Cancel', wizClose]]});
  }
  mergeConfirm(kept);
}
const mergeStop = t => { mg = null; wizShow({h: 'These can’t be merged', sub: t, btns: [['Close', wizClose, 'pri']]}); };
function mergeAsk(a, b) {
  const A = byId[a], B = byId[b], start = !mg.picks.length, sels = [];
  wizShow({h: start ? 'Are these the same person?' : 'Are these two also the same person?', chips: [], btns: [[start ? 'Cancel' : 'No, different people', () => start ? wizClose() : mergeNext()], ['Yes, same person', () => {
    if (sels.some(([, s]) => !s.value)) { miss.hidden = false; return; }
    mg.picks.push({a, b, v: Object.fromEntries(sels.map(([k, s]) => [k, s.value]))}); mg.into[rep(b)] = rep(a);
    // who else is probably doubled around them
    const near = (X, Y, min) => { const used = new Set(); X.flatMap(x => Y.map(y => [alike(x, y), x, y])).filter(([n, x, y]) => n >= min && !X.includes(y) && !Y.includes(x) && mergeable(x, y)).sort((p, q) => q[0] - p[0]).forEach(([, x, y]) => { if (used.has(x) || used.has(y)) return; used.add(x); used.add(y); mg.queue.push([x.id, y.id]); }); };
    near(spousesOf(A), spousesOf(B), 3); near(realParents(A), realParents(B), 3); near(kidsOf(A), kidsOf(B), 4); mergeNext();
  }, 'pri']]});
  const ac = $('#wz .acts'), ul = el('ul', 'hist'); [A, B].forEach(p => { const li = el('li'), t = el('div'), more = [p.maiden && 'née ' + p.maiden, realParents(p).length && 'Child of ' + realParents(p).map(x => x.name).join(' and '), spousesOf(p).length && 'Partner of ' + spousesOf(p).map(x => x.name).join(' and '), kidsOf(p).length && 'Parent of ' + kidsOf(p).map(x => x.name).join(', ')].filter(Boolean); t.append(el('b', '', p.name + (years(p) ? ` (${years(p)})` : '')), ...more.map(m => el('small', '', m))); li.append(t); ul.append(li); }); ac.before(ul);
  const hold = el('div'), miss = el('p', 'err', 'Choose which details are right first.'); miss.hidden = true; miss.setAttribute('role', 'alert');
  FIELDS.forEach(([k, lab]) => { if (A[k] && B[k] && A[k] !== B[k]) sels.push([k, pickField(hold, lab + ': which is right?', [['Choose…', ''], [A[k], A[k]], [B[k], B[k]]], '')]); }); ac.before(hold, miss);
}
function mergeConfirm(kept) {
  const gone = PEOPLE.filter(p => mg.into[p.id]), kids = PEOPLE.filter(x => realParents(x).some(y => kept.includes(rep(y.id))));
  // stand-ins such as "see the other tree" are no longer needed once the two are joined
  const stand = kids.filter(x => /^(see|same as|duplicate)\b/i.test(x.name) && !mg.into[x.id] && !kidsOf(x).length && !spousesOf(x).length), boxes = [];
  wizShow({h: gone.length > 1 ? `Merge these ${gone.length} pairs?` : 'Merge these two entries?', sub: 'Parents, partners, children, photos and stories from both are kept. You can undo it from Menu, Recent changes.', btns: [['Cancel', wizClose], ['Merge', () => mergeApply(boxes.filter(([, c]) => c.checked).map(([i]) => i)), 'pri']]});
  const ac = $('#wz .acts'), ul = el('ul', 'hist'); gone.forEach(p => { const li = el('li'), k = mg.picks.filter(q => rep(q.a) === rep(p.id) && q.v.name).pop(); li.append(el('b', '', `${byId[rep(p.id)].name} + ${p.name}${k ? ' → ' + k.v.name : ''}`)); ul.append(li); }); ac.before(ul);
  stand.forEach(x => { const l = el('label', 'chk'), c = el('input'); c.type = 'checkbox'; l.append(c, `Also delete the placeholder “${x.name}”`); boxes.push([x.id, c]); ac.before(l); });
}
// a person holds at most one partner link, so make room by turning links around
function freeLink(p, seen = new Set()) {
  if (!p.spouse) return true; if (seen.has(p)) return false; seen.add(p);
  const q = byId[p.spouse]; if (q && !freeLink(q, seen)) return false;
  if (q) { q.spouse = p.id; if (p.former) q.former = 1; else delete q.former; }
  delete p.spouse; delete p.former; return true;
}
// true when someone would end up both above and below themselves
function hasLoop() {
  const par = {}, f = i => par[i] === i ? i : (par[i] = f(par[i])), up = {}, state = {};
  PEOPLE.forEach(p => par[p.id] = p.id); PEOPLE.forEach(p => { if (p.spouse && byId[p.spouse]) par[f(p.id)] = f(p.spouse); });
  PEOPLE.forEach(c => realParents(c).forEach(p => { if (f(c.id) !== f(p.id)) (up[f(c.id)] = up[f(c.id)] || new Set()).add(f(p.id)); }));
  const go = i => { if (state[i]) return state[i] === 1; state[i] = 1; const bad = [...(up[i] || [])].some(go); state[i] = 2; return bad; };
  return PEOPLE.some(p => go(f(p.id)) || ancestors(p).has(p.id));
}
function mergeApply(drop) {
  const ids = [...mg.picks.flatMap(q => [q.a, q.b]), ...Object.values(mg.par).flat(), ...drop];
  if (ids.some(i => !byId[i])) return mergeStop('Someone else just changed these entries. Please start again.');
  const back = copy(PEOPLE), was = Object.fromEntries(back.map(p => [p.id, JSON.stringify(p)])), looped = hasLoop();
  const parents = Object.fromEntries(PEOPLE.map(p => [p.id, realParents(p).map(x => x.id)])), links = PEOPLE.filter(p => p.spouse && byId[p.spouse]).map(p => [p.id, p.spouse, !!p.former]);
  const fail = t => { PEOPLE = back; byId = Object.fromEntries(PEOPLE.map(p => [p.id, p])); mergeStop(t); };
  const into = {...mg.into}, main = byId[rep(mg.picks[0].a)].id;
  // details
  for (const k of new Set(Object.keys(into).map(rep))) {
    const K = byId[k], all = [K, ...PEOPLE.filter(p => p !== K && rep(p.id) === k)], names = all.map(p => p.name), notes = [];
    FIELDS.forEach(([f]) => { const v = all.map(p => p[f]).find(Boolean); if (v) K[f] = v; });
    mg.picks.filter(q => rep(q.a) === k).forEach(q => Object.assign(K, q.v));
    all.forEach(p => { const t = (p.note || '').trim(); if (t && !notes.some(n => n.includes(t))) notes.push(t); });
    let note = notes.join('\n'); names.forEach(n => { const have = new Set(words([K.name, K.maiden || '', note].join(' '))); if (words(n).some(w => !have.has(w))) note += `${note ? '\n' : ''}Also known as ${n}`; });
    const photos = [...new Set(all.flatMap(p => p.photos || []))];
    if (note.length > 4000) return fail(`The two stories for ${K.name} are too long to fit together. Shorten one of them, then try again.`);
    if (photos.length > 60) return fail(`${K.name} would have more than 60 photos. Remove a few, then try again.`);
    K.note = note; if (photos.length) K.photos = photos;
  }
  const out = new Set([...Object.keys(into), ...drop]); PEOPLE = PEOPLE.filter(p => !out.has(p.id)); byId = Object.fromEntries(PEOPLE.map(p => [p.id, p]));
  // partners
  links.forEach(([a]) => { const p = byId[a]; if (p) { delete p.spouse; delete p.former; } });
  for (const [a0, b0, former] of links) {
    const a = byId[rep(a0)], b = byId[rep(b0)]; if (!a || !b || a === b) continue;
    const old = a.spouse === b.id ? a : b.spouse === a.id ? b : null; if (old) { if (former) old.former = 1; continue; }
    const [p, q] = freeLink(a) ? [a, b] : freeLink(b) ? [b, a] : []; if (!p) return fail('Their partners are linked in a way the tree can’t show.');
    p.spouse = q.id; if (former) p.former = 1;
  }
  // parents: everyone keeps exactly the parents they had, now pointing at the merged entry
  PEOPLE.forEach(x => {
    const want = mg.par[x.id] ? reps(mg.par[x.id]) : reps(parents[x.id]);
    ['parent', 'parent2'].forEach(k => { if (into[x[k]]) x[k] = rep(x[k]); });
    if (realParents(x).map(y => y.id).sort().join('|') === want.slice().sort().join('|')) return;
    delete x.parent; delete x.parent2; delete x.solo; if (want.length) { x.parent = want[0]; x.parent2 = want[1] || '-'; }
  });
  if (!looped && hasLoop()) return fail('Joining them would put someone both above and below themselves in the tree. Check that they really are the same person.');
  const gone = Object.fromEntries(Object.keys(into).map(i => [i, rep(i)])); mg = null; wizClose();
  commit(PEOPLE.filter(p => JSON.stringify(p) !== was[p.id]), [...out], gone); fcs = null; sel = null; refresh(); select(main);
}

// ---- photos
// Photos live in the database, which holds under 1 MB per entry, so each is resized and compressed first.
function drawJpeg(bm, w, h, sx, sy, sw, sh, quality) {
  const cv = document.createElement('canvas'); cv.width = Math.max(1, Math.round(w)); cv.height = Math.max(1, Math.round(h));
  const g = cv.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, cv.width, cv.height); g.drawImage(bm, sx, sy, sw, sh, 0, 0, cv.width, cv.height);
  return cv.toDataURL('image/jpeg', quality);
}
async function uploadPhoto(f) {
  const bm = await createImageBitmap(f, {imageOrientation: 'from-image'}); let full = null;
  for (const [side, quality] of [[1600, .82], [1400, .75], [1200, .7], [1000, .65], [800, .6]]) {
    const s = Math.min(1, side / Math.max(bm.width, bm.height)); full = drawJpeg(bm, bm.width * s, bm.height * s, 0, 0, bm.width, bm.height, quality);
    if (full.length <= 650000) break;
  }
  const m = Math.min(bm.width, bm.height), thumb = drawJpeg(bm, 160, 160, (bm.width - m) / 2, (bm.height - m) / 2, m, m, .8), id = newId();
  const b = fb.writeBatch(db); b.set(fb.doc(db, 'photos', id), {d: full}); b.set(fb.doc(db, 'thumbs', id), {d: thumb}); await b.commit();
  photoCache['photos/' + id] = Promise.resolve(full); photoCache['thumbs/' + id] = Promise.resolve(thumb);
  return id;
}
$('#picker').addEventListener('change', async e => {
  const pid = e.target.dataset.id, files = [...e.target.files]; if (!byId[pid] || !files.length) return;
  setStatus(`Uploading ${files.length} photo${files.length > 1 ? 's' : ''}…`); const ids = []; let bad = 0;
  for (const f of files) { try { ids.push(await uploadPhoto(f)); } catch (err) { bad++; } }
  const p = byId[pid]; if (!p) return setStatus('Someone else just removed this person.', true);
  if (ids.length) { p.photos = (p.photos || []).concat(ids).slice(0, 60); commit([p]); refresh(); }
  if (bad) setStatus(`${bad} photo${bad > 1 ? 's' : ''} couldn’t be added. JPG and PNG photos work best.`, true);
});
let lbShown = null;
function openLb(id, i) {
  const p = byId[id]; if (!p || !(p.photos || [])[i]) return; $('#lb').hidden = false; { const im = $('#lbImg'), pid = p.photos[i]; im.removeAttribute('src'); lbShown = pid; loadPhoto(pid, 'photos').then(d => { if (lbShown === pid) im.src = d; }, () => setStatus('Couldn’t load that photo.', true)); } $('#lbImg').alt = `Photo of ${p.name}`;
  const a = $('#lbActs'); a.replaceChildren(); const add = (t, fn, cls) => { const b = el('button', 'pill' + (cls ? ' ' + cls : ''), t); b.type = 'button'; b.onclick = fn; a.append(b); return b; };
  if (i > 0) add('Make main photo', () => { p.photos.unshift(p.photos.splice(i, 1)[0]); commit([p]); closeLb(); refresh(); });
  { const r = add('Remove', () => { if (!r.dataset.arm) { r.dataset.arm = 1; r.textContent = 'Remove this photo?'; return; } p.photos.splice(i, 1); commit([p]); closeLb(); refresh(); }, 'warn'); }
  add('Close', closeLb, 'pri');
}
const closeLb = () => { $('#lb').hidden = true; };
$('#lb').addEventListener('pointerdown', e => { if (e.target.id === 'lb') closeLb(); });

// ---- saving to the shared database
const clean = p => { const o = {name: p.name, born: p.born || '', died: p.died || '', note: p.note || ''}; if (p.parent) o.parent = p.parent; if (p.spouse) o.spouse = p.spouse; if (p.parent2) o.parent2 = p.parent2; if (p.solo) o.solo = 1; if (p.maiden) o.maiden = p.maiden; if (p.former) o.former = 1; if ((p.photos || []).length) o.photos = p.photos; return o; };
const copy = o => JSON.parse(JSON.stringify(o));
const same = (a, b) => { const s = o => o ? JSON.stringify(Object.keys(o).sort().map(k => [k, o[k]])) : ''; return s(a) === s(b); };
let pending = 0, saveNo = 0;
const who = () => { try { return (localStorage.getItem('treeName') || '').slice(0, 40); } catch (e) { return ''; } };
// Every save goes in as one unit together with a history entry holding the before and after, so it can be undone.
// `into` says which entry each merged one became, for the list of recent changes.
function commit(sets, dels = [], into = {}, also = null) {
  const next = {}; sets.forEach(p => next[p.id] = copy(clean(p))); dels.forEach(id => next[id] = null);
  const changes = Object.entries(next).map(([id, after]) => ({id, before: remote[id] || null, after, ...(into[id] ? {into: into[id]} : {})})).filter(c => !same(c.before, c.after));
  return saveChanges(changes, also);
}
// `also` can add writes that must happen together with these, such as marking a suggestion as confirmed
async function saveChanges(changes, also = null) {
  if (!changes.length && !also) return true;
  const b = fb.writeBatch(db), no = ++saveNo;
  changes.forEach(c => { const ref = fb.doc(db, 'people', c.id); if (c.after) { b.set(ref, c.after); remote[c.id] = copy(c.after); } else { b.delete(ref); delete remote[c.id]; } });
  if (changes.length) b.set(fb.doc(fb.collection(db, 'history')), {at: fb.serverTimestamp(), by: who(), changes});
  if (also) also(b);
  pending++; setStatus(navigator.onLine === false ? 'You’re offline. Keep this page open and it will save when you reconnect.' : 'Saving…', navigator.onLine === false);
  try { await b.commit(); pending--; if (!pending && no === saveNo) { setStatus('Saved for the whole family'); setTimeout(() => no === saveNo && $('#status').textContent === 'Saved for the whole family' && setStatus(''), 2500); } return true; }
  catch (e) { pending--; console.error(e); setStatus('That change couldn’t be saved, so it was undone here. Please try again.', true); return false; }
}
addEventListener('beforeunload', e => { if (pending) e.preventDefault(); });
addEventListener('offline', () => setStatus('You’re offline. Changes will save when you reconnect.', true));
addEventListener('online', () => setStatus(pending ? 'Saving…' : ''));

// ---- render everything from PEOPLE
function refresh() {
  byId = Object.fromEntries(PEOPLE.map(p => [p.id, p]));
  if (PEOPLE.length) layout(); else { units = []; rows = []; BRL = []; BRI = {}; pos = {}; }
  if (fcs && !BRI[fcs]) fcs = null;
  draw(); renderLegend();
  $('#count').textContent = PEOPLE.length ? `${PEOPLE.length} ${PEOPLE.length === 1 ? 'person' : 'people'} · ${rows.length} generations` : '';
  const none = !PEOPLE.length; $('#empty').hidden = !(ready && none) || spec; specBar(); $('#zoom').hidden = none;
  if (ready && none) { $('#seedFirst').hidden = false; }
  if (sel && !byId[sel]) { sel = null; $('#card').hidden = true; $('#hint').hidden = false; } else if (sel) select(sel, true);
  paintState(); apply();
  if (PEOPLE.length && firstView) { firstView = false; home(); Object.assign(V, GL); apply(); }
}
$('#find').addEventListener('input', paintState);
$('#find').addEventListener('keydown', e => { if (e.key === 'Enter') { const h = PEOPLE.find(p => cards[p.id] && cards[p.id].classList.contains('hit')); if (h) select(h.id); } });
function renderLegend() {
  const lg = $('#legend'); lg.replaceChildren(); lg.hidden = BRL.length < 2; lg.style.top = $('#bar').offsetHeight + 'px';
  BRL.forEach(b => { const x = el('button'), d = el('i'); x.type = 'button'; x.style.setProperty('--h', b.hue); x.setAttribute('aria-pressed', String(fcs === b.id)); x.title = `Show the ${b.name} family line`; x.append(d, el('span', '', b.name), el('small', '', String(b.n))); x.onclick = () => focusBranch(b.id); lg.append(x); });
}
function focusBranch(id) { fcs = fcs === id ? null : id; closeCard(true); renderLegend(); paintState(); home(); }
new ResizeObserver(() => { $('#legend').style.top = $('#bar').offsetHeight + 'px'; }).observe($('#bar'));

// ---- guided questions: one simple question at a time
const wizEl = $('#wiz');
let added = [], howNext = false;
function wizClose() { wizEl.hidden = true; }
function wizShow(o) {
  const w = $('#wz'); w.replaceChildren(); wizEl.hidden = false;
  if (howNext) { howNext = false; w.append(el('p', 'how', 'How this works: answer one question at a time, or tap Skip if you don’t know. Everything you add is saved right away for the whole family, so you can stop whenever you like.')); }
  w.append(el('h2', '', o.h)); if (o.ok) w.append(el('p', 'ok', o.ok)); if (o.sub) w.append(el('p', 'sub', o.sub));
  const mk = (lab, ph, area, mx) => { const l = el('label', '', lab), i = el(area ? 'textarea' : 'input'); i.maxLength = mx || 80; if (ph) i.placeholder = ph; if (area) i.rows = 4; l.append(i); return [l, i]; };
  let n, b, d, s, m;
  if (o.kind === 'person') { let l, l1, l2, lm; [l, n] = mk('Full name'); [lm, m] = mk('Maiden or birth name', 'only if different'); [l1, b] = mk('Born (year)', '', 0, 12); [l2, d] = mk('Died (year)', 'blank if living', 0, 12); b.inputMode = d.inputMode = 'numeric'; const r = el('div', 'row'); r.append(l1, l2); w.append(l, lm, r); }
  if (o.kind === 'story') { let l; [l, s] = mk(o.label, o.ph, 1, 4000); w.append(l); }
  if (o.chips) { const c = el('div', 'chips'); o.chips.forEach(([t, f]) => { const x = el('button', '', t); x.type = 'button'; x.onclick = f; c.append(x); }); w.append(c); }
  const a = el('div', 'acts'); o.btns.forEach(([t, f, c]) => { const x = el('button', 'pill' + (c ? ' ' + c : ''), t); x.type = 'button'; x.onclick = () => f({name: n ? n.value.trim() : '', maiden: m ? m.value.trim() : '', born: b ? b.value.trim() : '', died: d ? d.value.trim() : '', note: s ? s.value.trim() : ''}); a.append(x); }); w.append(a);
  const fo = n || s; if (fo) fo.focus();
}
function wizAdd(rel, of, v, ex) { const r = addRel(rel, of, v, ex || {}); commit(r.ops); refresh(); added.push(r.np.id); return r.np; }
function wizOpen(id) { added = []; howNext = true; if (id) wizPerson(id); else if (!PEOPLE.length) wizFirst(); else wizPick(); }
function wizFirst() { wizShow({kind: 'person', h: 'Let’s start with you', sub: 'Your name and birth year are enough. You can add the rest later.', btns: [['Cancel', wizClose], ['Next', v => { if (!v.name) return; const np = {id: newId(), name: v.name, born: v.born, died: v.died, note: ''}; if (v.maiden) np.maiden = v.maiden; PEOPLE.push(np); commit([np]); refresh(); added.push(np.id); wizPerson(np.id); }, 'pri']]}); }
function wizPick() { wizShow({h: 'Who do you want to tell us about?', sub: 'Pick yourself or anyone already in the tree.', chips: PEOPLE.slice().sort((a, b) => a.name.localeCompare(b.name)).map(p => [p.name, () => wizPerson(p.id)]), btns: [['Cancel', wizClose]]}); }
function wizDone(id) {
  const p = byId[id], rest = PEOPLE.filter(x => x.id !== id), order = rest.filter(x => added.includes(x.id)).concat(rest.filter(x => !added.includes(x.id)));
  wizShow({h: p ? `Thanks, that’s ${first(p)} done` : 'Thanks!', sub: 'Who would you like to tell us about next?', chips: order.slice(0, 16).map(x => [x.name, () => wizPerson(x.id)]), btns: [['I’m finished', wizClose, 'pri']]});
}
function wizPerson(id, from = 0, ok) {
  const p = byId[id]; if (!p) return wizPick(); const f = first(p), more = !!ok;
  const ask = (i, h, sub, skip, rel, then) => { wizShow({kind: 'person', h, sub, ok, btns: [[more ? 'That’s all' : skip, () => wizPerson(id, i + 1)], ['Add', v => { if (!v.name) return; then(wizAdd(rel, id, v)); }, 'pri']]}); return true; };
  const S = [
    i => ask(i, spousesOf(p).length ? `Any other partners, past or present?` : `Does ${f} have a partner?`, 'A husband, wife or partner. Add them one at a time.', 'No, skip', 'partner', np => wizPerson(id, i, `Added ${np.name}. Any other partners?`)),
    i => { wizShow({kind: 'person', h: `Does ${f} have children?`, sub: 'Add them one at a time, oldest first if you can.', ok, btns: [[more ? 'That’s all' : 'No, skip', () => wizPerson(id, i + 1)], ['Add', v => { if (!v.name) return; const done = ex => { const np = wizAdd('child', id, v, ex); wizPerson(id, i, `Added ${np.name}. Any more children?`); }, ch = kidChoices(id); if (!ch) return done({}); wizShow({h: `Whose child is ${v.name.split(' ')[0]}?`, chips: ch.map(([t, ex]) => [t, () => done(ex)]), btns: [['Back', () => wizPerson(id, i)]]}); }, 'pri']]}); return true; },
    i => !p.parent && ask(i, `Who are ${f}’s parents?`, 'Start with one of them. We’ll ask about the other next.', 'Skip', 'parent', np => wizShow({kind: 'person', h: `And ${first(np)}’s partner?`, sub: `The other parent of ${f}, if you know them.`, btns: [['Skip', () => wizPerson(id, i + 1)], ['Add', v => { if (!v.name) return; wizAdd('partner', np.id, v); wizPerson(id, i + 1); }, 'pri']]})),
    i => ask(i, `Does ${f} have brothers or sisters?`, 'Add them one at a time.', 'No, skip', 'sibling', np => wizPerson(id, i, `Added ${np.name}. Any more siblings?`)),
    i => !p.note && (wizShow({kind: 'story', h: `Tell us about ${f}`, label: 'A story, a favorite memory, what they were like', ph: 'Where they lived, what they loved…', btns: [['Skip', () => wizDone(id)], ['Save', v => { if (v.note) { p.note = v.note; commit([p]); refresh(); } wizDone(id); }, 'pri']]}), true)
  ];
  for (let i = from; i < S.length; i++) if (S[i](i)) return;
  wizDone(id);
}
$('#guide').onclick = $('#seedGuide').onclick = () => { if (spec) { later = new Set(); review(); } else wizOpen(); };
$('#wz').addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.tagName === 'INPUT') { e.preventDefault(); const b = $('#wz .pri'); if (b) b.click(); } });

// ---- recent changes, with undo
const niceDate = t => t ? t.toDate().toLocaleString([], {month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit'}) : 'just now';
function describe(changes) {
  const nm = c => (c.after || c.before).name, list = a => a.length > 3 ? `${a.slice(0, 2).join(', ')} and ${a.length - 2} others` : a.join(', ');
  const add = changes.filter(c => !c.before).map(nm), del = changes.filter(c => !c.after && !c.into).map(nm), mer = changes.filter(c => c.into).map(nm), ed = changes.filter(c => c.before && c.after).map(nm), out = [];
  if (add.length) out.push('Added ' + list(add)); if (mer.length) out.push('Merged duplicate ' + list(mer)); if (del.length) out.push('Deleted ' + list(del)); if (ed.length && !add.length && !del.length && !mer.length) out.push('Edited ' + list(ed));
  return out.join('. ');
}
async function historyOpen() {
  wizShow({h: 'Recent changes', sub: 'Loading…', btns: [['Close', wizClose, 'pri']]});
  let docs; try { docs = (await fb.getDocs(fb.query(fb.collection(db, 'history'), fb.orderBy('at', 'desc'), fb.limit(40)))).docs; } catch (e) { return wizShow({h: 'Recent changes', sub: 'Couldn’t load the list. Please try again.', btns: [['Close', wizClose, 'pri']]}); }
  if (wizEl.hidden) return;
  wizShow({h: 'Recent changes', sub: docs.length ? 'Undo puts people back the way they were before that change.' : 'Nothing has been changed yet.', btns: [['Close', wizClose, 'pri']]});
  const ul = el('ul', 'hist');
  docs.forEach(d => {
    const v = d.data(), li = el('li'), t = el('div'), b = el('button', 'pill', 'Undo'); b.type = 'button';
    t.append(el('b', '', describe(v.changes)), el('small', '', (v.by ? v.by + ' · ' : '') + niceDate(v.at)));
    b.onclick = async () => {
      const newer = v.changes.some(c => !same(remote[c.id] || null, c.after));
      if (newer && !b.dataset.arm) { b.dataset.arm = 1; b.textContent = 'Undo anyway'; t.append(el('small', 'err', 'Someone has changed this since. Undoing also removes those later changes.')); return; }
      b.disabled = true; wizClose(); await saveChanges(v.changes.map(c => ({id: c.id, before: remote[c.id] || null, after: c.before})).filter(c => !same(c.before, c.after)));
    };
    li.append(t, b); ul.append(li);
  });
  $('#wz .acts').before(ul);
}

// ---- Speculative Additions: a second tree of people who might be family
// Suggestions live in their own collection, so the family tree itself only changes when someone confirms one.
let maybes = {}, maybeErr = false, spec = false, stopMaybe = null, later = new Set();
const SURE = {1: 'Strong match', 2: 'Possible', 3: 'Same surname and area only'}, CHECK = {1: 'Can’t be right', 2: 'Probably wrong', 3: 'Worth checking'};
// a note that a detail of someone already in the tree may be wrong, rather than a new person
const isCheck = m => m.near === 'check';
const mainPeople = () => Object.entries(remote).map(([id, p]) => ({id, ...copy(p)}));
const setPeople = l => { PEOPLE = l; byId = Object.fromEntries(l.map(p => [p.id, p])); };
// run something against the real family tree, whichever tree is on screen
function inMain(fn) { const keep = PEOPLE; setPeople(mainPeople()); try { return fn(); } finally { setPeople(keep); } }
const plain = t => words(t || '').join(' ');
// someone in the family tree, by id, or by name if that entry was merged or loaded again
function findMain(id, name) { if (id && remote[id]) return id; const n = plain(name), hit = n ? Object.keys(remote).filter(i => plain(remote[i].name) === n) : []; return hit.length === 1 ? hit[0] : ''; }
// a confirmed person who was later removed or undone goes back to being a suggestion
function stateOf(id) { const m = maybes[id]; return !m || (isCheck(m) && !findMain(m.nearId, m.nearName)) ? '' : isCheck(m) ? m.status : m.status === 'yes' && !findMain(m.main, m.name) ? 'open' : m.status; }
const openIds = () => Object.keys(maybes).filter(i => stateOf(i) === 'open').sort((a, b) => maybes[a].sure - maybes[b].sure || maybes[a].order - maybes[b].order);
function specPeople() {
  const out = [], known = new Set(), above = {}, checks = {}, node = i => 'm-' + i;
  const ref = i => { const s = i && stateOf(i); if (s === 'open') return node(i); if (s === 'yes') { const x = findMain(maybes[i].main, maybes[i].name); known.add(x); return x; } return ''; };
  openIds().forEach(i => {
    if (isCheck(maybes[i])) { const x = findMain(maybes[i].nearId, maybes[i].nearName); known.add(x); (checks[x] = checks[x] || []).push(i); return; }
    const m = maybes[i], p = {id: node(i), maybe: i, name: m.name, born: m.born, died: m.died, note: m.note}, at = findMain(m.nearId, m.nearName); if (m.maiden) p.maiden = m.maiden;
    let ps = [ref(m.parent), ref(m.parent2)].filter(Boolean), sp = ref(m.spouse);
    if (at && m.near === 'child') { known.add(at); ps = [at, ...ps.filter(x => x !== at)]; }
    if (at && m.near === 'partner') { known.add(at); sp = at; }
    if (at && m.near === 'parent') { known.add(at); (above[at] = above[at] || []).push(node(i)); }
    if (ps.length) { p.parent = ps[0]; p.parent2 = ps[1] || '-'; } if (sp) p.spouse = sp;
    out.push(p);
  });
  // show the known relatives they join on to, and those relatives' parents, so it is clear where everyone fits
  inMain(() => {
    [...known].forEach(i => realParents(byId[i]).forEach(x => known.add(x.id)));
    [...known].forEach(i => { const o = byId[i], p = {id: i, name: o.name, born: o.born, died: o.died, note: o.note}, ps = [...realParents(o).map(x => x.id).filter(x => known.has(x)), ...(above[i] || [])]; if (o.maiden) p.maiden = o.maiden; if (o.photos) p.photos = o.photos; if (ps.length) { p.parent = ps[0]; p.parent2 = ps[1] || '-'; } if (o.spouse && known.has(o.spouse)) { p.spouse = o.spouse; if (o.former) p.former = 1; } if (checks[i]) p.check = checks[i]; out.push(p); });
  });
  return out;
}
const showPeople = () => setPeople(spec ? specPeople() : mainPeople());
function setSpec(on) {
  spec = on; sel = null; fcs = null; $('#card').hidden = true; $('#hint').hidden = false; $('#find').value = ''; firstView = true; later = new Set(); document.body.classList.toggle('spec', on); showPeople(); refresh();
  if (on && maybeErr) rulesNote();
}
const rulesNote = () => wizShow({h: 'One setup step is left', sub: 'Speculative Additions needs the new database rules. In the Firebase console, open Firestore Database, then Rules, paste in the latest firestore.rules and press Publish. Then reload this page. The family tree itself is not affected.', btns: [['Close', wizClose, 'pri']]});
function specBar() {
  const n = openIds().length, b = $('#specBtn'); b.hidden = !spec && !n; b.textContent = spec ? 'Back to the family tree' : `Speculative Additions (${n})`;
  $('#guide').textContent = spec ? 'Review one by one' : 'Guided questions'; $('#guide').disabled = spec && !n;
  $('#title').textContent = spec ? 'Speculative Additions' : 'Our family tree';
  $('#hint').textContent = spec ? (n ? 'Dashed border: not in the family tree yet · “!”: a detail that may be wrong · tap one to see why' : 'Nothing left to review') : HINT;
  if (spec) $('#count').textContent = n ? `${n} to review` : 'nothing left to review';
}
const HINT = $('#hint').textContent;
$('#specBtn').onclick = () => setSpec(!spec);
const saveMaybes = async all => { const b = fb.writeBatch(db); Object.entries(all).forEach(([i, m]) => b.set(fb.doc(db, 'maybes', i), m)); await b.commit(); };
const mark = (i, status, main) => b => { const m = {...copy(maybes[i]), status, by: who()}; delete m.main; if (main) m.main = main; maybes[i] = m; b.set(fb.doc(db, 'maybes', i), m); };
function decide(i, status) { closeCard(); return saveChanges([], mark(i, status)); }
// the reasons and the sources, used on the card and in the review
function whyBlock(m) {
  const d = el('div', 'why'); d.append(el('span', 'sure s' + m.sure, (isCheck(m) ? CHECK : SURE)[m.sure] || ''), el('p', 'note', m.why));
  if (m.src.length) { const l = el('p', 'rel', 'Sources: '); m.src.forEach((s, k) => { if (!/^https?:\/\//.test(s.u)) return; const a = el('a', '', s.t); a.href = s.u; a.target = '_blank'; a.rel = 'noopener noreferrer'; if (k) l.append(' · '); l.append(a); }); d.append(l); }
  return d;
}
function fits(m) {
  const at = findMain(m.nearId, m.nearName), nm = i => i && maybes[i] ? maybes[i].name : '', on = at ? remote[at].name : m.nearName;
  const t = [m.near === 'child' ? `Child of ${[on, nm(m.parent), nm(m.parent2)].filter(Boolean).join(' and ')}` : m.near === 'partner' ? `Partner of ${on}` : m.near === 'parent' ? `Parent of ${on}` : '', m.near !== 'child' && m.parent ? `Child of ${[nm(m.parent), nm(m.parent2)].filter(Boolean).join(' and ')}` : '', m.near !== 'partner' && m.spouse ? `Partner of ${nm(m.spouse)}` : ''].filter(Boolean);
  return t.join('. ') || 'How they would connect is not known yet';
}
function specCard(p, keepCam) {
  const c = $('#card'), m = p.maybe && maybes[p.maybe]; c.hidden = false; c.replaceChildren();
  const x = el('button', '', '×'); x.id = 'close'; x.type = 'button'; x.setAttribute('aria-label', 'Close'); x.onclick = () => closeCard();
  const top = el('div', 'top'), t = el('div'), av = el('span', 'av'); setAvatar(av, p); av.style.setProperty('--h', hueOf(p.id));
  t.append(el('h2', '', p.name), ...(p.maiden ? [el('div', 'yrs', `née ${p.maiden}`)] : []), ...(years(p) ? [el('div', 'yrs', years(p))] : [])); top.append(av, t); c.append(x, top);
  const a = el('div', 'acts'), btn = (l, fn, cls) => { const b = el('button', 'pill' + (cls ? ' ' + cls : ''), l); b.type = 'button'; b.onclick = fn; a.append(b); };
  if (m) { c.append(el('p', 'rel', fits(m)), whyBlock(m)); btn('Confirm', () => confirmMaybe(p.maybe), 'pri'); btn('Not family', () => decide(p.maybe, 'no'), 'warn'); }
  else {
    c.append(el('p', 'note', p.check ? 'Already in the family tree, but something here may be wrong.' : 'Already in the family tree.'));
    (p.check || []).forEach(i => { const d = el('div', 'acts'); [['It’s fixed now', 'yes', ' pri'], ['Ours is right', 'no', '']].forEach(([l, st, cls]) => { const b = el('button', 'pill' + cls, l); b.type = 'button'; b.onclick = () => decide(i, st); d.append(b); }); c.append(whyBlock(maybes[i]), d); });
    btn('See them there', () => { const id = p.id; setSpec(false); select(id); }); }
  c.append(a); $('#hint').hidden = true; paintState(); if (!keepCam) centerOn([p.id], Math.max(GL.s, .85));
}
// one suggestion at a time
function review() {
  const left = openIds(), i = left.find(x => !later.has(x));
  if (!i) return wizShow({h: left.length ? 'That’s everyone for now' : 'Everyone has been reviewed', sub: left.length ? `${left.length} skipped. They stay here until someone decides.` : 'Nothing is waiting.', btns: [['Close', wizClose, 'pri']]});
  const m = maybes[i], skip = () => { later.add(i); review(); };
  if (isCheck(m)) {
    const at = findMain(m.nearId, m.nearName), done = st => { later.add(i); decide(i, st); review(); };
    wizShow({h: `Is this right for ${remote[at].name}?`, sub: inMain(() => entry(byId[at])), btns: [['Stop', wizClose], ['Not sure', skip], ['Ours is right', () => done('no')], ['It’s fixed now', () => done('yes')], ['See them there', () => { wizClose(); setSpec(false); select(at); }, 'pri']]});
    return $('#wz .acts').before(whyBlock(m));
  }
  wizShow({h: `Is ${m.name} family?`, sub: [years(m), m.maiden && 'née ' + m.maiden, fits(m)].filter(Boolean).join(' · '), btns: [['Stop', wizClose], ['Not sure', skip], ['Not family', () => { later.add(i); decide(i, 'no'); review(); }, 'warn'], ['Confirm', () => confirmMaybe(i, review), 'pri']]});
  $('#wz .acts').before(whyBlock(m));
}
function ruledOut() {
  const l = Object.keys(maybes).filter(i => stateOf(i) === 'no' || (isCheck(maybes[i]) && stateOf(i) === 'yes'));
  wizShow({h: 'Ruled out or settled', sub: l.length ? 'Tap one to put it back in Speculative Additions.' : 'Nothing has been ruled out.', chips: l.map(i => [maybes[i].name, () => { decide(i, 'open'); wizClose(); }]), btns: [['Close', wizClose, 'pri']]});
}
// ---- moving someone into the family tree
const RELS = [['Child of', 'child'], ['Partner of', 'partner'], ['Parent of', 'parent'], ['Brother or sister of', 'sibling'], ['Not connected yet', '']];
function guess(m) {
  const at = findMain(m.nearId, m.nearName); if (m.near && at) return [m.near, at];
  for (const [k, r] of [['parent', 'child'], ['parent2', 'child'], ['spouse', 'partner']]) { const o = m[k]; if (o && stateOf(o) === 'yes') return [r, findMain(maybes[o].main, maybes[o].name)]; }
  // a confirmed child or partner points back at this person
  const me = Object.keys(maybes).find(i => maybes[i] === m), back = Object.keys(maybes).find(i => stateOf(i) === 'yes' && [maybes[i].parent, maybes[i].parent2, maybes[i].spouse].includes(me));
  return back ? [maybes[back].spouse === me ? 'partner' : 'parent', findMain(maybes[back].main, maybes[back].name)] : ['', ''];
}
function confirmMaybe(i, then = wizClose) {
  const m = maybes[i]; if (!m || stateOf(i) !== 'open') return then(); const [r0, o0] = guess(m), wait = !r0 && [m.parent, m.parent2, m.spouse].filter(x => x && stateOf(x) === 'open').map(x => maybes[x].name);
  wizShow({h: `Add ${m.name} to the family tree`, sub: wait && wait.length ? `${m.name} is linked to ${wait.join(' and ')}, who ${wait.length > 1 ? 'aren’t' : 'isn’t'} confirmed yet. You can confirm them first, or choose another connection.` : 'Check how they connect, then add them.', btns: [['Cancel', then], ['Add to the family tree', () => {
    if (rel.value && !of.value) { miss.hidden = false; return; }
    place(m, rel.value, of.value, id => mark(i, 'yes', id), then);
  }, 'pri']]});
  const ac = $('#wz .acts'), h = el('div'), rel = pickField(h, 'They are', RELS, r0), of = pickField(h, 'Who?', [['Choose…', ''], ...inMain(() => PEOPLE.sort((a, b) => a.name.localeCompare(b.name)).map(p => [entry(p), p.id]))], o0), miss = el('p', 'err', 'Choose who they are connected to.');
  miss.hidden = true; miss.setAttribute('role', 'alert'); const sync = () => { of.parentNode.hidden = !rel.value; }; rel.onchange = sync; sync(); ac.before(h, miss);
}
// add person v as the `rel` of `of`; asks first when they may be there already or when a child has two possible parents
function place(v, rel, of, also, then, sure) {
  const stop = t => wizShow({h: 'They weren’t added', sub: t, btns: [['Close', then, 'pri']]});
  if (of && !remote[of]) return stop('Someone else just removed the person they connect to.');
  const save = ex => {
    const r = inMain(() => {
      const o = byId[of]; let k = rel;
      if (rel === 'parent') { const n = realParents(o).length; if (n > 1) return null; if (n) k = 'parent2'; }
      const r = k ? addRel(k, of, v, ex) : {np: {id: newId(), name: v.name, born: v.born || '', died: v.died || '', note: v.note || '', ...(v.maiden ? {maiden: v.maiden} : {})}}; r.ops = r.ops || [r.np];
      const hist = commit(r.ops, [], {}, also && also(r.np.id)); return {id: r.np.id, hist};
    });
    if (!r) return stop('That person already has two parents in the tree. Change their family links first.');
    closeCard(); showPeople(); refresh(); then(r.id);
  };
  const kid = () => {
    if (sure) return save(sure);
    const ch = rel === 'child' && inMain(() => kidChoices(of)); if (!ch) return save({});
    const p2 = [v.parent, v.parent2].map(i => i && stateOf(i) === 'yes' ? findMain(maybes[i].main, maybes[i].name) : '').find(x => x && x !== of), hit = ch.find(([, ex]) => ex.parent2 === p2); if (hit) return save(hit[1]);
    wizShow({h: `Whose child is ${first(v)}?`, chips: ch.map(([t, ex]) => [t, () => save(ex)]), btns: [['Cancel', then]]});
  };
  const twin = inMain(() => PEOPLE.map(p => [plain(p.name) === plain(v.name) ? 99 : alike(v, p), p]).filter(([n, p]) => n >= 6 || (of && first(p).toLowerCase() === first(v).toLowerCase() && ((rel === 'partner' && spousesOf(byId[of]).includes(p)) || (rel === 'child' && kidsOf(byId[of]).includes(p))))).sort((a, b) => b[0] - a[0]).map(([, p]) => [p.id, entry(p)])[0]);
  if (!twin) return kid();
  wizShow({h: `Is ${v.name} already in the tree?`, sub: `There is already an entry for ${twin[1]}.`, btns: [['Cancel', then], ['No, add them', kid], ['Yes, same person', () => { if (also) saveChanges([], also(twin[0])); closeCard(); then(twin[0]); }, 'pri']]});
}
// ---- loading a file of suggestions, which can also hold people the family has already confirmed
function loadSuggestions(d) {
  const ok = Object.entries(d.people || {}).every(([i, m]) => /^[\w-]{1,40}$/.test(i) && m && typeof m.name === 'string' && m.name && Array.isArray(m.src)), add = Array.isArray(d.add) ? d.add : [];
  if (!ok) return wizShow({h: 'That file can’t be read', sub: 'Choose the file of suggested relatives.', btns: [['Close', wizClose, 'pri']]});
  const fresh = Object.fromEntries(Object.entries(d.people || {}).filter(([i]) => !maybes[i])), n = Object.keys(fresh).length, nc = Object.values(fresh).filter(isCheck).length, np = n - nc;
  if (n && maybeErr) return rulesNote();
  wizShow({h: 'Load suggested relatives?', sub: [add.length && `${add.map(p => p.name).join(', ')} will be added to the family tree itself.`, np && `${np} people will go into Speculative Additions, where nothing counts until someone confirms it.`, nc && `${nc} possible mistakes will be marked there. The family tree itself doesn’t change.`, !n && 'The suggestions in this file are already loaded.'].filter(Boolean).join(' '), btns: [['Cancel', wizClose], ['Load them', async () => {
    wizClose();
    try { if (n) await saveMaybes(fresh); } catch (e) { console.error(e); return setStatus('Couldn’t load the suggestions. Please try again.', true); }
    let k = 0; const next = () => { const p = add[k++]; if (!p) { wizClose(); return setSpec(!!openIds().length); } step(p); };
    const step = p => {
      const at = findMain(p.nearId, p.nearName); if (p.near && at) return place(p, p.near, at, null, next);
      const ch = (p.ask || []).map(q => findMain(q.id, q.name)).filter(Boolean);
      if (!ch.length) return wizShow({h: `${p.name} wasn’t added`, sub: 'The relative they connect to isn’t in the tree under the name I expected. You can add them by hand.', btns: [['Next', () => next(), 'pri']]});
      wizShow({h: `Whose child is ${first(p)}?`, chips: ch.map(i => { const ps = inMain(() => curPartners(byId[i])); return [[remote[i], ...ps].map(x => x.name).join(' and '), () => place(p, 'child', i, null, next, ps.length === 1 ? {parent2: ps[0].id} : null)]; }), btns: [['Skip', () => next()]]});
    };
    next();
  }, 'pri']]});
}

// ---- backup and restore
async function backupSave() {
  setStatus('Preparing your backup…');
  try {
    const out = {familyTree: 1, saved: new Date().toISOString(), people: copy(remote), photos: {}, thumbs: {}, maybes: copy(maybes)};
    for (const id of new Set(Object.values(remote).flatMap(p => p.photos || []))) for (const k of ['photos', 'thumbs']) { const s = await fb.getDoc(fb.doc(db, k, id)); if (s.exists()) out[k][id] = s.data().d; }
    const a = el('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(out)], {type: 'application/json'})); a.download = `family-tree-backup-${out.saved.slice(0, 10)}.json`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); setStatus('Backup downloaded'); setTimeout(() => $('#status').textContent === 'Backup downloaded' && setStatus(''), 2500);
  } catch (e) { console.error(e); setStatus('Couldn’t make the backup. Please try again.', true); }
}
$('#restore').addEventListener('change', async e => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return; let d, n;
  try { d = JSON.parse(await f.text()); if (d.familySuggestions === 1) return loadSuggestions(d); if (d.familyTree !== 1 || !d.people) throw 0; Object.entries(d.people).forEach(([id, p]) => { if (!/^[\w-]{1,40}$/.test(id) || typeof p.name !== 'string' || !p.name) throw 0; }); n = Object.keys(d.people).length; if (!n) throw 0; }
  catch (err) { return wizShow({h: 'That isn’t a family tree backup', sub: 'Choose a file that was downloaded from this site.', btns: [['Close', wizClose, 'pri']]}); }
  const have = Object.keys(remote).length;
  wizShow({h: `Load ${n} people from this backup?`, sub: have ? `This replaces the ${have} people in the tree now. You can undo it from Recent changes.` : 'They’ll be added for the whole family.', btns: [['Cancel', wizClose], ['Load them', async () => {
    wizClose(); setStatus('Loading the backup…');
    try {
      for (const id of new Set(Object.values(d.people).flatMap(p => p.photos || []))) for (const k of ['photos', 'thumbs']) { if (!(d[k] || {})[id]) continue; const ref = fb.doc(db, k, id); if (!(await fb.getDoc(ref)).exists()) await fb.setDoc(ref, {d: d[k][id]}); }
      const changes = []; Object.entries(d.people).forEach(([id, p]) => changes.push({id, before: remote[id] || null, after: copy(clean(p))})); Object.keys(remote).forEach(id => { if (!d.people[id]) changes.push({id, before: remote[id], after: null}); });
      firstView = true; if (!maybeErr && d.maybes && Object.keys(d.maybes).length) await saveMaybes(d.maybes);
      await saveChanges(changes.filter(c => !same(c.before, c.after)));
    } catch (err) { console.error(err); setStatus('Couldn’t load the backup. Please try again.', true); }
  }, 'pri']]});
});
$('#menu').onclick = () => wizShow({h: 'Family tree', chips: [
  spec ? ['Back to the family tree', () => { wizClose(); setSpec(false); }] : ['Speculative Additions', () => { wizClose(); setSpec(true); }],
  ...(spec ? [] : [['Find duplicates', dupesOpen]]),
  ['Recent changes and undo', historyOpen],
  ...(spec ? [['Ruled out or settled', ruledOut]] : []),
  ['Download a backup', () => { wizClose(); backupSave(); }],
  ['Load a backup', () => { wizClose(); $('#restore').click(); }],
  ['Load suggested relatives', () => { wizClose(); $('#restore').click(); }],
  ['Sign out on this device', async () => { await fb.signOut(auth); location.reload(); }]
], btns: [['Close', wizClose, 'pri']]});
$('#seedRestore').onclick = () => $('#restore').click();

// ---- the family password, then the shared database
const login = $('#login'), lf = $('#lf'), lmsg = $('#lmsg');
const lockMsg = t => { lmsg.textContent = t || ''; lmsg.hidden = !t; };
let auth = null, stop = null;
$('#showpw').onchange = e => { lf.password.type = e.target.checked ? 'text' : 'password'; };
lf.who.value = who();
lf.addEventListener('submit', async e => {
  e.preventDefault(); if (!auth) return; lockMsg(''); const b = lf.querySelector('button'); b.disabled = true; b.textContent = 'Opening…';
  try { localStorage.setItem('treeName', lf.who.value.trim()); } catch (err) {}
  try { await fb.signInWithEmailAndPassword(auth, familyEmail, lf.password.value); lf.password.value = ''; }
  catch (err) {
    const c = err.code || '';
    lockMsg(/wrong-password|invalid-credential|invalid-login|user-not-found/.test(c) ? 'That password didn’t work. Check for capital letters and try again.'
      : /too-many-requests/.test(c) ? 'Too many tries. Wait a few minutes, then try again.'
      : /network/.test(c) ? 'Couldn’t connect. Check your internet and try again.' : 'Something went wrong. Please try again.');
  }
  b.disabled = false; b.textContent = 'Open the family tree';
});
function openTree() {
  login.hidden = true; document.body.classList.remove('locked'); setStatus('Opening the family tree…');
  if (stop) stop();
  stop = fb.onSnapshot(fb.collection(db, 'people'), s => {
    if (s.metadata.fromCache && !s.docs.length && !ready) return;
    remote = Object.fromEntries(s.docs.map(d => [d.id, d.data()])); showPeople();
    if (!ready) { ready = true; setStatus(''); } refresh();
  }, e => { console.error(e); setStatus('Couldn’t load the family tree. Reload the page to try again.', true); });
  if (stopMaybe) stopMaybe();
  stopMaybe = fb.onSnapshot(fb.collection(db, 'maybes'), s => {
    maybeErr = false; maybes = Object.fromEntries(s.docs.map(d => [d.id, d.data()]));
    if (!ready) return; if (spec) { showPeople(); refresh(); } else specBar();
  }, () => { maybeErr = true; if (ready) specBar(); });
}
if (!firebaseConfig.projectId) { login.hidden = false; lf.hidden = true; lockMsg('The family tree is still being set up. Please check back soon.'); }
else {
  const app = fb.initializeApp(firebaseConfig); auth = fb.getAuth(app); db = fb.getFirestore(app);
  if (firebaseConfig.emulators) { fb.connectAuthEmulator(auth, 'http://127.0.0.1:9099', {disableWarnings: true}); fb.connectFirestoreEmulator(db, '127.0.0.1', 8080); }
  fb.onAuthStateChanged(auth, u => {
    if (u && u.email === familyEmail) return openTree();
    if (ready) return location.reload();
    login.hidden = false; lf.password.focus();
  });
}
