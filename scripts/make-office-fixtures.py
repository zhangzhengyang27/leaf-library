#!/usr/bin/env python3
"""F-03：生成 Office 预览矩阵夹具（20 个，覆盖 docx/xlsx/pptx/odt/ods/odp/rtf/epub/损坏）。

运行：python scripts/make-office-fixtures.py
产物：e2e/fixtures/office-matrix/（随仓库提交，单文件都很小）
"""
from __future__ import annotations

import os
import struct
import zipfile
from pathlib import Path

from docx import Document
from docx.shared import Pt
from openpyxl import Workbook
from openpyxl.styles import Font
from pptx import Presentation
from pptx.util import Inches, Pt as PptPt

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "e2e" / "fixtures" / "office-matrix"
OUT.mkdir(parents=True, exist_ok=True)


def docx(name: str, title: str, paragraphs: list[str], table: bool = False) -> None:
    doc = Document()
    doc.add_heading(title, level=1)
    for text in paragraphs:
        p = doc.add_paragraph(text)
        p.style.font.size = Pt(11)
    if table:
        t = doc.add_table(rows=3, cols=3)
        for r in range(3):
            for c in range(3):
                t.cell(r, c).text = f"R{r + 1}C{c + 1}"
    doc.save(OUT / name)


def xlsx(name: str, rows: list[list[object]], sheet: str = "Sheet1") -> None:
    wb = Workbook()
    ws = wb.active
    ws.title = sheet
    for row in rows:
        ws.append(row)
    ws["A1"].font = Font(bold=True)
    wb.save(OUT / name)


def pptx(name: str, title: str, bullets: list[str]) -> None:
    prs = Presentation()
    slide = prs.slides.add_slide(prs.slide_layouts[1])
    slide.shapes.title.text = title
    body = slide.placeholders[1].text_frame
    body.text = bullets[0]
    for line in bullets[1:]:
        p = body.add_paragraph()
        p.text = line
        p.font.size = PptPt(20)
    prs.save(OUT / name)


def odf(name: str, kind: str, body: str) -> None:
    """最小 ODF 包：mimetype + content.xml，officeparser 只读正文。"""
    mime = {
        "odt": "application/vnd.oasis.opendocument.text",
        "ods": "application/vnd.oasis.opendocument.spreadsheet",
        "odp": "application/vnd.oasis.opendocument.presentation",
    }[kind]
    content = f"""<?xml version="1.0" encoding="UTF-8"?>
<office:document-content xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0"
 xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0"
 xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0"
 office:version="1.2">
 <office:body><office:{'text' if kind == 'odt' else 'spreadsheet' if kind == 'ods' else 'presentation'}>
  {body}
 </office:{'text' if kind == 'odt' else 'spreadsheet' if kind == 'ods' else 'presentation'}></office:body>
</office:document-content>"""
    with zipfile.ZipFile(OUT / name, "w") as z:
        z.writestr("mimetype", mime, compress_type=zipfile.ZIP_STORED)
        z.writestr("content.xml", content, compress_type=zipfile.ZIP_DEFLATED)
        z.writestr(
            "META-INF/manifest.xml",
            '<?xml version="1.0" encoding="UTF-8"?><manifest:manifest '
            'xmlns:manifest="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0" '
            'manifest:version="1.2"><manifest:file-entry manifest:full-path="/" '
            f'manifest:media-type="{mime}"/></manifest:manifest>',
        )


def main() -> None:
    # 1-5 docx：中文、英文、表格、长文、空正文
    docx("01-中文段落.docx", "设计复盘", ["本次改版聚焦素材检索。", "标签与颜色筛选已合并。"], True)
    docx("02-english.docx", "Weekly Notes", ["Import pipeline is stable.", "Search latency p95 < 300ms."])
    docx("03-table.docx", "报价单", ["以下是本轮交付清单。"], True)
    docx("04-long.docx", "长文", [f"第 {i} 段：这是用于验证分页与滚动的占位文本。" for i in range(1, 80)])
    docx("05-empty.docx", "只有标题", [])

    # 6-10 xlsx：中文、公式、合并、多列、空表
    xlsx("06-库存.xlsx", [["名称", "数量", "单价"], ["螺丝", 120, 0.5], ["垫片", 80, 0.2]])
    xlsx("07-formula.xlsx", [["A", "B", "合计"], [1, 2, "=SUM(A2:B2)"], [3, 4, "=SUM(A3:B3)"]])
    wb = Workbook()
    ws = wb.active
    ws.merge_cells("A1:C1")
    ws["A1"] = "合并标题"
    ws.append(["列一", "列二", "列三"])
    wb.save(OUT / "08-merged.xlsx")
    xlsx("09-wide.xlsx", [["列" + str(i) for i in range(1, 21)], [i for i in range(1, 21)]])
    Workbook().save(OUT / "10-empty.xlsx")

    # 11-15 pptx：封面、多 bullet、中文、单页、空
    pptx("11-deck.pptx", "Leaf 路线图", ["本地优先", "检索与整理", "插件与互操作"])
    pptx("12-many-bullets.pptx", "Many bullets", [f"Point {i}" for i in range(1, 15)])
    pptx("13-中文.pptx", "中文幻灯片", ["素材库", "智能夹", "备份"])
    pptx("14-one.pptx", "One", ["Only one line"])
    Presentation().save(OUT / "15-empty.pptx")

    # 16 rtf
    (OUT / "16-simple.rtf").write_text(
        r"{\rtf1\ansi\deff0 {\fonttbl {\f0 Calibri;}}\f0\fs24 Hello RTF.\par 第二段。}",
        encoding="ascii",
        errors="ignore",
    )

    # 17-19 odt/ods/odp
    odf("17-text.odt", "odt", "<text:h text:outline-level=\"1\">ODT 标题</text:h><text:p>这是 ODT 正文。</text:p>")
    odf(
        "18-sheet.ods",
        "ods",
        "<table:table table:name=\"Sheet1\"><table:table-row><table:table-cell><text:p>名称</text:p></table:table-cell>"
        "<table:table-cell><text:p>数量</text:p></table:table-cell></table:table-row></table:table>",
    )
    odf("19-slides.odp", "odp", "<text:h text:outline-level=\"1\">ODP 封面</text:h><text:p>第一页</text:p>")

    # 20 epub（zip + mimetype + container + xhtml）
    with zipfile.ZipFile(OUT / "20-book.epub", "w") as z:
        z.writestr("mimetype", "application/epub+zip", compress_type=zipfile.ZIP_STORED)
        z.writestr(
            "META-INF/container.xml",
            '<?xml version="1.0"?><container version="1.0" '
            'xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles>'
            '<rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/>'
            "</rootfiles></container>",
        )
        z.writestr(
            "OEBPS/content.opf",
            '<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="2.0" unique-identifier="id">'
            '<metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>样例书</dc:title></metadata>'
            '<manifest><item id="c1" href="c1.xhtml" media-type="application/xhtml+xml"/></manifest>'
            '<spine><itemref idref="c1"/></spine></package>',
        )
        z.writestr(
            "OEBPS/c1.xhtml",
            "<?xml version=\"1.0\"?><html xmlns=\"http://www.w3.org/1999/xhtml\"><body><h1>第一章</h1>"
            "<p>这是 EPUB 正文。</p></body></html>",
        )

    # 21 损坏包：不是 zip，服务必须返回可读错误而不是抛异常
    (OUT / "21-corrupt.docx").write_bytes(b"PK\x03\x04" + struct.pack("<I", 0) * 4 + b"not-a-real-docx")

    print(f"wrote {len(list(OUT.glob('*')))} files to {OUT}")


if __name__ == "__main__":
    main()
