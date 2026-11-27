# Shared-tool saved outputs · Office first · 28 November 2026

Browser exports used identical POI test inputs, checked by SHA-256. Pare used the pinned local replay index (SHA-256 `83a1448ab26f8aba0dd820ccf9f370083e1bfd08f161544804d7a3d3f7e3fee9`). Bento used [v2.8.12](https://github.com/alam00000/bentopdf/tree/f1d685bcf607c904f0c6fb385e8048974a2bc8b0). Desktop LibreOffice 26.8.3 provided reference files. Browser was local Chrome with external requests blocked. All four source files exported in both products, with matching page counts.

| Input | Evidence | Pare work |
| --- | --- | --- |
| SimpleNormal.xlsx | Pare kept the A4 dimensions and rendered close to desktop. Bento output US Letter. One extracted numeric token differed in each exporter, in opposite directions. | Keep the A4 control when changing paper selection. |
| simple-monthly-budget.xlsx | Bento matched the Letter landscape dimensions and the full extracted word multiset. Pare output A4 landscape, changed the chart palette, and had 47 missing extracted tokens. The render still shows the chart and some values. Missing extracted tokens are not a count of missing visible values. | Honor workbook paper size and chart theme. Retain searchable chart labels and number formatting. Include this workbook in the WASM route gate. |
| sample.pptx | Both kept slide size. Bento's 72 dpi RGB mean absolute error was 0.0386 and 0.0122 versus Pare's 5.0423 and 3.8007. Pare extracted two words as one. | Preserve slide text geometry and extraction boundaries. Use the matched reference when assessing the WASM route. |
| table-with-theme.pptx | Both retained all normalized words and one slide. A 0.01 pt width delta produced different bitmap widths for Pare under this renderer. | Check slide-size rounding. Keep this score blank until the raster dimensions are comparable. |

[Machine-readable results](office-saved-output-audit.json) · [Saved-page renders](office-saved-output-comparison.png) · [Other saved-output receipts](office-audit-extra-outputs.json)

Basic PNG-to-PDF, Unicode metadata editing, and two-up imposition passed on both. On the sparse-text blank-page control, Pare preserved the marked page. Bento’s default detection and selection produced a blank A4 PDF, dropping the content. This is one default-settings result and does not establish behavior after manually adjusting detection or selection. The broader Images-to-PDF row remains inconclusive. Pare downloaded successfully and Bento produced no download in this isolated run. The 49-operation route audit remains separate from saved-output coverage. No paper-size, chart, or slide changes have been deployed.

To reproduce, run Bento on loopback as in README, then use `office-output.cjs` with the four public POI test files and `office-score.py` with the desktop reference directory. The receipt stores input and output hashes. Score the saved files independently before marking a case as passed.
