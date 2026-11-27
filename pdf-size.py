"""Read-only PDF size attribution prototype. Uses a seekable local file."""
import argparse
from collections import defaultdict
from io import BytesIO
import json
from html import escape
from pathlib import Path
import os
import re

from pypdf import PdfReader
from pypdf.generic import ArrayObject, DictionaryObject, IndirectObject, read_object

HEADER_LIMIT = 128 * 1024
READ_LIMIT = 16 * 1024 * 1024
STREAM = re.compile(rb">>[ \t\r\n]*stream(?:\r\n|\n|\r)")
SKIP = {"/Parent", "/P", "/Pg", "/Dest", "/AA", "/StructParent", "/StructParents"}
MEDIA = {"/RichMedia", "/Movie", "/Sound", "/Rendition", "/MediaClip"}


class BoundedFile:
    def __init__(self, stream):
        self.stream = stream
        self.bytes_read = 0

    def read(self, count=-1):
        if not 0 <= count <= READ_LIMIT:
            raise ValueError("PDF metadata exceeds the prototype read limit")
        data = self.stream.read(count)
        self.bytes_read += len(data)
        return data

    def readline(self, count=HEADER_LIMIT):
        data = self.stream.readline(min(count, HEADER_LIMIT) if count >= 0 else HEADER_LIMIT)
        self.bytes_read += len(data)
        return data

    def __getattr__(self, name):
        return getattr(self.stream, name)


def id_of(ref):
    return ref.generation, ref.idnum


class Attribution:
    def __init__(self, stream, file_size):
        self.reader = PdfReader(stream, strict=True)
        self.stream = stream
        self.file_size = file_size
        self.cache = {}
        self.streams = {}
        if self.reader.is_encrypted:
            raise ValueError("Unlock the PDF before inspecting its size")

    def resolve(self, ref):
        key = id_of(ref)
        if key in self.cache:
            return self.cache[key]
        offset = self.reader.xref.get(ref.generation, {}).get(ref.idnum)
        if offset is not None:
            self.stream.seek(offset)
            prefix = self.stream.read(min(4096, self.file_size - offset))
            header = re.match(rb"\s*(\d+)\s+(\d+)\s+obj\s*<<", prefix)
            if header and tuple(map(int, header.group(1, 2))) == (ref.idnum, ref.generation):
                start = header.end() - 2
                if b"endobj" not in prefix and not STREAM.search(prefix):
                    self.stream.seek(offset)
                    prefix = self.stream.read(min(HEADER_LIMIT, self.file_size - offset))
                for marker in STREAM.finditer(prefix, start):
                    chunk = BytesIO(prefix[start:marker.start()+2])
                    try:
                        obj = read_object(chunk, self.reader)
                    except Exception:
                        continue
                    if not isinstance(obj, DictionaryObject) or chunk.tell() != len(chunk.getvalue()):
                        continue
                    value = obj.get("/Length")
                    if isinstance(value, IndirectObject):
                        prior = self.stream.tell()
                        value = value.get_object()
                        self.stream.seek(prior)
                    payload = offset + marker.end()
                    if not isinstance(value, int) or not 0 <= value <= self.file_size - payload:
                        raise ValueError(f"Invalid stream length in object {ref.idnum}")
                    self.stream.seek(payload + value)
                    if not re.match(rb"[\r\n]*endstream\b", self.stream.read(20)):
                        raise ValueError(f"Unverified stream boundary in object {ref.idnum}")
                    category = self.category(obj)
                    self.streams[key] = (value, category)
                    self.cache[key] = obj
                    return obj
        self.cache[key] = ref.get_object()
        return self.cache[key]

    @staticmethod
    def category(obj):
        if obj.get("/Subtype") == "/Image":
            return "image"
        subtype = str(obj.get("/Subtype", "")).replace("#2F", "/").lower()
        if subtype.startswith("/video/"):
            return "video"
        if subtype.startswith("/audio/"):
            return "audio"
        if obj.get("/Type") == "/EmbeddedFile":
            return "attachment"
        return "other stream"

    def walk(self, roots):
        pending = list(roots)
        seen = set()
        found = defaultdict(set)
        while pending:
            value, media = pending.pop()
            if len(seen) > 200_000:
                raise ValueError("PDF references exceed the prototype analysis limit")
            if isinstance(value, IndirectObject):
                key = id_of(value)
                if (key, media) in seen:
                    continue
                seen.add((key, media))
                value = self.resolve(value)
                if key in self.streams:
                    found[key].add(media)
            if isinstance(value, DictionaryObject):
                if value.get("/Type") in ("/Page", "/Pages", "/Catalog"):
                    continue
                media = media or any(value.get(k) in MEDIA for k in ("/Type", "/Subtype", "/S")
                                     if isinstance(value.get(k), str))
                pending.extend((item, media) for key, item in value.items() if key not in SKIP)
            elif isinstance(value, ArrayObject):
                pending.extend((item, media) for item in value)
        return found

    def report(self):
        owners = defaultdict(set)
        media_objects = set()
        media_pages = set()
        all_pages = list(self.reader.pages)
        for number, page in enumerate(all_pages, 1):
            roots = [(page.get(name), False) for name in
                     ("/Contents", "/Resources", "/Annots", "/Thumb", "/AF")]
            for key, contexts in self.walk(roots).items():
                owners[key].add(number)
                if True in contexts:
                    media_objects.add(key)
        root = self.reader.trailer["/Root"]
        document = self.walk([(root.get("/Names"), False), (root.get("/AF"), False)])
        pages = [dict(page=n, exclusiveBytes=0, sharedBytesReferenced=0, exclusiveByType={})
                 for n in range(1, len(all_pages)+1)]
        shared_bytes = document_bytes = 0
        for key, (size, kind) in self.streams.items():
            if key in media_objects and kind in ("attachment", "other stream"):
                kind = "embedded media (format unknown)"
            attached = key in document
            page_numbers = owners[key]
            if kind in ("video", "audio", "embedded media (format unknown)"):
                media_pages.update(page_numbers)
            if attached and not page_numbers:
                document_bytes += size
            elif len(page_numbers) > 1 or (attached and page_numbers):
                shared_bytes += size
                for number in page_numbers:
                    pages[number-1]["sharedBytesReferenced"] += size
            elif page_numbers:
                row = pages[next(iter(page_numbers))-1]
                row["exclusiveBytes"] += size
                types = row["exclusiveByType"]
                types[kind] = types.get(kind, 0) + size
        for row in pages:
            size = row["exclusiveBytes"]
            row["oversized"] = size >= 10_000_000 and (size >= self.file_size * 0.25 or size >= 100_000_000)
            row["mediaDetected"] = row["page"] in media_pages
        remaining = self.file_size - shared_bytes - document_bytes - sum(p["exclusiveBytes"] for p in pages)
        if remaining < 0:
            raise ValueError("Overlapping or inconsistent PDF stream accounting")
        return dict(fileBytes=self.file_size, sharedStreamBytes=shared_bytes, documentStreamBytes=document_bytes,
                    overheadOrUnattributedBytes=remaining,
                    pages=sorted(pages, key=lambda p: (-p["exclusiveBytes"], p["page"])),
                    bytesRead=self.stream.bytes_read)


def inspect(path):
    with open(path, "rb") as handle:
        return Attribution(BoundedFile(handle), os.fstat(handle.fileno()).st_size).report()


def html_report(report):
    def mb(n):
        return f"{n / 1_000_000:,.1f} MB" if n >= 100_000 else f"{n / 1_000:,.1f} kB"

    total = report["fileBytes"]
    rows = []
    for row in report["pages"]:
        exclusive = row["exclusiveBytes"]
        types = ", ".join(f"{escape(k)} {mb(v)}" for k, v in
                          sorted(row["exclusiveByType"].items(), key=lambda item: -item[1]))
        detail = " · ".join(x for x in ("Oversized page" if row["oversized"] else "",
                                      "Embedded media detected" if row["mediaDetected"] else "", types) if x)
        rows.append(f'<tr><th scope="row">Page {row["page"]}</th><td>{mb(exclusive)} '
                    f'({exclusive / total:.1%})</td><td>{mb(row["sharedBytesReferenced"])}</td>'
                    f'<td>{detail or "None flagged"}</td></tr>')
    top = report["pages"][0] if report["pages"] else None
    summary = ""
    if top and top["oversized"]:
        summary = (f'<aside><strong>Page {top["page"]} accounts for '
                   f'{mb(top["exclusiveBytes"])} of this {mb(total)} PDF.</strong>')
        if top["mediaDetected"]:
            summary += (' Embedded media was detected. If the source is a PowerPoint deck, '
                        'compress the video in the deck and export again. If playback is unnecessary, '
                        'replace the video with a still image before exporting.')
        summary += '</aside>'
    return f"""<!doctype html>
<html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>PDF size diagnostic</title>
<style>
body{{font:16px/1.55 system-ui,sans-serif;color:#192339;background:#f5f6fa;margin:0}}
main{{max-width:65rem;margin:auto;padding:clamp(1rem,4vw,3rem)}}
h1{{font-size:clamp(1.8rem,4vw,2.7rem);margin-bottom:.3em}}
aside{{background:#f0e7fc;border:1px solid #b9a1d7;padding:1rem;border-radius:.6rem}}
div{{overflow:auto;margin-block:1.5rem;background:white;border:1px solid #d7d9e3;border-radius:.6rem}}
table{{border-collapse:collapse;width:100%;min-width:34rem}}
th,td{{text-align:left;padding:.75rem;border-bottom:1px solid #e2e4ec}}
thead{{background:#eef0f6}}
</style><main>
<h1>What’s taking up space in this PDF?</h1>
<p><strong>{mb(total)}</strong> total across {len(rows)} pages. The PDF was inspected read-only.</p>
{summary}
<div role="region" aria-label="Size by page" tabindex="0"><table>
<thead><tr><th>Page</th><th>Exclusive stream data</th><th>Shared data referenced</th><th>Findings</th></tr></thead>
<tbody>{''.join(rows)}</tbody></table></div>
<p>Shared stream data counted once <strong>{mb(report["sharedStreamBytes"])}</strong>.
Document-level stream data <strong>{mb(report["documentStreamBytes"])}</strong>.
Structure or unattributed data <strong>{mb(report["overheadOrUnattributedBytes"])}</strong>.</p>
<p>Sizes describe stored bytes and are estimates of contribution, not predicted export savings.
Media detection uses PDF structure and declared content types. This report does not play embedded media.</p>
</main></html>"""


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("pdf")
    parser.add_argument("--html", type=Path, help="Save a standalone report")
    args = parser.parse_args()
    result = inspect(args.pdf)
    if args.html:
        args.html.write_text(html_report(result), encoding="utf-8")
    else:
        print(json.dumps(result, indent=2))
