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

## Speculative Additions

People who might be family sit in a second tree (the `maybes` collection) until someone confirms them.
Load more with **Menu, Load suggested relatives** and a file like this:

    {"familySuggestions": 1, "people": {"short-id": {
      "name": "...", "maiden": "", "born": "1890", "died": "", "note": "",
      "near": "child", "nearId": "", "nearName": "Name of someone already in the tree",
      "parent": "another-short-id", "parent2": "", "spouse": "",
      "why": "Why they might be family", "src": [{"t": "Source", "u": "https://..."}],
      "sure": 1, "order": 1, "status": "open"}}}

`near` is `child`, `partner` or `parent` and says how they join someone in the tree; `parent`, `parent2` and `spouse`
point at other suggestions. `sure` is 1 (strong), 2 (possible) or 3 (same surname and area only).
With `near` set to `check` the entry is a note that a detail of someone already in the tree (`nearId`) may be wrong;
`sure` is then 1 (can't be right), 2 (probably wrong) or 3 (worth checking).
Suggestions already loaded are skipped. An `add` list holds people to put straight into the tree.
Never commit a real file here: this repository is public.

## Develop

When you change `app.js` or `config.js`, raise the `?v=` number where it is loaded
(`index.html` and the top of `app.js`) so browsers fetch the new copy.

`npm install`, then `npm test` runs the security-rule and browser tests on local
Firebase emulators (needs Java). `npm run build` rebuilds `vendor/firebase.js`.
