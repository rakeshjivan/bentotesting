# Shared saved-output checks · round two

Inputs are synthetic controls handled on loopback only. Both routes were given the same byte-identical file for each comparison. The scorecard records browser-download hashes and independent parser checks. Pare is pinned to public-replay index SHA-256 `83a1448ab26f8aba0dd820ccf9f370083e1bfd08f161544804d7a3d3f7e3fee9`. BentoPDF is v2.8.12 at `f1d685bcf607c904f0c6fb385e8048974a2bc8b0`. Chrome 158, network-isolated local builds.

## Coverage

21 of 34 operations have paired, independently checked exports. 1 were attempted with one or both exports blocked, and 12 were not run in this batch. The coverage TSV names each item. Paired output does not imply every assertion passed.

## Improvements

- PDF-to-JPG is the concrete new Pare gap. Pare's Optimised export selected PNG for both pages of the text fixture. Bento's explicit JPG route produced JPEG for both. Add an explicit JPEG-only choice in Pare; keep Optimised and PNG separately. Verify downloaded file signatures, suffixes, page count and requested DPI for text and image-heavy inputs.
- Pare and Bento reordered, extracted and removed the expected pages in the tested two-page control and retained their geometry. The booklet check confirmed two sheet sides and retained words in both; physical duplex order needs a larger labelled control.
- Both passed basic page numbering, Bates numbering, PNG export, metadata removal, password protection, flattening and document sanitization. Pare and Bento rendered a watermark on both pages; Pare's wording remained searchable in this fixture. Metadata removal was tested on Info title; the source had no XMP packet, so XMP removal remains open.
- With Bento’s pinned PyMuPDF and Ghostscript served on loopback, both products passed basic JPG-to-PDF, generic Images-to-PDF, embedded-image extraction, and the four-row table fixture in XLSX and CSV. The PDF/A exports both retained text and geometry and declared PDF/A-2b. No independent conformance validation was run.
- In the revised-document Compare PDF export, both retained text. Pare wrote a PDF annotation for the change; Bento’s right-side export had no standard annotation. The test only exercised that export mode.
- Where a browser did not download a file, retain the case as inconclusive. The scorecard preserves the final observable result per workflow. Earlier CDN errors were retested after mirroring the pinned dependency assets.

## Reproduce

Use the normal local Pare and Bento test setup. Generate the standard fixtures, then run `python round-two-fixtures.py` with Pillow, reportlab, pypdf and cryptography installed. Encrypted fixtures are generated with fresh randomness. Set `OUTPUT_TOOL` to a pipe-separated list of operation names from `shared-tools.tsv`, set a fresh `SMOKE_RESULTS` path, and run `node tool-smoke.cjs --outputs`. Run `python score-remaining.py <receipt.json> [additional-receipts...]` to score; add NumPy, pypdfium2 and openpyxl for rendering and spreadsheet checks. Core source and customer files stay outside this public repository.

For engine-dependent Bento comparisons, the local audit served the vendor-pinned packages under `public/audit-engine/` and set `BENTO_AUDIT_LOCAL_ENGINES=1`. It used PyMuPDF wasm 0.11.16 (archive SHA-256 `cd093f8824761031cae51a5f4f7b47e34030e7a000e09030b7871a11a52e73a0`), Ghostscript wasm 0.1.1 (archive SHA-256 `b6f60fa98798d422f9eee421134c158bb8840fb705b6f3e1a29bf1f9dcd983f3`), and Bento’s public CoherentPDF asset where applicable. Engine packages are outside this repo and their own licenses apply.

[Scorecard](shared-output-round-two.json) · [Status of all 34 operations](round-two-coverage.tsv)
