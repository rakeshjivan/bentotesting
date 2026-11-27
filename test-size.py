"""Generate sparse structural controls; none contains playable media."""
import importlib.util
import json
import sys
from pathlib import Path
from tempfile import TemporaryDirectory

spec = importlib.util.spec_from_file_location("size", Path(__file__).with_name("pdf-size.py"))
size = importlib.util.module_from_spec(spec)
spec.loader.exec_module(size)


def synthetic(path):
    entries = {}
    with path.open("wb") as out:
        out.write(b"%PDF-1.7\n")
        def put(number, value, payload=0):
            entries[number] = out.tell()
            out.write(f"{number} 0 obj\n".encode() + value)
            if payload:
                out.write(b"\nstream\n")
                out.seek(payload, 1)
                out.write(b"\nendstream")
            out.write(b"\nendobj\n")
        put(1, b"<< /Type /Catalog /Pages 2 0 R /AF [12 0 R] >>")
        put(2, b"<< /Type /Pages /Count 2 /Kids [3 0 R 4 0 R] >>")
        put(3, b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Annots [5 0 R] /Resources 10 0 R >>")
        put(4, b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /XObject << /Shared 9 0 R /Photo 11 0 R >> >> >>")
        put(5, b"<< /Type /Annot /Subtype /RichMedia /Rect [0 0 100 100] /RichMediaContent << /Assets << /Names [(video.mp4) 6 0 R] >> >> >>")
        put(6, b"<< /Type /Filespec /F (video.mp4) /EF << /F 7 0 R >> >>")
        put(7, b"<< /Type /EmbeddedFile /Subtype /video#2Fmp4 /Length 8 0 R >>", 650_000_000)
        put(8, b"650000000")
        put(9, b"<< /Type /XObject /Subtype /Image /Width 1 /Height 1 /Length 1000000 >>", 1_000_000)
        put(10, b"<< /XObject << /Shared 9 0 R >> >>")
        put(11, b"<< /Type /XObject /Subtype /Image /Width 6100 /Height 5300 /Length 97000000 >>", 97_000_000)
        put(12, b"<< /Type /Filespec /F (notes.txt) /EF << /F 13 0 R >> >>")
        put(13, b"<< /Type /EmbeddedFile /Subtype /text#2Fplain /Length 2000000 >>", 2_000_000)
        xref = out.tell()
        out.write(b"xref\n0 14\n0000000000 65535 f \n")
        for n in range(1,14):
            out.write(f"{entries[n]:010d} 00000 n \n".encode())
        out.write(f"trailer\n<< /Size 14 /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF\n".encode())


with TemporaryDirectory() as tmp:
    pdf = Path(tmp) / "structural-control.pdf"
    synthetic(pdf)
    result = size.inspect(pdf)
    assert result["fileBytes"] > 750_000_000
    assert result["pages"][0]["exclusiveByType"] == {"video": 650_000_000}
    assert result["pages"][0]["oversized"] and result["pages"][0]["mediaDetected"]
    assert result["pages"][1]["exclusiveByType"] == {"image": 97_000_000}
    assert result["sharedStreamBytes"] == 1_000_000
    assert result["documentStreamBytes"] == 2_000_000
    assert result["bytesRead"] < 100_000, result["bytesRead"]
    if len(sys.argv) > 1:
        Path(sys.argv[1]).write_text(size.html_report(result), encoding="utf-8")
    print(json.dumps(result, indent=2))
