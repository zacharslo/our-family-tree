// Checks where the tree puts people, using made-up families. Runs the layout code from app.js without a browser.
import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';

const src = await readFile(new URL('../app.js', import.meta.url), 'utf8');
const code = src.slice(src.indexOf('// ---- family relations'), src.indexOf('// ---- drawing')), consts = /const CW = .*\nconst HUES = .*\n/.exec(src)[0];
const place = people => new Function('list', `${consts} let PEOPLE = list, byId = Object.fromEntries(list.map(p => [p.id, p])), units, uOf, kOf, rows, pos, BR, BRL, BRI, groups, bounds;
${code}
layout(); const a = JSON.stringify(pos); layout(); return {pos, again: a === JSON.stringify(pos), order: rows.map(r => r.flatMap(u => u.row.map(m => m.id)))};`)(Object.entries(people).map(([id, p]) => ({ id, name: id, born: '', ...p })));
const row = (r, id) => r.pos[id].y / 160;
const together = (r, ids) => { const o = r.order[row(r, ids[0])], at = ids.map(i => o.indexOf(i)); assert.ok(at.every(i => i >= 0), 'all in one row'); return o.slice(Math.min(...at), Math.max(...at) + 1); };
const check = (what, fn) => { fn(); console.log('ok  ' + what); };

// a deep line on one side; a step-father with his own parents, sister, first wife and sons on the other
const deep = Object.fromEntries(Array.from({ length: 6 }, (_, i) => ['d' + i, i ? { parent: 'd' + (i - 1) } : {}]));
const family = {
  ...deep, mark: { parent: 'd5' }, bruce: { parent: 'd5' }, mike: { parent: 'd5' }, uncle: { parent: 'd4' }, cous1: { parent: 'uncle' }, cous2: { parent: 'uncle' },
  ph: {}, sol: { spouse: 'ph' }, ira: { spouse: 'ph', parent: 'gf', parent2: 'gm' }, gf: {}, gm: { spouse: 'gf' }, sis: { parent: 'gf', parent2: 'gm' }, ex: { spouse: 'ira', former: 1 },
  lori: { parent: 'ph', parent2: 'sol', spouse: 'mark' }, zach: { parent: 'mark', parent2: 'lori' },
  ...Object.fromEntries([0, 1, 2, 3].flatMap(i => [['son' + i, { parent: 'ira', parent2: 'ex' }], ['wife' + i, { spouse: 'son' + i }], ['kid' + i, { parent: 'son' + i, parent2: 'wife' + i }]])),
};
check('a family whose grandparents are known still sits right next to its relatives', () => {
  const r = place(family); assert.ok(r.again, 'same place when drawn again');
  assert.equal(row(r, 'son0'), row(r, 'lori')); assert.equal(row(r, 'ira'), row(r, 'lori') - 1); assert.equal(row(r, 'gf'), row(r, 'ira') - 1); assert.equal(row(r, 'sis'), row(r, 'ira')); assert.equal(row(r, 'kid0'), row(r, 'zach'));
});
check('nobody else stands between brothers and sisters', () => {
  const r = place(family); assert.deepEqual(together(r, ['son0', 'son1', 'son2', 'son3']).filter(i => !/^(son|wife)/.test(i)), []);
  assert.deepEqual(together(r, ['mark', 'bruce', 'mike']).filter(i => !['mark', 'bruce', 'mike', 'lori'].includes(i)), []);
  assert.deepEqual(together(r, ['lori', 'son0', 'son1', 'son2', 'son3']).filter(i => !/^(son|wife|lori|mark)/.test(i)), []);
});
check('no cards overlap', () => { const r = place(family); r.order.forEach(o => o.forEach((id, i) => { if (i) assert.ok(r.pos[id].x - r.pos[o[i - 1]].x >= 156 + 17); })); });
check('relatives married across generations still get a place below their parents', () => {
  const r = place({ g: {}, x: { parent: 'g' }, y: { parent: 'g' }, y2: { parent: 'y' }, y3: { parent: 'y2', spouse: 'x' }, a: {}, a1: { parent: 'a' }, a2: { parent: 'a', spouse: 'y2' } });
  for (const [c, p] of [['x', 'g'], ['y', 'g'], ['y2', 'y'], ['y3', 'y2'], ['a1', 'a'], ['a2', 'a']]) assert.ok(row(r, c) > row(r, p), `${c} below ${p}`);
});
