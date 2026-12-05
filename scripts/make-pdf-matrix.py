"""
F-10 · 20 个 PDF 边界样本生成器（一次性；产物进 e2e/fixtures/pdf-matrix/）

依赖：pip install reportlab pypdf
运行：python scripts/make-pdf-matrix.py
"""
from pathlib import Path

from pypdf import PdfReader, PdfWriter
from reportlab.lib.pagesizes import A4, landscape
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.cidfonts import UnicodeCIDFont
from reportlab.pdfgen import canvas

OUT = Path(__file__).resolve().parent.parent / "e2e" / "fixtures" / "pdf-matrix"
OUT.mkdir(parents=True, exist_ok=True)
pdfmetrics.registerFont(UnicodeCIDFont("STSong-Light"))


def make(name: str, pages: int = 1, size=A4, draw=None) -> Path:
    path = OUT / name
    c = canvas.Canvas(str(path), pagesize=size, pageCompression=1)
    for page in range(pages):
        if draw:
            draw(c, page, size)
        else:
            c.setFont("Helvetica", 18)
            c.drawString(72, size[1] - 96, f"{name} page {page + 1}")
            c.setFont("Helvetica", 11)
            c.drawString(72, size[1] - 124, "Leaf PDF matrix fixture")
        c.showPage()
    c.save()
    return path


def basic(c, page, size):
    c.setFont("Helvetica", 24)
    c.drawString(72, size[1] - 100, "Hello PDF")
    c.setFont("Helvetica", 12)
    c.drawString(72, size[1] - 130, "One page, selectable text.")


def cjk(c, page, size):
    c.setFont("STSong-Light", 24)
    c.drawString(72, size[1] - 100, "中文 PDF 预览测试")
    c.setFont("STSong-Light", 12)
    c.drawString(72, size[1] - 130, "这是用于 CJK 字体与文本层的样本。")


def vector(c, page, size):
    c.setStrokeColorRGB(0.1, 0.4, 0.8)
    c.setLineWidth(3)
    for i in range(12):
        c.line(72, 100 + i * 24, size[0] - 72, 100 + i * 24)
    c.circle(size[0] / 2, size[1] / 2, 90, stroke=1, fill=0)


def rotated(c, page, size):
    c.saveState()
    c.translate(size[0] / 2, size[1] / 2)
    c.rotate(30)
    c.setFont("Helvetica", 28)
    c.drawCentredString(0, 0, "Rotated text")
    c.restoreState()


def mixed(c, page, size):
    if page % 2 == 0:
        c.setPageSize(landscape(A4))
        w, h = landscape(A4)
    else:
        w, h = size
    c.setFont("Helvetica", 16)
    c.drawString(48, h - 72, f"Mixed size page {page + 1}: {int(w)}x{int(h)}")


def bookmarks(c, page, size):
    c.setFont("Helvetica", 18)
    c.drawString(72, size[1] - 96, f"Bookmarked section {page + 1}")
    c.bookmarkPage(f"sec{page + 1}")
    c.addOutlineEntry(f"Section {page + 1}", f"sec{page + 1}", level=0)


def link(c, page, size):
    c.setFont("Helvetica", 18)
    c.drawString(72, size[1] - 96, "Click the link")
    c.linkURL("https://example.com/leaf", (72, size[1] - 130, 280, size[1] - 108), relative=0)


def form(c, page, size):
    c.setFont("Helvetica", 18)
    c.drawString(72, size[1] - 96, "Form fixture")
    c.acroForm.textfield(
        name="project",
        tooltip="Project",
        x=72,
        y=size[1] - 160,
        width=240,
        height=24,
        borderStyle="inset",
        forceBorder=True,
    )


def alpha(c, page, size):
    c.setFillAlpha(0.25)
    c.setFillColorRGB(0.9, 0.1, 0.1)
    c.rect(72, 100, 300, 300, stroke=0, fill=1)
    c.setFillAlpha(1)
    c.setFont("Helvetica", 20)
    c.drawString(90, 240, "Transparency")


def dashed(c, page, size):
    c.setDash(6, 4)
    c.setLineWidth(2)
    c.rect(72, 100, size[0] - 144, size[1] - 220, stroke=1, fill=0)


def metadata(c, page, size):
    c.setTitle("Leaf 元数据样本")
    c.setAuthor("Leaf Maintainers")
    c.setSubject("PDF matrix")
    c.setFont("Helvetica", 16)
    c.drawString(72, size[1] - 96, "Metadata + Unicode title")


def encrypted(src: Path, name: str, user_pw: str, owner_pw: str) -> None:
    reader = PdfReader(str(src))
    writer = PdfWriter()
    for page in reader.pages:
        writer.add_page(page)
    writer.encrypt(user_password=user_pw, owner_password=owner_pw, algorithm="RC4-128")
    with open(OUT / name, "wb") as fh:
        writer.write(fh)


make("01-basic.pdf", draw=basic)
make("02-multipage.pdf", pages=3)
make("03-20pages.pdf", pages=20)
make("04-landscape.pdf", size=landscape(A4), draw=basic)
make("05-cjk.pdf", draw=cjk)
make("06-large-page.pdf", size=(2000, 3000), draw=basic)
make("07-vector.pdf", draw=vector)
make("08-rotated.pdf", draw=rotated)
make("09-tiny.pdf", size=(60, 60), draw=basic)
make("10-mixed-size.pdf", pages=4, draw=mixed)
make("11-bookmarks.pdf", pages=3, draw=bookmarks)
make("12-link.pdf", draw=link)
make("13-form.pdf", draw=form)
make("14-alpha.pdf", draw=alpha)
make("15-dashed.pdf", draw=dashed)
make("16-50pages.pdf", pages=50)
make("17-metadata.pdf", draw=metadata)
make("18-encrypted-user.pdf", draw=basic)
encrypted(OUT / "18-encrypted-user.pdf", "18-encrypted-user.pdf", "leaf123", "leaf-owner")
make("19-encrypted-owner.pdf", draw=basic)
encrypted(OUT / "19-encrypted-owner.pdf", "19-encrypted-owner.pdf", "", "leaf-owner")
make("20-wide.pdf", size=(2400, 600), draw=basic)

print(f"generated {len(list(OUT.glob('*.pdf')))} PDFs -> {OUT}")
