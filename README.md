# Weekly Chinese Menu

A reusable visual prototype for a Chinese weekly menu. The current milestone is design review; Word export and free-text ingestion will follow after design approval.

## Preview

Open `demo.html` in a browser.

## Rebuild

```sh
python3 build_demo.py
python3 build_demo.py --data menu.json --output demo.html
```

`menu.json` holds the menu content, `template.html` controls the design, and `build_demo.py` produces the preview using only the Python standard library.

## Content decisions

- The repeated five-day menu is included once.
- The empty Wednesday item is omitted.
- Dates use 2026, consistent with the provided weekdays.
- Thursday and Friday require no packed lunch; dinner areas are blank for handwriting.
- The date range includes November 28 through December 4, 2026.
- Original dish names and meal assignments are preserved.
- All source code comments and docstrings are English.

## Next milestone

After visual approval, add free-text parsing and editable DOCX generation with this visual hierarchy. The browser preview is a design proposal, not a guarantee of Word pagination.

## A4 printing

The print stylesheet targets one A4 portrait page with 10 mm margins. Thursday and Friday have a full-width writing area beside the date, with the no-packed-lunch note below the weekday. The current PDF was checked to contain one A4 page and visually reviewed.

To export with Node.js and Playwright available:

```sh
node print_pdf.cjs demo.html menu-a4.pdf
```

Set `PLAYWRIGHT_MODULE` to an installed Playwright package path and `CHROMIUM_EXECUTABLE` to an installed Chromium or Chrome executable if needed. For browser printing choose A4 portrait, 100% scale, background graphics enabled, and browser headers/footers disabled. The generated PDF is the verified print reference. Recheck pagination after changing menu content.
