"""Regenerate the binary fixtures the document readers are tested against.

Run with the DSH python payload:
  PYTHONPATH=<python>/Lib/site-packages <python>/python.exe test/local/make-document-fixtures.py
Output: test/local/fixtures/documents/{table.csv,memo.docx,report.pdf}
"""
import csv, os, sys
from docx import Document

OUT = sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(os.path.abspath(__file__)), 'fixtures', 'documents')

def make_csv():
    rows = [['name', 'qty', 'note'],
            ['alpha', '1', 'plain'],
            ['beta', '2', 'line one\nline two'],
            ['汉字', '3', '中文备注'],
            ['gamma', '4', 'comma, inside']]
    with open(os.path.join(OUT, 'table.csv'), 'w', newline='', encoding='utf-8') as f:
        csv.writer(f).writerows(rows)

def make_docx():
    d = Document()
    d.add_paragraph('第一段：正文段落，用来验证 unicode 与 block 序号。')
    d.add_paragraph('Second paragraph: ASCII only.')
    t = d.add_table(rows=2, cols=2)
    t.cell(0, 0).text = 'cell-00'
    t.cell(0, 1).text = 'cell-01'
    t.cell(1, 0).text = 'cell-10'
    t.cell(1, 1).text = 'cell-11'
    d.add_paragraph('尾段 after table.')
    d.save(os.path.join(OUT, 'memo.docx'))

def make_pdf(pages):
    """Classic xref + Helvetica Type1; the reader only accepts that shape."""
    objs, kids = {}, ' '.join(f'{3 + 2 * i} 0 R' for i in range(len(pages)))
    objs[1] = b'<< /Type /Catalog /Pages 2 0 R >>'
    objs[2] = f'<< /Type /Pages /Kids [{kids}] /Count {len(pages)} >>'.encode()
    for i, text in enumerate(pages):
        pid, cid = 3 + 2 * i, 4 + 2 * i
        content = ('BT /F1 24 Tf 72 700 Td (' + text + ') Tj ET').encode('latin-1')
        objs[pid] = f'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 7 0 R >> >> /Contents {cid} 0 R >>'.encode()
        objs[cid] = b'<< /Length ' + str(len(content)).encode() + b' >>\nstream\n' + content + b'\nendstream'
    objs[7] = b'<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>'
    size = max(objs) + 1
    chunks, offsets, pos = [b'%PDF-1.4\n'], {}, len(b'%PDF-1.4\n')
    for n in range(1, size):
        chunk = f'{n} 0 obj\n'.encode() + objs[n] + b'\nendobj\n'
        offsets[n] = pos
        chunks.append(chunk)
        pos += len(chunk)
    table = ['xref', f'0 {size}', '0000000000 65535 f '] + [f'{offsets[n]:010d} 00000 n ' for n in range(1, size)]
    chunks.append(('\n'.join(table) + '\n').encode())
    chunks.append(f'trailer\n<< /Size {size} /Root 1 0 R >>\nstartxref\n{pos}\n%%EOF\n'.encode())
    with open(os.path.join(OUT, 'report.pdf'), 'wb') as f:
        f.write(b''.join(chunks))

if __name__ == '__main__':
    os.makedirs(OUT, exist_ok=True)
    make_csv(); make_docx(); make_pdf(['Page one probe', 'Page two probe'])
    print('regenerated:', sorted(os.listdir(OUT)))
