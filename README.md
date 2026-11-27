# BentoTesting

Repeatable, local comparisons of browser PDF tools. The first suite edits the same synthetic files in ParePDF and BentoPDF and checks the downloaded PDFs independently of the editor. It also captures the ready-to-edit layout at desktop and phone widths. The suite uses generated artwork and synthetic content only.

## First run

The 28 November 2026 run covered ten synthetic desktop cases and two repeated cases at phone width. Both editors exported every case in the final desktop and phone runs. Chrome 158 ran both products on loopback. One phone-width Bento case needed a second file selection in the development server. The Pare entry HTML was pinned to SHA-256 `83a1448ab26f8aba0dd820ccf9f370083e1bfd08f161544804d7a3d3f7e3fee9`. BentoPDF was pinned to v2.8.12, commit `f1d685bcf607c904f0c6fb385e8048974a2bc8b0`.

[Scorecard](edit-pdf-scorecard.json) · [Saved output comparison](edit-pdf-saved-output.png) · [Phone layout comparison](edit-pdf-phone-layout.png)

## What to improve in ParePDF

1. **Show the document immediately on smaller screens.** At a 390 × 844 CSS-pixel viewport, Pare’s document started below the visible area. BentoPDF fit the whole first page above the fold. After a file opens, collapse the introductory copy and file options, fit the page to width, and keep edit, undo, and download within reach. Keep Help and Review Changes accessible. On desktop, retain Pare’s readable fit and direct Download PDF control.
2. **Keep replacement text in its original extraction position and tag.** Pare’s replacements followed the untouched text on all nine desktop text fixtures when extracted with pypdf. Bento kept the source extraction sequence on two of nine. Some PDFs deliberately or incidentally store text in a different order from their visual layout, so this check measures preservation rather than a universal reading-order judgment. In the tagged fixture, the original marked-content section no longer carried the replacement text. Preserve the original stream position and marked-content association on supported edits, and test the exported file with a tagged PDF validator and assistive technology before claiming accessibility preservation. Bento retained the tagged words in this fixture, but repeated the same marked-content ID across three sections. This check does not establish PDF/UA conformance.
3. **Keep the behavior that already works.** In the long replacement fixture, Pare wrapped the new line within the left column. Bento’s output overlapped the neighboring column. Pare also updated the mailto action to the edited address. Bento changed the visible address and kept the old link target. Replacing one reused image in Pare changed only the selected copy. Bento also changed the other copy on the same page. Both preserved the tested form value and internal destination. The independent render showed Bento adding a blue border to that internal link.

## How to run

Requires Node 24, npm, Python 3.11+, and a local public-asset ParePDF replay with the Edit route. The Pare snapshot and BentoPDF source are maintained separately. Review the upstream licences before using their code or binaries outside this comparison.

In one shell, clone and run BentoPDF with its lockfile:

```sh
git clone https://github.com/alam00000/bentopdf.git
cd bentopdf
git checkout f1d685bcf607c904f0c6fb385e8048974a2bc8b0
npm ci --ignore-scripts
node scripts/generate-blog.mjs
node scripts/generate-static-tool-links.mjs
npm run dev -- --host 127.0.0.1 --port 47832
```

In a separate shell at this repository root:

```sh
npm ci --ignore-scripts
npx playwright install chromium
python3 -m venv local/venv
local/venv/bin/pip install -r requirements.txt
npm run fixtures
PARE_SNAPSHOT=/path/to/public-replay \
BENTO_REVISION=f1d685bcf607c904f0c6fb385e8048974a2bc8b0 npm run compare
local/venv/bin/python score.py local/run
```

The harness checks the Pare entry HTML SHA-256 and input PDF SHA-256. Set `PARE_INDEX_SHA256` when deliberately testing a different Pare build, `CHROME_BIN` to use an installed browser, or `RESULTS_DIR` for a separate run. Pass case IDs after `npm run compare --` to repeat cases. The test serves Pare on loopback, supplies synthetic account responses, blocks cross-origin requests, and runs BentoPDF locally. Browser results, screenshots, and PDFs stay under `local/`. Keep proprietary replay assets and customer PDFs out of this public repository.

The score records replacement and adjacent text, extraction order, page dimensions and rotation, fields, links, and pixel differences outside a predefined edit region. It also samples the selected and untouched images on the reuse case. Pixel counts use PDFium at 72 dpi with a 16/255 channel threshold. These checks apply to this corpus. Phone runs emulate the viewport in Chromium, without iPhone Safari or the native keyboard. Export timings are observations from a replay and a development server, so this run does not use them to rank speed.

## Follow-up comparisons

| Tool | Next shared input and pass condition |
| --- | --- |
| Edit PDF | Embedded subset fonts with new glyphs, mixed-script text, signed PDFs, scanned/OCR text, fit-width and keyboard-visible editing on iPhone Safari. |
| Compress | Public scan, image, vector and form samples. Compare bytes at matched visual quality and check any links and fields. |
| OCR | Real ground-truth scans with columns, receipts, skew and mixed languages. Check word accuracy, reading order and overlay alignment. |
| Fill and Sign | AcroForm and XFA samples. Check visible and stored values, save/reopen behavior, touch targets and progress feedback. |
| Office-to-PDF | Compare the eventual approved Pare WASM candidate using the same source documents and desktop reference renders. |
| Redact | Verify removal from page content and saved document metadata with non-sensitive canaries. Keep this a defensive output check. |
