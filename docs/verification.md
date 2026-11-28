# Verification

## Automated domain and persistence checks

Run `npm test` for date rollover, leap-day validation, schema boundaries, atomic persistence, stale-write conflict detection, and markup escaping.

## Browser checks

The implementation was exercised in Chromium at desktop and 390 px mobile widths:

- Open an existing week and create the following week.
- Edit lunch and dinner, save, reload, and verify persisted content.
- Switch back through the saved-week selector.
- Download an editable DOCX from the editor.
- Print the preview to A4 PDF.
- Check browser errors and horizontal mobile overflow.

## Export checks

The representative seven-day menu was printed as one A4 page. Word output was rendered with the bundled LibreOffice renderer and reviewed visually. Browser and Word layouts intentionally use their own rendering primitives and are not pixel-identical. Long user content can increase Word pagination; browser print scales to A4 and reports small scaling ratios.
