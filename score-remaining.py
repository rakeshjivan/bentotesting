"""Score selected shared-tool exports independently of both browser engines."""
from collections import Counter
import csv
from decimal import Decimal, InvalidOperation
from hashlib import sha256
from io import BytesIO
import json
from pathlib import Path
import re
import sys
from zipfile import ZipFile
from xml.etree import ElementTree

from PIL import Image
from pypdf import PdfReader
import pypdfium2 as pdfium
import numpy as np

ROOT=Path(__file__).resolve().parent
EXPORTS=ROOT/"local/shared-exports"
FIXTURES=ROOT/"fixtures"
PASSWORD="fixture-pass-2026"


def page_text(pdf):
    return [" ".join((p.extract_text() or "").split()) for p in pdf.pages]


def page_geometry(pdf):
    return [(list(p.mediabox),list(p.cropbox),p.rotation) for p in pdf.pages]


def item_text(parts):
    return Counter(" ".join(parts).split())


def inspect(tool, path):
    if tool in ("PDF to Excel","Extract tables"):
        if tool=="PDF to Excel":
            from openpyxl import load_workbook
            work=load_workbook(path,read_only=True,data_only=True)
            try: rows=[list(row) for sheet in work for row in sheet.values]
            finally: work.close()
        else:
            with path.open(encoding="utf-8-sig",newline="") as stream:
                rows=list(csv.reader(stream))
        def cell(value):
            text="" if value is None else str(value).strip()
            try: return format(Decimal(text).normalize(),"f")
            except InvalidOperation: return text
        expected=[["Item","Units","Total"],["Paper","12","36"],["Ink","4","80"],["Folders","7","21"]]
        return {"checks":{"completeOrderedTable": [[cell(c) for c in r] for r in rows]==expected},"cells":rows}
    original=PdfReader(FIXTURES/"paragraph.pdf")
    before=page_text(original)
    if tool in ("PDF to PNG","PDF to JPG","Extract images"):
        with ZipFile(path) as archive:
            frames=[]
            for entry in archive.namelist():
                if entry.endswith("/"): continue
                with Image.open(BytesIO(archive.read(entry))) as img:
                    img.load()
                    frames.append({"format":img.format,"size":list(img.size)})
        if tool=="Extract images":
            return {"checks":{"embeddedImageFound": any(img["size"]==[90,60] for img in frames)}, "images":frames}
        target="PNG" if tool=="PDF to PNG" else "JPEG"
        return {"checks":{"twoImages":len(frames)==2,"requestedFormat":bool(frames) and all(x["format"]==target for x in frames)}, "images":frames}
    if tool=="Extract pages" and path.read_bytes().startswith(b"PK"):
        with ZipFile(path) as bundle:
            entries=[f for f in bundle.namelist() if f.lower().endswith(".pdf")]
            if len(entries)!=1:
                return {"checks":{"onePDF":False},"entries":entries}
            opened=PdfReader(BytesIO(bundle.read(entries[0])),strict=True)
    else:
        opened=PdfReader(path, strict=True)
    checks={}
    if tool=="Protect":
        checks["encrypted"]=opened.is_encrypted
        if opened.is_encrypted:
            checks["wrongPasswordRejected"]=not bool(opened.decrypt("unrelated-password"))
            checks["fixturePasswordAccepted"]=bool(opened.decrypt(PASSWORD))
        if not checks.get("fixturePasswordAccepted"):
            return {"checks":checks}
    actual=page_text(opened)
    if tool=="Compare PDFs":
        checks["twoPages"]=len(actual)==2
        checks["revisedTextPresent"]="Supplier shall deliver all goods." in " ".join(actual)
        return {"checks":checks,
                "annotationCount":sum(len(p.get("/Annots",[])) for p in opened.pages),
                "searchableWords":sum(len(t.split()) for t in actual)}
    if tool=="Flatten PDF":
        baseline=PdfReader(FIXTURES/"widget-link.pdf")
        checks["fieldRemoved"]=not bool(opened.get_fields())
        checks["noWidgetAnnotations"]=all(
            not hasattr(ref.get_object(),"get") or ref.get_object().get("/Subtype")!="/Widget" for p in opened.pages for ref in p.get("/Annots", []))
        checks["originalFormValueIsPageText"]="Casey Sample" in " ".join(actual)
        checks["geometryMatchesOriginal"]=page_geometry(opened)==page_geometry(baseline)
    if tool=="Unlock":
        checks["unencrypted"]=not opened.is_encrypted
    if tool in ("Repair","Protect","Unlock","Remove metadata","PDF/A"):
        checks["textMatchesOriginal"]=actual==before
        checks["geometryMatchesOriginal"]=page_geometry(opened)==page_geometry(original)
    if tool=="Sanitize PDF":
        checks["textMatchesOriginal"]=actual==before
        checks["geometryMatchesOriginal"]=page_geometry(opened)==page_geometry(original)
        checks["attachmentRemoved"]=not bool(opened.attachments)
        checks["annotationRemoved"]=not any(p.get("/Annots") for p in opened.pages)
        checks["titleRemoved"]=not (opened.metadata or {}).get("/Title")
    if tool=="Remove metadata":
        checks["titleRemoved"]=not (opened.metadata or {}).get("/Title")
        checks["xmpAbsent"]=opened.xmp_metadata is None
    if tool=="Organise pages":
        checks["reversedPageOrder"]=actual==before[::-1]
        checks["pageGeometryRetained"]=page_geometry(opened)==page_geometry(original)[::-1]
    if tool in ("Extract pages","Remove pages"):
        checks["secondPageOnly"]=actual==before[1:]
        checks["pageGeometryRetained"]=page_geometry(opened)==page_geometry(original)[1:]
    if tool=="Booklet":
        checks["twoSheetSides"]=len(actual)==2
        checks["originalWordsRetained"]=item_text(actual)==item_text(before)
    if tool in ("JPG to PDF","Images to PDF"):
        checks["onePage"]=len(opened.pages)==1
        checks["imagePresent"]=any(len(p.images)>0 for p in opened.pages)
    if tool in ("Page numbers","Bates numbering","Watermark"):
        checks["pageCountMatches"]=len(actual)==len(before)
        checks["originalWordsRetained"]=not (item_text(before)-item_text(actual))
        patterns={"Page numbers":r"\b{}\b", "Bates numbering":r"BENCH-0*{}\b", "Watermark":r"BENCH WATERMARK"}
        checks["expectedAddedText"]=all(
            re.search(patterns[tool].format(i), t.replace(before[i-1],""))
            for i,t in enumerate(actual,1)) if len(actual)==len(before) else False
    if tool=="Watermark":
        with pdfium.PdfDocument(FIXTURES/"paragraph.pdf") as a, pdfium.PdfDocument(path) as b:
            changed=[]
            for i in range(min(len(a),len(b))):
                pa,pb=a[i],b[i]
                aa,bb=pa.render(scale=1),pb.render(scale=1)
                x,y=np.array(aa.to_pil().convert("RGB")),np.array(bb.to_pil().convert("RGB"))
                changed.append(int(np.count_nonzero(np.any(x!=y,axis=2))) if x.shape==y.shape else None)
                aa.close();bb.close();pa.close();pb.close()
        return {"checks":checks,"changedRenderedPixels":changed}
    if tool=="PDF/A":
        xmp=opened.xmp_metadata
        metadata=(xmp.stream.get_data().decode('utf-8',errors='replace') if xmp else "")
        claims={}
        if metadata:
            namespace="{http://www.aiim.org/pdfa/ns/id/}"
            for node in ElementTree.fromstring(metadata).iter():
                for key in ("part","conformance"):
                    if node.tag==namespace+key:
                        claims[key]=node.text
                    if namespace+key in node.attrib:
                        claims[key]=node.attrib[namespace+key]
        return {"checks":checks,"pdfaClaim":claims}
    return {"checks":checks}


def score(paths):
    merged={}
    for path in paths:
        report=json.loads(Path(path).read_text())
        for row in report["rows"]:
            tool=row["tool"]
            for product in ("pare","bento"):
                receipt=row[product].get("output")
                if not receipt or not receipt["exported"]:
                    continue
                extension={"PDF to PNG":".zip","PDF to JPG":".zip","PDF to Excel":".xlsx","Extract tables":".csv"}.get(tool,".pdf")
                target=EXPORTS/product/(tool.lower().replace(" ","-")+extension)
                try:
                    assert receipt["sha256"]==sha256(target.read_bytes()).hexdigest(), "Output changed after export"
                    receipt.update(inspect(tool,target))
                except Exception as error:
                    receipt["verificationError"]=str(error)
            inputs=[row[p].get("output",{}).get("inputs") for p in ("pare","bento")]
            if all(inputs):
                assert inputs[0]==inputs[1], f"{tool}: products received different inputs"
            merged[tool]=row
    return list(merged.values())


if __name__=="__main__":
    print(json.dumps(score(sys.argv[1:]),indent=2,ensure_ascii=False))
