# Bundled document readers

These files are bundled locally so the extension does not load executable code from a CDN.

- `pdf.min.mjs` and `pdf.worker.min.mjs`: PDF.js (`pdfjs-dist`) 4.10.38, Apache-2.0. See `LICENSE.pdfjs-dist`.
- `mammoth.browser.min.js`: Mammoth 1.12.1, BSD-2-Clause. See `LICENSE.mammoth`.

Only user-selected local files are passed to these readers. PDF.js receives an `ArrayBuffer`; Mammoth receives a DOCX `ArrayBuffer`. Neither integration is configured with a remote document URL.
