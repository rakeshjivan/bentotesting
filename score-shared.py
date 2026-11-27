"""Independently check basic merge, rotation and compression exports."""
import argparse
import hashlib
import json
from pathlib import Path

import numpy as np
import pypdfium2 as pdfium
from pypdf import PdfReader

REPO = Path(__file__).resolve().parent


def pdf_signature(files):
    pages = [page for file in files for page in PdfReader(file).pages]
    return {
        "text": [" ".join((p.extract_text() or "").split()) for p in pages],
        "boxes": [list(map(float,p.mediabox)) for p in pages],
        "rotation": [p.rotation for p in pages],
        "annotations": [len(p.get("/Annots") or []) for p in pages],
    }


def raster_error(a, b):
    src, dst = pdfium.PdfDocument(a), pdfium.PdfDocument(b)
    try:
        if len(src) != len(dst):
            return None
        errors = []
        for index in range(len(src)):
            arrays = []
            for doc in (src,dst):
                page = doc[index]
                bitmap = page.render(scale=1,draw_annots=True)
                arrays.append(np.asarray(bitmap.to_pil().convert("RGB"), dtype=np.int16))
                bitmap.close()
                page.close()
            if arrays[0].shape != arrays[1].shape:
                return None
            errors.append(round(float(np.abs(arrays[0]-arrays[1]).mean()),4))
        return errors
    finally:
        src.close()
        dst.close()


def score(receipt, exports, compress):
    fixtures = REPO / "fixtures"
    inputs = {
        "Merge PDFs": [fixtures/"paragraph.pdf", fixtures/"numeric-table.pdf"],
        "Rotate pages": [fixtures/"paragraph.pdf"],
        "Compress": [compress],
    }
    for row in receipt["rows"]:
        tool = row["tool"]
        files = inputs[tool]
        expected = pdf_signature(files)
        if tool == "Rotate pages":
            expected["rotation"] = [(x+90)%360 for x in expected["rotation"]]
        for product in ("pare", "bento"):
            result = row[product].get("output")
            if not result or not result["exported"]:
                continue
            assert result["inputs"] == [hashlib.sha256(f.read_bytes()).hexdigest() for f in files]
            actual_path = exports/product/(tool.lower().replace(" ","-")+".pdf")
            assert result["sha256"] == hashlib.sha256(actual_path.read_bytes()).hexdigest()
            actual = pdf_signature([actual_path])
            result["checks"] = {key:expected[key] == actual[key] for key in expected}
            if tool == "Compress":
                result["rgbMeanAbsoluteErrorAt72dpi"] = raster_error(files[0], actual_path)
                result["inputBytes"] = files[0].stat().st_size
    return receipt


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("receipt",type=Path)
    parser.add_argument("--exports",type=Path,default=Path("local/shared-exports"))
    parser.add_argument("--compress-fixture",type=Path,default=REPO/"fixtures/shared-image.pdf")
    args = parser.parse_args()
    print(json.dumps(score(json.loads(args.receipt.read_text()),args.exports,args.compress_fixture),indent=2))
