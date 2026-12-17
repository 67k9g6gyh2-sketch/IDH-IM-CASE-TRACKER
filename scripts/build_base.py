"""Stage 1: turn pdfplumber tables + headings into ordered source rows with page refs.
Usage: python3 -I build_base.py <pdf> <tables.json> <out.json>"""
import pdfplumber, json, re, sys
pdf_path, tables_path, out_path = sys.argv[1:4]
pdf = pdfplumber.open(pdf_path)
T = json.load(open(tables_path))

DOMAINS = ['CARDIOLOGY','CLINICAL NUTRITION','DERMATOLOGY','ENDOCRINOLOGY','GASTROENTEROLOGY',
           'GERIATRIC MEDICINE','HEMATOLOGY','IMMUNOLOGY AND ALLERGOLOGY','INFECTIOUS DISEASES',
           'NEPHROLOGY','NEUROLOGY','ONCOLOGY','PULMONOLOGY','RHEUMATOLOGY','TOXICOLOGY']
SKIP_LINE = re.compile(r'^(Page \| \d+|ANNEX A|SPECIFIC CONTENT.*|SPECIFIC CONTENTS / SUBJECT-MATTERS)$')
HEAD = re.compile(r'^(I|II|III|IV|V)\.\s')
SUBHEAD = re.compile(r'^(Emergency Conditions in .+|Complicated and/or Emergency Dermatologic Diseases)$')

def in_bbox(line, boxes):
    cy = (line['top'] + line['bottom']) / 2
    cx = (line['x0'] + line['x1']) / 2
    return any(b[0] - 2 <= cx <= b[2] + 2 and b[1] - 2 <= cy <= b[3] + 2 for b in boxes)

events = []  # (page, top, kind, payload)
for pn in range(8, 62):
    p = pdf.pages[pn - 1]
    boxes = [t['bbox'] for t in T if t['page'] == pn]
    for l in p.extract_text_lines():
        t = l['text'].strip()
        if not t or SKIP_LINE.match(t) or in_bbox(l, boxes):
            continue
        if t in DOMAINS:
            events.append((pn, l['top'], 'domain', t))
        elif HEAD.match(t):
            events.append((pn, l['top'], 'section', t))
        elif SUBHEAD.match(t):
            events.append((pn, l['top'], 'subtable', t))
        else:
            events.append((pn, l['top'], 'text', t))
    for ti, t in enumerate(T):
        if t['page'] == pn:
            ncols = max(len(r) for r in t['rows'])
            if ncols < 4:   # spurious text-box "tables" (p29 t1, p50 t0)
                continue
            events.append((pn, t['bbox'][1], 'table', ti))
events.sort(key=lambda e: (e[0], e[1]))

domains = []
cur_dom = cur_sec = cur_sub = None
for pn, top, kind, payload in events:
    if kind == 'domain':
        cur_dom = {'name': payload, 'start_page': pn, 'sections': []}
        domains.append(cur_dom); cur_sec = None
    elif kind == 'section':
        cur_sec = {'heading': payload, 'page': pn, 'intro_lines': [], 'subtables': []}
        cur_dom['sections'].append(cur_sec)
        cur_sub = {'label': None, 'page': pn, 'tables': []}
        cur_sec['subtables'].append(cur_sub)
    elif kind == 'subtable':
        cur_sub = {'label': payload, 'page': pn, 'tables': []}
        cur_sec['subtables'].append(cur_sub)
    elif kind == 'text':
        if cur_sec is not None and not cur_sub['tables'] and len(cur_sec['subtables']) == 1:
            cur_sec['intro_lines'].append({'page': pn, 'text': payload})
        elif cur_sec is not None:
            cur_sec.setdefault('trailing_lines', []).append({'page': pn, 'text': payload})
    elif kind == 'table':
        cur_sub['tables'].append(payload)

def is_header(row):
    joined = ' '.join(c or '' for c in row)
    return bool(re.search(r'\bYL\s?I\b|\bYLI\b|Recommended', joined))

def clean(s):
    return None if s is None else s.strip()

rows_out = []
for d in domains:
    for s in d['sections']:
        prev_cat = None
        for sub in s['subtables']:
            first_table = True
            for ti in sub['tables']:
                t = T[ti]
                rows = t['rows']
                ncols = max(len(r) for r in rows)
                for ri, r in enumerate(rows):
                    if is_header(r):
                        continue
                    r = r + [''] * (ncols - len(r))
                    if all((c or '').strip() == '' for c in r):
                        rows_out.append({'domain': d['name'], 'section': s['heading'], 'subtable': sub['label'],
                                         'page': t['page'], 'table': ti, 'row': ri, 'kind': 'empty_row'})
                        continue
                    # sub-heading row (merged across all columns, e.g. pulmonology emergencies)
                    if ncols == 5 and r[1] is None and r[4] is None:
                        prev_cat = clean(r[0])
                        rows_out.append({'domain': d['name'], 'section': s['heading'], 'subtable': sub['label'],
                                         'page': t['page'], 'table': ti, 'row': ri, 'kind': 'subheading', 'text': prev_cat})
                        continue
                    if ncols == 6:
                        cat_raw, name_raw, target_raw = r[0], r[1], r[5]
                        if cat_raw is not None and re.fullmatch(r'\d+', (cat_raw or '').strip()):  # numbered rows (Immunology emergencies)
                            cat_raw = ''
                    else:
                        cat_raw, name_raw, target_raw = None, r[0], r[4]
                    rec = {'domain': d['name'], 'section': s['heading'], 'subtable': sub['label'],
                           'page': t['page'], 'table': ti, 'row': ri,
                           'category_cell': cat_raw, 'name_cell': name_raw, 'target_cell': (target_raw or '').strip()}
                    rows_out.append(rec)
d_out = {'domains': [{k: v for k, v in d.items()} for d in domains], 'rows': rows_out}
json.dump(d_out, open(out_path, 'w'), indent=1, ensure_ascii=False)
print(len(domains), 'domains;', sum(len(d['sections']) for d in domains), 'sections;', len(rows_out), 'rows')
for d in domains:
    print(d['name'], d['start_page'], [ (s['heading'][:40], [ (sb['label'], sb['tables']) for sb in s['subtables']]) for s in d['sections']])
