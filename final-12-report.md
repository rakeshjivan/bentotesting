# ParePDF and BentoPDF · Final 12 checks

28 November 2026 · Local Chrome · Synthetic inputs only. The receipts record the SHA-256 of each shared input and the exact builds. Both products received identical bytes whenever an equivalent input was supported.

Five checks produced paired PDFs that independently reopened. Signature validation and metadata viewing produced comparable reports. Five other checks produced partial or non-equivalent evidence.

| Check | Result | Follow-up for Pare |
|---|---|---|
| Redact PDF | Both removed the test string from extracted page text, the Info metadata and raw bytes. Both retained the control line. Pare used search redaction. Bento's marked text selection was injected in the local test harness and the normal download and apply flow was used. | Keep the fixture. Expand to copies in XMP, outlines and attachments before claiming broad sanitization. |
| Validate signature | Both detected a one-byte change in signed content and disclosed that the intact file's self-signed identity was unverified. OpenSSL independently accepted the intact signature and rejected the changed copy. Bento exposed coverage, issuer, certificate dates and algorithms. | Show document integrity, signer trust and revision coverage separately. Put issuer, validity and digest behind a details disclosure. |
| Digital signature | Both signed the same PDF with the same synthetic identity. OpenSSL verified both CMS signatures and the byte ranges reached EOF. Both retained searchable source text. | Keep both artifact checks in regression coverage. Trusted-chain, timestamp and incremental-update behavior were outside this fixture. |
| Annotate PDF | Both saved a real Ink annotation and retained source text. Pare used a pointer stroke and Bento used the editor annotation API with equivalent geometry. | Add a UI-driven Bento replay for placement and compare appearance independently. |
| Make fillable | Both saved an AcroForm text field named `QAField` and kept the source text. | Add fill/save/reopen and multi-widget cases before claiming broader parity. |
| Crop PDF | Both retained the original media box and text. The four crop edges agreed within 0.054 pt on the 10 mm case. | No output change indicated by this case. |
| View metadata | Both displayed the same synthetic title. Bento additionally exposed PDF version, dates and document flags and copied a structured JSON report. Pare's checked surface displayed page count, creator and producer. | Add a collapsible technical details panel and a copyable report. |
| PDF to SVG | Bento exported a 500 × 600 SVG with glyph outlines and no live SVG text. The mapped Pare route accepts raster images for tracing. | Add a true PDF-page SVG export if users need it. Document how text and fonts are handled. |
| Stamp | Pare saved an image overlay, which reopened with an embedded image and preserved text. Bento's Stamp Editor opened but yielded no comparable stamped output in this run. | Compare preset and custom stamp placement, viewport controls and print behavior when both exports are available. |
| Handwritten signature | Pare exported a typed signature with no signature widget. Bento's typed-signature dialog opened but the harness did not complete the Add action. | Recheck appearance placement with working pointer-driven authoring in both. |
| View PDF | Bento's viewer exported a PDF retaining the source text and page box. Pare's local reader search probe remained incomplete. | Re-run page visibility, search, keyboard and zoom in a browser with working preview rendering. |
| Workflow presets | Pare showed a preset list with Use and Copy controls. Bento showed a node builder with save/load/export and a broader visible operation palette. The run did not execute a common pipeline. | Compare an agreed two-step workflow end to end before drawing output or UX conclusions. |

No product, staging, production or compression settings were changed. This fixture-based comparison did not test every input class.

[BentoPDF pinned source](https://github.com/alam00000/bentopdf/tree/f1d685bcf607c904f0c6fb385e8048974a2bc8b0) · [Machine-readable evidence](final-12-evidence.json)
