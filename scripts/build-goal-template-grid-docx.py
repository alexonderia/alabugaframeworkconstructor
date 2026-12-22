"""Build the illustrated goal report using the Markdown source and original screenshots."""
from pathlib import Path
import re
from zipfile import ZipFile
from docx import Document
from docx.shared import Cm, Pt, RGBColor
from docx.oxml import OxmlElement
from docx.oxml.ns import qn

ROOT = Path(__file__).resolve().parent.parent
SOURCE = ROOT / 'docs/goal-template-grid-report.ru.md'
OUTPUT = ROOT / 'artifacts/goal-template-grid-report/report.docx'
document = Document()
section = document.sections[0]
section.page_width, section.page_height = Cm(21), Cm(29.7)
section.top_margin = section.bottom_margin = Cm(1.8)
section.left_margin = section.right_margin = Cm(1.8)
section.header_distance = section.footer_distance = Cm(0.8)

normal = document.styles['Normal']
normal.font.name = 'Calibri'
normal.font.size = Pt(11)
normal.paragraph_format.space_after = Pt(7)
normal.paragraph_format.line_spacing = 1.12
for name in ('Title', 'Heading 1', 'Heading 2'):
    document.styles[name].font.name = 'Calibri'
    document.styles[name].font.color.rgb = RGBColor.from_string('000D3C')
document.styles['Title'].font.size = Pt(24)
document.styles['Heading 2'].font.size = Pt(14)
document.styles['Caption'].font.size = Pt(9)
document.styles['Caption'].font.color.rgb = RGBColor.from_string('526375')

document.core_properties.title = 'Отчёт по реализации подбора шаблонов и работы с сеткой'
document.core_properties.subject = 'Alabuga Framework — конструктор корпоративных сайтов и презентаций'
document.core_properties.language = 'ru-RU'
document.core_properties.author = 'Codex'
header = section.header.paragraphs[0]
header.text = 'ALABUGA FRAMEWORK  •  ОТЧЁТ ПО ЦЕЛИ'
header.runs[0].font.size = Pt(8)
header.runs[0].font.color.rgb = RGBColor.from_string('526375')
footer = section.footer.paragraphs[0]
footer.alignment = 2
footer.add_run('Страница ').font.size = Pt(9)
field = OxmlElement('w:fldSimple')
field.set(qn('w:instr'), 'PAGE')
footer._p.append(field)


def inline(paragraph, text):
    for token in re.split(r'(\*\*.*?\*\*|`[^`]+`|\[[^\]]+\]\([^)]+\))', text):
        if token.startswith('**') and token.endswith('**'):
            paragraph.add_run(token[2:-2]).bold = True
        elif token.startswith('`') and token.endswith('`'):
            run = paragraph.add_run(token[1:-1])
            run.font.name = 'Consolas'
            run.font.size = Pt(9)
        elif re.fullmatch(r'\[[^\]]+\]\([^)]+\)', token):
            label, target = re.match(r'\[([^\]]+)\]\(([^)]+)\)', token).groups()
            hyperlink = OxmlElement('w:hyperlink')
            url = target if '://' in target else (SOURCE.parent / target).resolve().as_uri()
            rel = paragraph.part.relate_to(url, 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink', is_external=True)
            hyperlink.set(qn('r:id'), rel)
            run = OxmlElement('w:r')
            props = OxmlElement('w:rPr')
            color = OxmlElement('w:color')
            color.set(qn('w:val'), '0956BB')
            props.append(color)
            run.append(props)
            content = OxmlElement('w:t')
            content.text = label
            run.append(content)
            hyperlink.append(run)
            paragraph._p.append(hyperlink)
        else:
            paragraph.add_run(token)


lines = SOURCE.read_text(encoding='utf-8').splitlines()
index = 0
images = 0
while index < len(lines):
    line = lines[index].strip()
    index += 1
    if not line:
        continue
    if line.startswith('# '):
        document.add_paragraph(line[2:], 'Title')
    elif line.startswith('|'):
        rows = [line]
        while index < len(lines) and lines[index].strip().startswith('|'):
            rows.append(lines[index].strip())
            index += 1
        cells = [[part.strip() for part in row.strip('|').split('|')] for row in rows]
        cells = [row for row in cells if not all(re.fullmatch(r':?-+:?', cell) for cell in row)]
        table = document.add_table(rows=0, cols=len(cells[0]))
        table.style = 'Table Grid'
        for ri, values in enumerate(cells):
            row = table.add_row()
            for cell, value in zip(row.cells, values):
                inline(cell.paragraphs[0], value)
                for paragraph in cell.paragraphs:
                    paragraph.paragraph_format.space_after = Pt(4)
                    for run in paragraph.runs:
                        run.font.size = Pt(10)
                        if ri == 0:
                            run.bold = True
                if ri == 0:
                    shade = OxmlElement('w:shd')
                    shade.set(qn('w:fill'), 'EDF4FF')
                    cell._tc.get_or_add_tcPr().append(shade)
            tr_props = row._tr.get_or_add_trPr()
            tr_props.append(OxmlElement('w:cantSplit'))
            if ri == 0:
                tr_props.append(OxmlElement('w:tblHeader'))
        document.add_paragraph()
    elif re.fullmatch(r'!\[[^\]]*\]\([^)]+\)', line):
        label, path = re.match(r'!\[([^\]]*)\]\(([^)]+)\)', line).groups()
        paragraph = document.add_paragraph()
        paragraph.paragraph_format.keep_with_next = True
        paragraph.add_run().add_picture(str((SOURCE.parent / path).resolve()), width=Cm(17.4))
        document.add_paragraph(label, 'Caption')
        images += 1
    elif re.fullmatch(r'\*\*[^*]+\*\*', line):
        document.add_paragraph(line[2:-2], 'Heading 2')
    else:
        ordered = re.match(r'^\d+\.\s+(.*)', line)
        if ordered:
            paragraph = document.add_paragraph(style='List Number')
            # Keep each numbered scenario's numbering explicit and independent.
            paragraph.style = document.styles['Normal']
            paragraph.paragraph_format.left_indent = Cm(0.5)
            paragraph.paragraph_format.first_line_indent = Cm(-0.5)
            inline(paragraph, line)
        elif line.startswith('- '):
            inline(document.add_paragraph(style='List Bullet'), line[2:])
        else:
            inline(document.add_paragraph(), line)

OUTPUT.parent.mkdir(parents=True, exist_ok=True)
document.save(OUTPUT)
with ZipFile(OUTPUT) as archive:
    embedded = [name for name in archive.namelist() if name.startswith('word/media/')]
    assert len(embedded) == images == 6
    xml = archive.read('word/document.xml').decode('utf-8')
    assert 'Дополнительный рецепт' not in xml
    assert 'Автоматический выбор готового шаблона целого сайта или презентации пока не подключён.' in xml
reopened = Document(OUTPUT)
assert len(reopened.inline_shapes) == 6
assert len(reopened.tables) == 2
print(f'{OUTPUT}\nEmbedded screenshots: {images}. Tables: {len(reopened.tables)}. DOCX reopened successfully.')
