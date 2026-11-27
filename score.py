"""Verify exported text, document structure and pixels with independent readers."""
import argparse
import hashlib
import json
from pathlib import Path
import unicodedata

import numpy as np
from pypdf import PdfReader
from pypdf.generic import ContentStream
from pypdf.generic._font import Font
import pypdfium2 as pdfium

REPO = Path(__file__).resolve().parent


def normalize(text):
    return " ".join(unicodedata.normalize("NFC", text).split())


def pdf_structure(reader):
    links = []
    for page in reader.pages:
        page_links = []
        for ref in page.get("/Annots") or []:
            annotation = ref.get_object()
            if annotation.get("/Subtype") != "/Link":
                continue
            if annotation.get("/A"):
                page_links.append(str(annotation["/A"].get("/URI", "")))
            elif annotation.get("/Dest"):
                target = annotation["/Dest"][0]
                page_links.append(next((i + 1 for i, p in enumerate(reader.pages)
                                        if p.indirect_reference == target), None))
        links.append(page_links)
    fields = {name: str(field.get("/V", "")) for name, field in (reader.get_fields() or {}).items()}
    return {
        "pages": len(reader.pages),
        "geometry": [[list(map(float, p.mediabox)), list(map(float, p.cropbox)), p.rotation]
                     for p in reader.pages],
        "links": links, "fields": fields,
    }


def render(doc, index):
    page = doc[index]
    try:
        bitmap = page.render(scale=1, draw_annots=True)
        try:
            return np.array(bitmap.to_pil().convert("RGB"))
        finally:
            bitmap.close()
    finally:
        page.close()


def pixel_metrics(source, saved, mask):
    original, output = pdfium.PdfDocument(source), pdfium.PdfDocument(saved)
    try:
        if len(original) != len(output):
            return None
        metrics = []
        for i in range(len(original)):
            a, b = render(original, i), render(output, i)
            if a.shape != b.shape:
                return None
            delta = np.max(np.abs(a.astype(np.int16) - b.astype(np.int16)), axis=2)
            changed = delta > 16
            in_edit = np.zeros(changed.shape,dtype=bool)
            if i == 0:
                x1,y1,x2,y2=mask
                in_edit[y1:y2,x1:x2]=True
            metrics.append({
                "outsideChangedPixels": int(np.count_nonzero(changed & ~in_edit)),
                "outsidePixels": int(np.count_nonzero(~in_edit)),
                "insideChangedPixels": int(np.count_nonzero(changed & in_edit)),
            })
        return metrics
    finally:
        original.close()
        output.close()


def verify(job, source, target):
    initial, saved = PdfReader(source), PdfReader(target)
    a, b = pdf_structure(initial), pdf_structure(saved)
    page_text = normalize(saved.pages[0].extract_text() or "")
    before, after = normalize(job["before"]), normalize(job["after"])
    expected_order = normalize(initial.pages[0].extract_text() or "").replace(before,after,1)
    expected_links = a["links"]
    if job.get("mail"):
        expected_links[0] = ["mailto:" + job["after"]]
    result = {
        "replacementPresent": after in page_text,
        "oldTextRemoved": page_text.count(before) == (1 if before in after else 0),
        "extractedOrderPreserved": page_text == expected_order,
        "adjacentTextPreserved": normalize(job["keep"]) in page_text,
        "secondPageTextPreserved": len(saved.pages) == len(initial.pages) and all(
            normalize(p.extract_text() or "") == normalize(q.extract_text() or "")
            for p, q in zip(initial.pages[1:],saved.pages[1:])),
        "pageGeometryPreserved": b["geometry"] == a["geometry"],
        "fieldsPreserved": b["fields"] == a["fields"],
        "linksCorrect": b["links"] == expected_links,
        "linksAfter": b["links"],
        "pages": pixel_metrics(source, target, job["mask"]),
        "outputBytes": target.stat().st_size,
        "outputSha256": hashlib.sha256(target.read_bytes()).hexdigest(),
        "firstPageText": page_text,
    }
    if job.get("tagged"):
        result["structureTreeRetained"] = "/StructTreeRoot" in saved.trailer["/Root"]
        content = ContentStream(saved.pages[0]["/Contents"], saved)
        stack = []
        font = None
        fonts = {key: Font.from_font_resource(value.get_object())
                 for key, value in saved.pages[0]["/Resources"]["/Font"].items()}
        fragments = []
        sections = 0
        for operands, operator in content.operations:
            if operator == b"Tf":
                font = fonts[operands[0]]
            elif operator in (b"BMC", b"BDC"):
                props = operands[1] if len(operands) > 1 else None
                current = props.get("/MCID") if hasattr(props, "get") else None
                sections += current == 0
                stack.append(current if current is not None else (stack[-1] if stack else None))
            elif operator == b"EMC" and stack:
                stack.pop()
            elif stack and stack[-1] == 0 and operator in (b"Tj", b"TJ", b"'", b'"'):
                for fragment in operands[0] if operator == b"TJ" else [operands[-1]]:
                    if isinstance(fragment, bytes):
                        if isinstance(font.encoding, str):
                            fragment = fragment.decode(font.encoding, errors="replace")
                        else:
                            fragment = "".join(font.encoding.get(x, chr(x)) for x in fragment)
                    if isinstance(fragment, str):
                        fragments.append("".join(font.character_map.get(c,c) for c in fragment))
        marked_text = normalize("".join(fragments))
        result["textWithinOriginalTagMcid"] = marked_text
        result["replacementHasOriginalTag"] = after in marked_text
        result["originalTagMarkedContentSections"] = sections
    if job.get("image"):
        for key in ("replacementPresent", "oldTextRemoved", "extractedOrderPreserved"):
            result.pop(key)
        document = pdfium.PdfDocument(target)
        try:
            first, second = render(document, 0), render(document, 1)
            green = lambda rgb: int(rgb[1]) > int(rgb[0]) + 50
            red = lambda rgb: int(rgb[0]) > int(rgb[1]) + 50
            result["targetImageReplaced"] = green(first[130, 100])
            result["otherCopyOnSamePagePreserved"] = red(first[130, 365])
            result["otherCopyOnSecondPagePreserved"] = red(second[130, 100])
        finally:
            document.close()
    return result


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("run", type=Path)
    args = parser.parse_args()
    data = json.loads((args.run / "browser.json").read_text())
    jobs = {j["id"]:j for j in json.loads((REPO/"fixtures/cases.json").read_text())}
    for row in data["rows"]:
        if row["status"] != "exported":
            continue
        job = jobs[row["case"]]
        source = REPO/"fixtures"/(job["id"]+".pdf")
        target = args.run/row["viewport"]/row["tool"]/(job["id"]+".pdf")
        try:
            row["saved"] = verify(job,source,target)
        except Exception as error:
            row["verificationError"] = str(error)
    (args.run/"score.json").write_text(json.dumps(data,indent=2,ensure_ascii=False)+"\n")
    for row in data["rows"]:
        saved = row.get("saved",{})
        failures = [k for k,v in saved.items() if v is False]
        outside = [p["outsideChangedPixels"] for p in saved.get("pages") or []]
        print(row["viewport"],row["tool"],row["case"],row["status"],failures,outside)


if __name__ == "__main__":
    main()
