"""Generate non-sensitive inputs for the second shared-output audit."""
from pathlib import Path
import re

from PIL import Image
from reportlab.pdfgen import canvas
from pypdf import PdfReader, PdfWriter
from pypdf.annotations import Text


def main():
    fixtures=Path(__file__).resolve().parent/"fixtures"
    source=fixtures/"paragraph.pdf"
    with Image.open(fixtures/"original.png") as image:
        image.convert("RGB").save(fixtures/"original.jpg",quality=94)
    writer=PdfWriter(clone_from=PdfReader(source))
    writer.encrypt("fixture-pass-2026",algorithm="AES-256")
    with (fixtures/"protected-control.pdf").open("wb") as stream:
        writer.write(stream)
    scrub=PdfWriter(clone_from=PdfReader(source))
    scrub.add_attachment("synthetic-note.txt",b"Synthetic non-sensitive attachment")
    scrub.add_annotation(0,Text(rect=(42,42,68,68),text="Synthetic review comment"))
    with (fixtures/"sanitize-control.pdf").open("wb") as stream:
        scrub.write(stream)
    revision=canvas.Canvas(str(fixtures/"comparison-revised.pdf"),pagesize=(560,660),invariant=1)
    revision.setFont("Helvetica",15)
    revision.drawString(42,530,"Supplier shall deliver all goods.")
    revision.drawString(42,418,"Payment terms remain unchanged.")
    revision.showPage()
    revision.setFont("Helvetica",15)
    revision.drawString(40,500,"Page two is unchanged.")
    revision.showPage()
    revision.save()
    table=canvas.Canvas(str(fixtures/"ruled-table.pdf"),pagesize=(420,500),invariant=1)
    for y in range(270,391,30):
        table.line(44,y,376,y)
    for x in (44,170,260,376):
        table.line(x,270,x,390)
    for i,row in enumerate((("Item","Units","Total"),("Paper","12","36.00"),("Ink","4","80.00"),("Folders","7","21.00"))):
        for x,value in zip((54,180,270),row):
            table.drawString(x,371-i*30,value)
    table.showPage()
    table.save()
    original=source.read_bytes()
    damaged=re.sub(rb"(startxref\s*)\d+(\s*%%EOF)",rb"\g<1>0000000001\2",original)
    if damaged==original:
        raise ValueError("The synthetic paragraph PDF has no startxref to alter")
    (fixtures/"repair-control.pdf").write_bytes(damaged)


if __name__=="__main__":
    main()
