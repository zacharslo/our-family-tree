// Checks who can read and write the database. Run with `npm test`.
import { readFileSync } from 'node:fs';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { doc, getDoc, getDocs, collection, setDoc, deleteDoc, updateDoc, serverTimestamp, setLogLevel } from 'firebase/firestore';
setLogLevel('silent');

const env = await initializeTestEnvironment({ projectId: 'demo-family-tree', firestore: { host: '127.0.0.1', port: 8080, rules: readFileSync('firestore.rules', 'utf8') } });
await env.clearFirestore();
const as = (uid, email, provider = 'password') => env.authenticatedContext(uid, { email, firebase: { sign_in_provider: provider } }).firestore();
const family = as('fam', 'family@example.com'), stranger = as('x', 'stranger@example.org'), anon = env.unauthenticatedContext().firestore(), otherWay = as('y', 'family@example.com', 'google.com');
const ann = { name: 'Ann Example', born: '1950', died: '', note: 'line one\nline two' }, jpg = n => 'data:image/jpeg;base64,' + 'A'.repeat(n);
let n = 0; const ok = async (what, p) => { await p; n++; console.log('ok  ' + what); };

await ok('family adds a person', assertSucceeds(setDoc(doc(family, 'people/a'), ann)));
await ok('family reads the tree', assertSucceeds(getDocs(collection(family, 'people'))));
for (const [who, db] of [['signed out', anon], ['another account', stranger], ['another sign-in method', otherWay]]) {
  for (const c of ['people', 'photos', 'thumbs', 'history', 'maybes']) await ok(`${who} cannot read ${c}`, assertFails(getDocs(collection(db, c))));
  await ok(`${who} cannot write`, assertFails(setDoc(doc(db, 'people/b'), ann)));
  await ok(`${who} cannot delete`, assertFails(deleteDoc(doc(db, 'people/a'))));
}
await ok('unknown fields are refused', assertFails(setDoc(doc(family, 'people/b'), { ...ann, extra: 1 })));
await ok('a nameless person is refused', assertFails(setDoc(doc(family, 'people/b'), { ...ann, name: '' })));
await ok('other collections are refused', assertFails(setDoc(doc(family, 'misc/b'), { a: 1 })));
await ok('a full-size photo is accepted', assertSucceeds(setDoc(doc(family, 'photos/p'), { d: jpg(650000) })));
await ok('an oversized photo is refused', assertFails(setDoc(doc(family, 'photos/q'), { d: jpg(710000) })));
await ok('a non-image is refused', assertFails(setDoc(doc(family, 'photos/q'), { d: 'data:text/html,hi' })));
await ok('photos cannot be erased', assertFails(deleteDoc(doc(family, 'photos/p'))));
await ok('photos cannot be replaced', assertFails(setDoc(doc(family, 'photos/p'), { d: jpg(10) })));
await ok('history can be added', assertSucceeds(setDoc(doc(family, 'history/h'), { at: serverTimestamp(), by: '', changes: [] })));
await ok('history cannot be edited', assertFails(updateDoc(doc(family, 'history/h'), { by: 'x' })));
await ok('history cannot be erased', assertFails(deleteDoc(doc(family, 'history/h'))));
await ok('history dates cannot be faked', assertFails(setDoc(doc(family, 'history/i'), { at: new Date(0), by: '', changes: [] })));
const maybe = { name: 'May Be', why: 'Named in a record', src: [{ t: 'Record', u: 'https://example.org' }], sure: 2, order: 1, status: 'open' };
await ok('family adds a suggestion', assertSucceeds(setDoc(doc(family, 'maybes/m'), maybe)));
await ok('family rules a suggestion out', assertSucceeds(setDoc(doc(family, 'maybes/m'), { ...maybe, status: 'no', by: 'Mum' })));
await ok('an unknown decision is refused', assertFails(setDoc(doc(family, 'maybes/m'), { ...maybe, status: 'later' })));
await ok('suggestions cannot be erased', assertFails(deleteDoc(doc(family, 'maybes/m'))));
await ok('strangers cannot add suggestions', assertFails(setDoc(doc(stranger, 'maybes/n'), maybe)));
await ok('family can delete a person', assertSucceeds(deleteDoc(doc(family, 'people/a'))));
await env.cleanup(); console.log(`${n} rule checks passed`); process.exit(0);
