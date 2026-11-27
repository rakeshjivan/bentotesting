# Shared-tool audit · 28 November 2026

Test host is local Chrome 158 with BentoPDF v2.8.12 at `f1d685bcf607c904f0c6fb385e8048974a2bc8b0` and Pare’s pinned public-asset replay at index SHA-256 `83a1448ab26f8aba0dd820ccf9f370083e1bfd08f161544804d7a3d3f7e3fee9`.

## Coverage

[49 candidate shared operations](shared-tools.tsv) were mapped to the two products. All 49 mapped surfaces opened in both at desktop and phone widths. Some functions share a panel, and some mappings still require proving that an equivalent operation can be completed. The route-level outcomes record the controls visible on entry. A route check is separate from an export check. [Desktop](shared-tool-desktop.json) · [Phone](shared-tool-phone.json)

[New output checks](shared-output-checks.json) exercise Compress, Merge and Rotate on byte-identical inputs. [Edit PDF](edit-pdf-scorecard.json) has its separate 10-case desktop corpus and two phone-width cases. The earlier 26 November run adds narrower evidence for Word-to-PDF, OCR, PDF-to-Word and split. Saved-output comparisons for the other mapped tools remain open. No result from this run establishes Safari or real iPhone behavior.

## Findings and decisions

| Priority | Evidence | Pare work |
| --- | --- | --- |
| Word to PDF | Earlier 20-document check matched reference pagination on 15/20 for Pare’s shipping exporter and 20/20 for Bento. Pare’s LibreOffice WASM evidence build also matched 20/20. | Finish fidelity and build gates for the Pare candidate. |
| Edit PDF on phone | Earlier edit comparison showed no first-page preview before scrolling in Pare at 390 × 844 and the full first page in Bento. | Put the document first after opening. Keep Edit, Undo and Download close to it. |
| Edit PDF structure | Earlier edit comparison preserved original extraction order on 0/9 Pare and 2/9 Bento text cases. Pare’s edited phrase left the original marked-content association in the tagged test. | Preserve supported in-place stream and tag locations. Check exported tagged files independently. |
| Compress | On one 2,117,790-byte illustration, Pare exported 362,085 B with RGB mean absolute error 2.3881 at 72 dpi. Bento exported 198,132 B at 4.2118. Both kept the checked text, page geometry, rotation and annotation count. | Keep the quality-first preset. Compare bytes at matched quality on representative imagery, scans, and vector pages. Prioritize explaining large PDFs before changing presets. |
| Merge and Rotate | Rotate passed text sequence, page boxes, rotation and annotation-count checks in both. Pare merged the three pages in order; Bento did not provide a download under this run’s local, cross-origin-blocked configuration. | No Pare regression from these cases. Keep Merge queued for a second Bento configuration before generalizing. |

The [prototype report](size-diagnostic-demo.html) finds a 650 MB video stream in a synthetic 750 MB two-page PDF, a separate 97 MB image, a shared 1 MB resource, and a document-level 2 MB attachment. It read roughly 72 KB through the parser interface for that test, without decoding the large payloads. The test PDF uses sparse dummy payloads to exercise attribution and does not contain playable video. This is a local Python prototype, and the HTML is its read-only report. Pare product integration and a real PowerPoint-produced multimedia PDF remain to be tested.

### Run or extend

Use the [initial setup](README.md) for dependencies, the Pare snapshot and the Bento dev server. From this repo after generating the fixtures:

```sh
export PARE_SNAPSHOT=/path/to/public-replay
export BENTO_REVISION=f1d685bcf607c904f0c6fb385e8048974a2bc8b0
node tool-smoke.cjs
BENCH_VIEWPORT=phone SMOKE_RESULTS=local/shared-tool-phone.json node tool-smoke.cjs
SMOKE_RESULTS=local/shared-output-run.json node tool-smoke.cjs --outputs
python score-shared.py local/shared-output-run.json
python test-size.py local/size-demo.html
python pdf-size.py /path/to/input.pdf --html local/size-report.html
```

For Compress, supply `COMPRESS_FIXTURE` and the scorer's `--compress-fixture` with the same file for a representative illustrated sample. The default generated image fixture checks execution only. Record Pare and Bento revisions, input hashes, browser, and independent output assertions on each additional case. The report ranks exclusive stored stream bytes. Shared objects are counted once globally. Unattributed data may include file structure, unreachable objects, or previous revisions. Encrypted, damaged and unusually complex PDFs may need a compatible parser or an unlocked copy. No compression defaults changed and no product release was deployed.
