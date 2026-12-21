// Firebase web settings. These identify the project and are safe to be public;
// the data is protected by the family password and firestore.rules.
export const firebaseConfig = {
  apiKey: 'AIzaSyC4G85aHwrPb4fEj8O_gpnYwGRRsNAnN6c',
  authDomain: 'our-family-tree-30fe2.firebaseapp.com',
  projectId: 'our-family-tree-30fe2',
  appId: '1:1054635883349:web:61253e3f06acb0b8f6cddc'
};

// The one shared account behind the family password. Nobody receives mail at
// this address. It must match the address in firestore.rules.
export const familyEmail = 'family@example.com';
