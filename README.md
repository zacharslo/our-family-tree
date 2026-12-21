# Family tree

A private, shared family tree. Everyone in the family opens the site with one
family password, and can then see and edit the tree. Changes show up for
everyone right away.

No family data lives in this repository. The people, photos and change history
are in a Firebase database that only opens with the family password.

## Set up

1. Create a project at https://console.firebase.google.com (the free Spark plan is enough).
2. **Authentication**: turn on Email/Password, then add one user, `family@example.com`,
   whose password is the family password.
3. **Firestore Database**: create it in production mode, then paste `firestore.rules` into the Rules tab and publish.
4. **Project settings**: add a web app and copy its settings into `config.js`.
5. Open the site, enter the password and load the starting people from a backup file.

To change the family password, delete the user in Authentication and add it again with the new one.
Nothing in the tree is lost.

## Develop

When you change `app.js` or `config.js`, raise the `?v=` number where it is loaded
(`index.html` and the top of `app.js`) so browsers fetch the new copy.

`npm install`, then `npm test` runs the security-rule and browser tests on local
Firebase emulators (needs Java). `npm run build` rebuilds `vendor/firebase.js`.
