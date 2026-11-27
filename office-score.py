"""Score pinned browser exports against a desktop PDF reference."""
import argparse
from collections import Counter
from hashlib import sha256
from pathlib import Path
import json
import re
import unicodedata

import numpy as np
import pypdfium2 as pdfium
from pypdf import PdfReader


def words(reader):
    text = " ".join(page.extract_text() or "" for page in reader.pages)
    return Counter(re.findall(r"[\w]+(?:[.,][\w]+)*", unicodedata.normalize("NFKC", text).casefold()))


def render_error(original, output):
    reference, export = pdfium.PdfDocument(original), pdfium.PdfDocument(output)
    try:
        results = []
        for index in range(min(len(reference), len(export))):
            arrays = []
            sizes = []
            for doc in (reference, export):
                page = doc[index]
                sizes.append(tuple(round(x,2) for x in page.get_size()))
                bitmap = page.render(scale=1)
                arrays.append(np.array(bitmap.to_pil().convert("RGB"),dtype=np.int16))
                bitmap.close()
                page.close()
            results.append({
                "referencePt": sizes[0], "outputPt": sizes[1],
                "rgbMAE": round(float(np.abs(arrays[1]-arrays[0]).mean()),4)
                if arrays[0].shape == arrays[1].shape else None,
            })
        return results
    finally:
        reference.close()
        export.close()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("run",type=Path)
    parser.add_argument("reference",type=Path)
    args=parser.parse_args()
    pair={}
    for product in ("pare","bento"):
        for row in json.loads((args.run/(product+".json")).read_text()):
            name=row["file"]
            record=pair.setdefault(name,{"file":name,"inputSha256":row["inputSha256"]})
            assert record["inputSha256"]==row["inputSha256"]
            record[product]=row
            if "outputSha256" not in row:
                continue
            ref=args.reference/(Path(name).stem+".pdf")
            pdf=args.run/product/(name+".pdf")
            assert sha256(pdf.read_bytes()).hexdigest()==row["outputSha256"]
            expected,actual=PdfReader(ref),PdfReader(pdf)
            base,seen=words(expected),words(actual)
            record["desktopReferenceSha256"]=sha256(ref.read_bytes()).hexdigest()
            row.update({
                "referencePages":len(expected.pages),
                "missingWords":dict(base-seen),
                "extraWords":dict(seen-base),
                "pagesCompared":render_error(ref,pdf),
            })
    print(json.dumps(list(pair.values()),indent=2,ensure_ascii=False))

if __name__ == "__main__":
    main()
