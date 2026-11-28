# Shelly Kitchen Menu

A bilingual weekly menu planner with a static production mode and a local server mode, illustrated previews, A4 printing, and editable Word exports. Plan lunch and dinner for seven days, with blank areas left for handwritten additions. Weekends appear as two side-by-side cards.

## Quick start

Requires Node.js 22 or later.

```sh
npm install
npm start
```

Open [http://127.0.0.1:3000](http://127.0.0.1:3000).

For development, run `npm run dev` to restart the server when server files change. Refresh the browser after editing frontend files. If the default port is occupied, stop the existing server or use `PORT=3001 npm start`.

## Using the planner

Choose Chinese or English using the language selector. Guest mode supports editing, preview, printing/PDF and JSON backup/import. Optional cloud accounts add private saving and history. Word export remains a local Node feature.

1. Choose a start date or move to the previous or next week. A menu covers seven consecutive days and does not need to start on Monday.
2. Enter one dish per line. Leave undecided meals blank for handwriting after printing.
3. Optionally combine lunch and dinner. After confirmation, existing dinner dishes move into the combined meal.
4. In local server mode, save the menu using the save button or Cmd/Ctrl + S. Changes are not saved automatically; leaving with unsaved changes prompts for confirmation.
5. Print or save as PDF using A4 portrait at 100% scale. Enable background graphics and disable browser headers and footers.
6. In local server mode, download a Word document to continue editing. Word and browser exports share the same data but use different layouts; Word does not reproduce the browser's rounded corners. The reference menu was verified as one page. Longer content may add pages in Word. The browser preview scales to fit A4 and warns when content becomes too dense.

Each meal supports up to eight dishes, with up to 80 characters per dish. Titles support up to 30 characters. Dates must fall between 2000 and 2100. Use the backup and import controls to transfer menu data.

## Project structure

```text
public/                  Editor interface, styles, and illustrations
  js/app.js              Form, preview, and save interactions
  css/admin.css          Editor styling
  css/menu.css           A4 menu and print styling
src/
  domain/menu.js         Re-exports shared public/js/menu.js validation
  server/index.js        HTTP routes and application entry point
  server/store.js        Weekly storage, atomic writes, and conflict detection
  server/render.js       Browser menu rendering
  server/export-docx.js  Editable Word export
tests/                  Validation and persistence tests
docs/                   Deployment, verification, and illustration notes
```

Local-only directories are excluded from Git:

```text
data/menus/              Saved weekly menus as JSON
data/backups/            Automatic backups of previous revisions
archive/prototype/       Original prototype and exports, if retained locally
.local-private/          Private local history backups, if present
```

A fresh clone starts with a blank menu. Import a backup to restore personal data. Menu files, backups, and prototype exports are not published with the source code. Code comments are in English.

## Data and reliability

Each week is stored in a `YYYY-MM-DD.json` file. Updates use a temporary file in the same directory followed by an atomic rename. The previous revision is retained in `data/backups/`. Revision checks prevent multiple browser tabs from silently overwriting each other's changes.

File-based storage is local-only and supports a single Node.js instance. Guest mode does not store or upload menus; signed-in users can explicitly save to their private cloud account. Download a JSON backup before closing the page; Cmd/Ctrl + S downloads a backup in static mode.

## Development checks

```sh
npm test
npm run format
```

Tests cover date rollover, leap-day validation, input limits, atomic persistence, concurrent-write conflicts, and HTML escaping. See [verification notes](docs/verification.md) for browser and export checks.

## Optional private accounts

No account is needed to edit, preview, print/PDF or download/import a JSON backup. Optional username/password accounts add private cloud saves, searchable menu history and recovery of the last 20 versions per week. Sign-up does not ask for an email address.

Cloud mode uses a Vercel API function and Supabase Auth/Postgres. The original `npm start` file-based mode remains available. Follow [Supabase setup](docs/supabase-setup.md) to create the tables, configure username-only authentication, and fill in your ignored `.env` and Vercel environment variables.

## Deployment

Import the repository into Vercel. `vercel.json` runs tests before publishing `public/` and the `api/cloud.js` function. Without Supabase configuration the app remains usable in guest mode. Local files and backups are never published.

See the [deployment guide](docs/deployment.md) and [Supabase setup](docs/supabase-setup.md). Back up personal menu data separately from the source repository.
