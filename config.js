// Firebase web settings. These identify the project and are safe to be public;
// the data is protected by the family password and firestore.rules.
export const firebaseConfig = {
  apiKey: '',
  authDomain: '',
  projectId: '',
  appId: ''
};

// The one shared account behind the family password. Nobody receives mail at
// this address. It must match the address in firestore.rules.
export const familyEmail = 'family@example.com';
