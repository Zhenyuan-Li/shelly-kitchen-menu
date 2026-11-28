# Shelly Kitchen Menu

A local-first weekly menu planner with a Chinese editing interface, illustrated previews, A4 printing, and editable Word exports. Plan lunch and dinner for seven days, with blank areas left for handwritten additions. Weekends appear as two side-by-side cards.

## Quick start

Requires Node.js 22 or later.

```sh
npm install
npm start
```

Open [http://127.0.0.1:3000](http://127.0.0.1:3000).

For development, run `npm run dev` to restart the server when server files change. Refresh the browser after editing frontend files. If the default port is occupied, stop the existing server or use `PORT=3001 npm start`.

## Using the planner

The interface remains in Chinese. The steps below describe its controls in English.

1. Choose a start date or move to the previous or next week. A menu covers seven consecutive days and does not need to start on Monday.
2. Enter one dish per line. Leave undecided meals blank for handwriting after printing.
3. Optionally combine lunch and dinner. After confirmation, existing dinner dishes move into the combined meal.
4. Save the menu using the save button or Cmd/Ctrl + S. Changes are not saved automatically; leaving with unsaved changes prompts for confirmation.
5. Print or save as PDF using A4 portrait at 100% scale. Enable background graphics and disable browser headers and footers.
6. Download a Word document to continue editing. Word and browser exports share the same data but use different layouts; Word does not reproduce the browser's rounded corners. The reference menu was verified as one page. Longer content may add pages in Word. The browser preview scales to fit A4 and warns when content becomes too dense.

Each meal supports up to eight dishes, with up to 80 characters per dish. Titles support up to 30 characters. Dates must fall between 2000 and 2100. Use the backup and import controls to transfer menu data.

## Project structure

```text
public/                  Editor interface, styles, and illustrations
  js/app.js              Form, preview, and save interactions
  css/admin.css          Editor styling
  css/menu.css           A4 menu and print styling
src/
  domain/menu.js         Dates, menu model, and input validation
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

File-based storage supports a single Node.js instance. Use a database or shared transactional storage before deploying multiple instances.

## Development checks

```sh
npm test
npm run format
```

Tests cover date rollover, leap-day validation, input limits, atomic persistence, concurrent-write conflicts, and HTML escaping. See [verification notes](docs/verification.md) for browser and export checks.

## Deployment

Run the app on a Node.js host or use the included Dockerfile. Configuration is provided through `HOST`, `PORT`, `DATA_DIR`, and `ADMIN_PASSWORD` environment variables. The default listener is local-only. Binding to a non-loopback address requires a management password; use `admin` as the username and the configured password when prompted.

See the [deployment guide](docs/deployment.md) for setup instructions. Back up and migrate personal menu data separately from the source repository.
