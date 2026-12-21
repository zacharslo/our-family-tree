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
await step('signing out locks the page', async () => { await mum.screenshot({ path: `${out}/tree.png` }); await mum.keyboard.press('Escape'); await mum.click('#menu'); await mum.getByText('Sign out on this device').click(); await mum.locator('#login').waitFor(); assert.equal(await mum.locator('#cards .p').count(), 0); });
assert.deepEqual(errors, []);
await browser.close(); server.close(); console.log('site checks passed');
