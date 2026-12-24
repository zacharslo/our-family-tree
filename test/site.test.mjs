// Drives the real pages in a browser against the Firebase emulators, with made-up people.
import http from 'node:http';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { extname } from 'node:path';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const PW = 'correct horse battery', EMU = 'http://127.0.0.1:9099', out = process.env.SHOTS || 'test-output', project = 'demo-family-tree';
await mkdir(out, { recursive: true });
await fetch(`http://127.0.0.1:8080/emulator/v1/projects/${project}/databases/(default)/documents`, { method: 'DELETE' });
await fetch(`${EMU}/emulator/v1/projects/${project}/accounts`, { method: 'DELETE' });
await fetch(`${EMU}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'family@example.com', password: PW }) });

const types = { '.html': 'text/html', '.js': 'text/javascript' };
const server = http.createServer(async (q, r) => {
  const f = q.url === '/' ? '/index.html' : q.url.split('?')[0];
  try {
    let b = await readFile('.' + f, 'utf8');
    if (f === '/config.js') b = `export const firebaseConfig = {apiKey: 'demo', authDomain: 'x', projectId: '${project}', appId: 'x', emulators: true}; export const familyEmail = 'family@example.com';`;
    if (f === '/index.html') b = b.replace("connect-src 'self'", "connect-src 'self' http://127.0.0.1:9099 http://127.0.0.1:8080");
    r.writeHead(200, { 'content-type': types[extname(f)] || 'text/plain' }).end(b);
  } catch { r.writeHead(404).end(); }
}).listen(0);
await new Promise(ok => server.on('listening', ok));
const url = `http://127.0.0.1:${server.address().port}/`;
const browser = await chromium.launch(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {});
const errors = [];
const open = async (opts = {}) => {
  const c = await browser.newContext({ viewport: { width: 1280, height: 800 }, ...opts }), p = await c.newPage(); p.setDefaultTimeout(8000);
  p.on('pageerror', e => errors.push(String(e))); p.on('console', m => { if (m.type() === 'error' && !/fonts\.g|400 \(Bad|ERR_/.test(m.text())) errors.push(m.text()); });
  await p.goto(url); return p;
};
const signIn = async (p, pw = PW, who = '') => { await p.fill('[name=password]', pw); await p.fill('[name=who]', who); await p.click('#lf button'); };
const saved = p => p.getByText('Saved for the whole family').waitFor();
const card = (p, name) => p.locator('#cards .p', { hasText: name });
const step = async (what, fn) => { await fn(); console.log('ok  ' + what); };
let mum, dad;

await step('locked page shows no tree', async () => { mum = await open(); await mum.locator('#login').waitFor(); assert.equal(await mum.locator('#bar').isVisible(), false); await mum.screenshot({ path: `${out}/login.png` }); });
await step('wrong password is refused', async () => { await signIn(mum, 'nope nope'); await mum.getByText('That password didn’t work').waitFor(); });
await step('family password opens the tree', async () => { await signIn(mum, PW, 'Mum'); await mum.getByText('Plant your tree').waitFor(); });
await step('load starting people from a backup file', async () => {
  const people = { a: { name: 'Ann Example', born: '1950', died: '', note: '' }, b: { name: 'Bob Example', born: '1948', died: '2010', note: '', spouse: 'a' }, c: { name: 'Cal Example', born: '1980', died: '', note: '', parent: 'a', parent2: 'b' }, d: { name: 'Dee Example', born: '1983', died: '', note: '', parent: 'c' } };
  await writeFile(`${out}/start.json`, JSON.stringify({ familyTree: 1, people }));
  await mum.setInputFiles('#restore', `${out}/start.json`); await mum.getByText('Load them').click(); await card(mum, 'Cal').waitFor(); await saved(mum);
});
await step('sign-in is remembered after reload', async () => { await mum.reload(); await card(mum, 'Ann').waitFor(); });
await step('edits appear live on a second device', async () => {
  dad = await open({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }); await signIn(dad, PW, 'Dad'); await card(dad, 'Cal').waitFor();
  await card(mum, 'Cal').click(); await mum.getByText('Edit details').click(); await mum.fill('#f_note', 'Loved sailing'); await mum.click('#pf .pri'); await saved(mum);
  await card(dad, 'Cal').click(); await dad.getByText('Loved sailing').waitFor(); await dad.screenshot({ path: `${out}/phone-card.png` });
});
await step('two people editing different details keep both', async () => {
  await dad.getByText('Edit details').click(); await dad.screenshot({ path: `${out}/phone-form.png` });
  await mum.getByText('Edit details').click(); await mum.fill('#f_born', '1981'); await mum.click('#pf .pri'); await saved(mum);
  await dad.fill('#f_maiden', 'Calvin'); await dad.click('#pf .pri'); await mum.getByText('née Calvin').waitFor(); assert.match(await mum.locator('#card').innerText(), /1981/);
});
await step('add a child and the other parent', async () => {
  await dad.getByText('Add a relative').click(); await dad.screenshot({ path: `${out}/phone-relative.png` }); await dad.locator('#wz').getByText('Child', { exact: true }).click(); await dad.fill('#f_name', 'Eli Example'); await dad.click('#pf .pri'); await card(mum, 'Eli').waitFor();
  await card(mum, 'Dee').click(); await mum.getByText('Add a relative').click(); await mum.getByText('Other parent').click(); await mum.fill('#f_name', 'Fay Other'); await mum.click('#pf .pri'); await card(mum, 'Fay').waitFor(); await saved(mum);
  assert.match(await mum.locator('#card').innerText(), /Dee|Cal/);
  await card(mum, 'Dee').click(); assert.match(await mum.locator('#card .rel').first().innerText(), /Cal[\s\S]*Fay/);
  await card(mum, 'Eli').click(); assert.doesNotMatch(await mum.locator('#card .rel').first().innerText(), /Fay/);
});
await step('photo upload shows on both devices', async () => {
  const png = await mum.evaluate(async () => { const c = document.createElement('canvas'); c.width = 3000; c.height = 2000; const g = c.getContext('2d'); for (let i = 0; i < 4000; i++) { g.fillStyle = `hsl(${i * 37 % 360} 70% 50%)`; g.fillRect(i * 71 % 3000, i * 53 % 2000, 90, 60); } return c.toDataURL('image/png').split(',')[1]; });
  await card(mum, 'Dee').click(); const fc = mum.waitForEvent('filechooser'); await mum.getByText('Add photos').click(); await (await fc).setFiles({ name: 'p.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') });
  await mum.locator('#card .gal img[src^="data:"]').waitFor(); await card(dad, 'Dee').locator('img').waitFor(); await mum.locator('#card .gal button').click(); await mum.locator('#lbImg[src^="data:"]').waitFor(); assert.equal(await mum.locator('#lbImg').evaluate(i => i.naturalWidth > 700), true); await mum.locator('#lbActs').getByText('Close').click();
});
await step('delete, then undo from recent changes', async () => {
  await card(mum, 'Eli').click(); await mum.getByText('More…').click(); await mum.locator('#card .warn').click(); await mum.locator('#card .warn').click(); await card(dad, 'Eli').waitFor({ state: 'detached' }); await saved(mum);
  await mum.click('#menu'); await mum.getByText('Recent changes and undo').click(); await mum.getByText('Deleted Eli Example').waitFor(); await mum.getByText(/^Dad · /).first().waitFor(); await mum.screenshot({ path: `${out}/history.png` });
  await mum.locator('.hist li').first().getByText('Undo').click(); await card(dad, 'Eli').waitFor();
});
await step('backup downloads with people and photos', async () => {
  await mum.click('#menu'); const dl = mum.waitForEvent('download'); await mum.getByText('Download a backup').click(); const b = JSON.parse(await readFile(await (await dl).path(), 'utf8'));
  assert.equal(Object.keys(b.people).length, 6); assert.equal(Object.keys(b.photos).length, 1); assert.equal(Object.keys(b.thumbs).length, 1);
});
await step('guided questions add a sibling', async () => { await card(mum, 'Dee').click(); await mum.locator('#card').getByText('Guided questions').click(); for (let i = 0; i < 2; i++) await mum.locator('#wz').getByText('No, skip').click(); await mum.getByText('brothers or sisters').waitFor(); await mum.locator('#wz input').first().fill('Gus Example'); await mum.locator('#wz .pri').click(); await card(dad, 'Gus').waitFor(); });
// ---- half and step family, and merging duplicates
// a big tree doesn't fit on screen, so press the card wherever it is
const tap = (p, name) => card(p, name).first().dispatchEvent('click');
const more = async (p, name, item) => { await tap(p, name); if (await p.getByText('More…').isVisible()) await p.getByText('More…').click(); await p.locator('#card').getByText(item).click(); };
const rel = async (p, label) => { const b = p.locator('#card .rel').filter({ hasText: new RegExp('^' + label) }); return await b.count() ? (await b.first().locator('button').evaluateAll(l => l.map(x => x.title))).sort() : []; };
const relative = async (p, name, item) => { await tap(p, name); await p.getByText('Add a relative').click(); await p.locator('#wz').getByText(item, { exact: true }).click(); };
const wz = (p, text) => p.locator('#wz').getByText(text, { exact: true });
const load = async (p, people) => { await writeFile(`${out}/load.json`, JSON.stringify({ familyTree: 1, people })); await p.setInputFiles('#restore', `${out}/load.json`); await p.getByText('Load them').click(); await p.locator('#wiz').waitFor({ state: 'hidden' }); await saved(p); };
const undoLast = async p => { await p.click('#menu'); await p.getByText('Recent changes and undo').click(); await p.locator('.hist li').first().getByText('Undo').click(); await p.locator('#wiz').waitFor({ state: 'hidden' }); };
const data = async p => { await p.keyboard.press('Escape'); await p.click('#menu'); const dl = p.waitForEvent('download'); await p.getByText('Download a backup').click(); return JSON.parse(await readFile(await (await dl).path(), 'utf8')).people; };
const who = (name, x = {}) => ({ name, born: '', died: '', note: '', ...x });

await step('a parent becomes a step-parent for all the brothers at once', async () => {
  await mum.keyboard.press('Escape');
  await load(mum, { ph: who('Phyl Hart'), so: who('Sol Finch', { spouse: 'ph' }), ir: who('Ira Hart', { spouse: 'ph' }), lo: who('Lori Finch', { parent: 'ph', parent2: 'so' }), ...Object.fromEntries(['Rob', 'Jon', 'Ken', 'Ada'].map((n, i) => ['s' + i, who(n + ' Hart', { parent: 'ph', parent2: 'ir', solo: 1 })])) });
  await tap(mum, 'Lori'); assert.equal((await rel(mum, 'Half-siblings')).length, 4); assert.equal((await rel(mum, 'Step-siblings')).length, 0);
  await more(mum, 'Rob', 'Parent or step-parent?'); await wz(mum, 'Ira is Rob’s parent, Phyl is the step-parent').click(); await wz(mum, 'Yes, change all of them').click(); await saved(mum);
  assert.deepEqual(await rel(mum, 'Child of'), ['Ira Hart']); assert.deepEqual(await rel(mum, 'Step-parent'), ['Phyl Hart']); assert.equal((await rel(mum, 'Siblings')).length, 3); assert.deepEqual(await rel(mum, 'Step-siblings'), ['Lori Finch']);
  await tap(mum, 'Lori'); assert.equal((await rel(mum, 'Step-siblings')).length, 4); assert.equal((await rel(mum, 'Half-siblings')).length, 0);
  await tap(mum, 'Phyl'); assert.equal((await rel(mum, 'Step-children')).length, 4); assert.equal(await mum.locator('#cards .p.step').count(), 4); await mum.screenshot({ path: `${out}/step.png` });
});
await step('add a stepchild, step-sibling, half-sibling and step-parent', async () => {
  const fill = async n => { await mum.fill('#f_name', n); await mum.click('#pf .pri'); await card(mum, n).waitFor(); await saved(mum); };
  await relative(mum, 'Phyl', 'Stepchild'); await wz(mum, 'Ira Hart').click(); await fill('Eve Hart'); assert.deepEqual(await rel(mum, 'Step-parent'), ['Phyl Hart']);
  await relative(mum, 'Lori', 'Step-brother or step-sister'); await fill('Fin Hart'); assert.deepEqual(await rel(mum, 'Child of'), ['Ira Hart']);
  await relative(mum, 'Lori', 'Half-brother or half-sister'); await wz(mum, 'Phyl Hart').click(); await wz(mum, 'Ira Hart').click(); await fill('Gil Hart'); assert.deepEqual(await rel(mum, 'Child of'), ['Ira Hart', 'Phyl Hart']);
  await tap(mum, 'Lori'); assert.deepEqual(await rel(mum, 'Half-siblings'), ['Gil Hart']);
  await load(mum, { a: who('Abe Lone'), b: who('Ben Lone', { parent: 'a' }) }); await relative(mum, 'Ben', 'Step-parent'); await fill('Cat New');
  await tap(mum, 'Ben'); assert.deepEqual(await rel(mum, 'Child of'), ['Abe Lone']); assert.deepEqual(await rel(mum, 'Step-parent'), ['Cat New']);
});
// the same couple entered in two branches, each copy with its own parents, dates that disagree and a stand-in child
const twice = {
  y1: who('Yan Trup', { born: '1869' }), t1: who('Tau Gold', { spouse: 'y1' }), z1: who('Zed Sloan'), m1: who('Max Sloan', { born: '1891', died: '1982', parent: 'z1', note: 'Born in Romania' }), j1: who('Jen Sloan', { born: '1893', died: '1985', maiden: 'Jen Trup', parent: 'y1', spouse: 'm1' }),
  k1: who('Leo Sloan', { parent: 'm1' }), k2: who('Marty Sloan', { parent: 'm1' }), w2: who('Wife Two', { spouse: 'm1', former: 1 }), k3: who('Kid Three', { parent: 'm1', parent2: 'w2' }),
  o1: who('Old Ober'), y2: who('Yan (Louis) Trup', { born: '1869', parent: 'o1' }), t2: who('Pera Kas', { spouse: 'y2' }), sis: who('Sis Trup', { parent: 'y2' }), j2: who('Jen Trup (Sheina)', { born: '1893', died: '1985', parent: 'y2' }), m2: who('Max Sloan (Meshulam)', { born: '1891', died: '1992', spouse: 'j2', note: 'Loved chess' }), ph: who('see Sloan tree for next', { parent: 'j2' })
};
for (const k of ['k1', 'k2']) twice[k].parent2 = 'j1';
await step('merging one person also joins the partner and parents, and connects the branches', async () => {
  await load(mum, twice); await more(mum, 'Jen Trup (Sheina)', 'Merge with a duplicate'); await mum.screenshot({ path: `${out}/merge-pick.png` });
  await mum.locator('#wz .chips button').first().click(); await mum.locator('#wz .pri').click(); await mum.getByText('Choose which details are right first.').waitFor();
  await mum.locator('#wz select').selectOption('Jen Sloan'); await mum.locator('#wz .pri').click();
  await wz(mum, 'Are these two also the same person?').waitFor(); const sel = mum.locator('#wz select'); assert.equal(await sel.count(), 2); await sel.nth(0).selectOption('Max Sloan'); await sel.nth(1).selectOption('1982'); await mum.screenshot({ path: `${out}/merge-ask.png` }); await mum.locator('#wz .pri').click();
  await mum.locator('#wz select').selectOption('Yan Trup'); await mum.locator('#wz .pri').click();
  await mum.locator('#wz .hist').getByText('Tau Gold').waitFor(); await mum.locator('#wz .pri').waitFor(); await mum.locator('#wz select').selectOption('Tau Gold'); await mum.locator('#wz .pri').click();
  await tap(dad, 'Max Sloan (Meshulam)'); await more(dad, 'Max Sloan (Meshulam)', 'Merge with a duplicate'); await dad.locator('#wz .chips button').first().click(); await dad.screenshot({ path: `${out}/phone-merge.png` }); await dad.keyboard.press('Escape');
  await wz(mum, 'Merge these 4 pairs?').waitFor(); await mum.locator('#wz .chk input').check(); await mum.screenshot({ path: `${out}/merge-confirm.png` }); await wz(mum, 'Merge').click(); await saved(mum); await mum.screenshot({ path: `${out}/merged.png` });
  assert.equal(await mum.locator('#cards .p').count(), 11); assert.deepEqual(await rel(mum, 'Child of'), ['Tau Gold', 'Yan Trup']); assert.deepEqual(await rel(mum, 'Partner'), ['Max Sloan']); assert.deepEqual(await rel(mum, 'Siblings'), ['Sis Trup']); assert.deepEqual(await rel(mum, 'Children'), ['Leo Sloan', 'Marty Sloan']);
  await tap(mum, 'Max'); assert.deepEqual(await rel(mum, 'Former partner'), ['Wife Two']); assert.deepEqual(await rel(mum, 'Children with Wife'), ['Kid Three']); assert.deepEqual(await rel(mum, 'Child of'), ['Zed Sloan']);
  const t = await mum.locator('#card').innerText(); for (const s of ['1891 – 1982', 'Born in Romania', 'Loved chess', 'Also known as Max Sloan (Meshulam)']) assert.ok(t.includes(s), s);
  await tap(mum, 'Yan'); assert.deepEqual(await rel(mum, 'Child of'), ['Old Ober']); await card(dad, 'Pera').waitFor({ state: 'detached' });
});
await step('one undo takes the whole merge back', async () => {
  await mum.click('#menu'); await mum.getByText('Recent changes and undo').click(); await mum.getByText(/^Merged duplicate .*Deleted see Sloan/).waitFor(); await mum.keyboard.press('Escape');
  await undoLast(mum); await card(mum, 'Pera').waitFor(); assert.deepEqual(await data(mum), twice);
});
await step('answering no keeps the partners apart', async () => {
  await more(mum, 'Jen Trup (Sheina)', 'Merge with a duplicate'); await mum.locator('#wz .chips button').first().click(); await mum.locator('#wz select').selectOption('Jen Sloan'); await mum.locator('#wz .pri').click();
  await wz(mum, 'No, different people').click(); await wz(mum, 'No, different people').click(); await wz(mum, 'Who are Jen’s parents?').waitFor(); await wz(mum, 'Yan Trup and Tau Gold').click(); await wz(mum, 'Merge').click(); await saved(mum);
  assert.deepEqual(await rel(mum, 'Partners'), ['Max Sloan', 'Max Sloan (Meshulam)']); assert.deepEqual(await rel(mum, 'Child of'), ['Tau Gold', 'Yan Trup']); assert.deepEqual(await rel(mum, 'Children with Max Sloan'), ['Leo Sloan', 'Marty Sloan']);
  await undoLast(mum); await card(mum, 'Jen Trup (Sheina)').waitFor(); assert.deepEqual(await data(mum), twice);
});
await step('find duplicates lists the pairs, and impossible merges are refused', async () => {
  await mum.click('#menu'); await mum.getByText('Find duplicates').click(); assert.equal(await mum.locator('#wz .chips button').count(), 3); await mum.keyboard.press('Escape');
  await load(mum, { g: who('Gran One'), a: who('Ann One', { parent: 'g' }), u: who('Uma One', { parent: 'g' }), x: who('Xav One', { parent: 'a' }), y: who('Yul Two', { spouse: 'x' }), h: who('Hal One', { spouse: 'g' }) });
  await more(mum, 'Uma', 'Merge with a duplicate'); assert.equal((await mum.locator('#wz select option').allInnerTexts()).some(t => /^Gran/.test(t)), false);
  await mum.keyboard.press('Escape'); await more(mum, 'Yul', 'Merge with a duplicate'); await mum.locator('#wz select').selectOption('h'); await mum.locator('#wz select').selectOption('Hal One'); await mum.locator('#wz .pri').click(); await wz(mum, 'Merge').click(); await wz(mum, 'These can’t be merged').waitFor(); assert.equal(await mum.locator('#cards .p').count(), 6); await mum.keyboard.press('Escape');
});
await step('a family button colours in that family, and pressing it again clears it', async () => {
  await load(mum, { g: who('Gus Ash'), a: who('Amy Ash', { parent: 'g' }), b: who('Bo Birch', { spouse: 'a' }), r: who('Ray Birch'), q: who('Quin Cedar'), w: who('Wes Cedar', { parent: 'q' }) });
  const lit = async () => (await mum.locator('#cards .p.lit b').allInnerTexts()).sort(), ash = mum.locator('#legend button', { hasText: 'Ash' }); await ash.click();
  assert.deepEqual(await lit(), ['Amy Ash', 'Bo Birch', 'Gus Ash']); await mum.screenshot({ path: `${out}/family-colour.png` });
  await ash.click(); assert.deepEqual(await lit(), []);
});
await step('suggestions load beside the tree, and people the family confirmed go straight in', async () => {
  await load(mum, { mo: who('Moe Oak'), je: who('Jess Oak', { parent: 'mo' }), ke: who('Ken Elm'), wi: who('Ann Elm', { spouse: 'ke' }), ad: who('Ada Elm') });
  const why = { why: 'Named in an obituary', src: [{ t: 'Obituary', u: 'https://example.org/o' }, { t: 'Bad', u: 'javascript:alert(1)' }], status: 'open' };
  const people = { jo: { name: 'Joe Lark', sure: 1, order: 1, near: 'partner', nearId: 'je', nearName: 'Jess Oak', ...why }, ju: { name: 'July Lark', sure: 1, order: 2, near: 'child', nearId: 'gone', nearName: 'Jess Oak', parent2: 'jo', ...why }, za: { name: 'Zed Zlo', sure: 3, order: 3, ...why }, zb: { name: 'Zoe Zlo', sure: 3, order: 4, parent: 'za', ...why } };
  await writeFile(`${out}/maybe.json`, JSON.stringify({ familySuggestions: 1, add: [{ name: 'Ann Elm', near: 'partner', nearId: 'ke', nearName: 'Ken Elm' }, { name: 'Kit Elm', ask: [{ id: 'ke', name: 'Ken Elm' }, { id: 'ad', name: 'Ada Elm' }] }], people }));
  await mum.setInputFiles('#restore', `${out}/maybe.json`); await mum.getByText('Load them').click();
  await wz(mum, 'Is Ann Elm already in the tree?').waitFor(); await wz(mum, 'Yes, same person').click(); await wz(mum, 'Ken Elm and Ann Elm').click();
  await mum.locator('h1', { hasText: 'Speculative Additions' }).waitFor(); await mum.locator('#cards .p.maybe').nth(3).waitFor(); assert.equal(await mum.locator('#cards .p.maybe').count(), 4); assert.equal(await mum.locator('#cards .p.known').count(), 2); await mum.screenshot({ path: `${out}/spec.png` });
  assert.equal(await dad.locator('#cards .p').count(), 6); await card(dad, 'Kit').waitFor(); await dad.locator('#specBtn', { hasText: '(4)' }).waitFor();
});
await step('confirming moves someone into the tree, with their family links', async () => {
  await tap(mum, 'July'); assert.match(await mum.locator('#card').innerText(), /Child of Jess Oak and Joe Lark[\s\S]*Strong match/); assert.equal(await mum.locator('#card a').count(), 1); await mum.screenshot({ path: `${out}/spec-card.png` });
  await mum.locator('#card').getByText('Confirm').click(); await mum.locator('#wz .pri').click(); await card(dad, 'July').waitFor();
  await mum.click('#guide'); await wz(mum, 'Is Joe Lark family?').waitFor(); await mum.screenshot({ path: `${out}/spec-review.png` }); await wz(mum, 'Confirm').click(); await mum.locator('#wz .pri').click(); await wz(mum, 'Is Zed Zlo family?').waitFor(); await wz(mum, 'Stop').click();
  await tap(dad, 'July'); assert.deepEqual(await rel(dad, 'Child of'), ['Jess Oak', 'Joe Lark']); await dad.keyboard.press('Escape');
});
await step('ruling someone out, putting them back, and undoing a confirmation', async () => {
  await tap(mum, 'Zed'); await mum.locator('#card').getByText('Not family').click(); await card(mum, 'Zed').waitFor({ state: 'detached' }); await mum.click('#menu'); await wz(mum, 'Ruled out or settled').click(); await wz(mum, 'Zed Zlo').click(); await card(mum, 'Zed').waitFor();
  await undoLast(mum); await card(mum, 'Joe').waitFor(); await card(dad, 'Joe').waitFor({ state: 'detached' });
  await tap(mum, 'Zoe'); await mum.locator('#card').getByText('Confirm').click(); await mum.locator('#wz').getByText(/linked to Zed Zlo/).waitFor(); await mum.locator('#wz .pri').click(); await card(dad, 'Zoe').waitFor();
  await tap(mum, 'Zed'); await mum.locator('#card').getByText('Confirm').click(); assert.equal(await mum.locator('#wz select').first().inputValue(), 'parent'); await mum.locator('#wz .pri').click(); await card(dad, 'Zed').waitFor(); await tap(dad, 'Zoe'); assert.deepEqual(await rel(dad, 'Child of'), ['Zed Zlo']); await dad.keyboard.press('Escape');
  await dad.locator('#specBtn').click(); await card(dad, 'Joe').waitFor(); await dad.screenshot({ path: `${out}/phone-spec.png` }); await dad.locator('#specBtn').click(); await card(dad, 'Zoe').waitFor();
  await mum.click('#specBtn'); await card(mum, 'Moe').waitFor();
});
await step('a suggested parent stands above the person in the tree', async () => {
  const people = { pa: { name: 'Pat Oak', sure: 2, order: 5, near: 'parent', nearName: 'Moe Oak', why: 'Named on a headstone', src: [], status: 'open' } };
  await writeFile(`${out}/parent.json`, JSON.stringify({ familySuggestions: 1, people })); await mum.setInputFiles('#restore', `${out}/parent.json`); await mum.getByText('Load them').click();
  await card(mum, 'Pat').waitFor(); const y = async n => parseFloat(await card(mum, n).evaluate(e => e.style.top)); assert.ok(await y('Pat') < await y('Moe'));
  await tap(mum, 'Pat'); assert.match(await mum.locator('#card').innerText(), /Parent of Moe Oak/); await mum.locator('#card').getByText('Confirm').click(); await mum.locator('#wz .pri').click(); await card(dad, 'Pat').waitFor();
  await tap(dad, 'Moe'); assert.deepEqual(await rel(dad, 'Child of'), ['Pat Oak']); await dad.keyboard.press('Escape'); await mum.click('#specBtn');
});
await step('a possible mistake is marked on the person, and can be settled or brought back', async () => {
  const chk = (nearId, nearName, why, sure) => ({ name: nearName, sure, order: 1, near: 'check', nearId, nearName, why, src: [], status: 'open' });
  const people = { c1: chk('mo', 'Moe Oak', 'Born after his own daughter', 1), c2: chk('ad', 'Ada Elm', 'The year disagrees with an obituary', 3), c3: chk('gone', 'Nobody Here', 'No longer in the tree', 3) }, before = await dad.locator('#cards .p').count();
  await writeFile(`${out}/check.json`, JSON.stringify({ familySuggestions: 1, people })); await mum.setInputFiles('#restore', `${out}/check.json`); await wz(mum, /3 possible mistakes/).waitFor(); await mum.getByText('Load them').click();
  await mum.locator('#cards .p.check').nth(1).waitFor(); assert.equal(await mum.locator('#cards .p.check').count(), 2); assert.equal(await dad.locator('#cards .p').count(), before);
  await tap(mum, 'Moe'); assert.match(await mum.locator('#card').innerText(), /Can’t be right[\s\S]*Born after his own daughter/); await mum.screenshot({ path: `${out}/check-card.png` }); await mum.locator('#card').getByText('Ours is right').click(); await mum.locator('#cards .p.check').nth(1).waitFor({ state: 'detached' });
  await mum.click('#menu'); await wz(mum, 'Ruled out or settled').click(); await wz(mum, 'Moe Oak').click(); await mum.locator('#cards .p.check').nth(1).waitFor();
  await mum.click('#guide'); await wz(mum, /Is this right for Moe Oak/).waitFor(); await wz(mum, 'It’s fixed now').click(); await mum.locator('#cards .p.check').nth(1).waitFor({ state: 'detached' }); await mum.waitForTimeout(300); if (await mum.locator('#wz').isVisible()) await mum.locator('#wz .acts button', { hasText: /Stop|Close/ }).first().click();
  await mum.click('#specBtn'); await card(mum, 'Moe').waitFor();
});
if (process.env.REAL) await step('the real files load', async () => {
  const base = '/mnt/project-files/family-tree-setup/'; await load(mum, JSON.parse(await readFile(base + 'family-tree-starting-data.json', 'utf8')).people);
  await mum.setInputFiles('#restore', base + 'suggested-relatives.json'); await mum.getByText('Load them').click();
  for (const n of ['Kaitlyn', 'Olivia']) { await wz(mum, `Whose child is ${n}?`).waitFor(); await mum.locator('#wz .chips button').nth(2).click(); }
  await mum.locator('h1', { hasText: 'Speculative Additions' }).waitFor(); await mum.waitForTimeout(1500); await mum.keyboard.press('Escape'); await mum.click('#fit'); await mum.waitForTimeout(900); console.log(await mum.locator('#cards .p.maybe').count(), await mum.locator('#cards .p.known').count()); await mum.screenshot({ path: `${out}/real-spec.png` });
  await tap(mum, 'Meschulim'); await mum.waitForTimeout(900); await mum.screenshot({ path: `${out}/real-card.png` }); await mum.click('#specBtn'); await mum.waitForTimeout(900); await mum.screenshot({ path: `${out}/real-main.png` });
});
await step('signing out locks the page', async () => { await mum.screenshot({ path: `${out}/tree.png` }); await mum.keyboard.press('Escape'); await mum.click('#menu'); await mum.getByText('Sign out on this device').click(); await mum.locator('#login').waitFor(); assert.equal(await mum.locator('#cards .p').count(), 0); });
assert.deepEqual(errors, []);
await browser.close(); server.close(); console.log('site checks passed');
