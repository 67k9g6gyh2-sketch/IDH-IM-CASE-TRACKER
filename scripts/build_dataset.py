"""Stage 2: curated Annex A dataset. Source rows come from build_base.py; every judgement
(page-break merges, member splits, flags) is listed explicitly below so it can be reviewed.
Usage: python3 -I build_dataset.py base.json outdir"""
import json, re, sys, csv, unicodedata
from collections import defaultdict
base_path, outdir = sys.argv[1:3]
B = json.load(open(base_path))
rows = B['rows']

DOMAIN_META = [  # (code, name as printed, title case, toc page)
 ('CARD','CARDIOLOGY','Cardiology'),('NUTR','CLINICAL NUTRITION','Clinical Nutrition'),
 ('DERM','DERMATOLOGY','Dermatology'),('ENDO','ENDOCRINOLOGY','Endocrinology'),
 ('GAST','GASTROENTEROLOGY','Gastroenterology'),('GERI','GERIATRIC MEDICINE','Geriatric Medicine'),
 ('HEMA','HEMATOLOGY','Hematology'),('IMAL','IMMUNOLOGY AND ALLERGOLOGY','Immunology and Allergology'),
 ('INFD','INFECTIOUS DISEASES','Infectious Diseases'),('NEPH','NEPHROLOGY','Nephrology'),
 ('NEUR','NEUROLOGY','Neurology'),('ONCO','ONCOLOGY','Oncology'),('PULM','PULMONOLOGY','Pulmonology'),
 ('RHEU','RHEUMATOLOGY','Rheumatology'),('TOXI','TOXICOLOGY','Toxicology')]
DCODE = {m[1]: m[0] for m in DOMAIN_META}

# Words broken across lines without a hyphen in the PDF (layout wraps, not source wording)
WRAP_FIXES = ['Tonsilli\ntis','Typ\nhlitis','Orchit\nis','J\napanese','Pa\nragonimiasis','Neurocysticerc\nosis',
 'Menin\ngiomas','Medul\nloblastoma','Craniopharyngiom\nas','inflam\nmatory','Hypercalcemi\na','melasm\na',
 'Immunocompromise\nd','Healthca\nre']
def norm(s):
    if s is None: return None
    for w in WRAP_FIXES: s = s.replace(w, w.replace('\n',''))
    s = re.sub(r'(?<=[A-Za-z])-\n(?=[A-Za-z0-9])', '-', s)   # hyphen at line end: keep hyphen, drop break
    s = re.sub(r'\s*\n\s*', ' ', s)
    return re.sub(r'\s+', ' ', s).strip()

# ---- section classification -------------------------------------------------------------
# kind -> logging channel used by the counting engine
CHANNEL = {'sign_symptom':'encounter','disease':'encounter','emergency':'encounter','diagnostic_test':'interpretation',
           'procedure':'procedure','intervention':'procedure','preventive':'encounter','supportive_care':'encounter',
           'transfusion_topic':'encounter','rrt_option':'encounter'}
SECTION_KIND = {  # (domain code, roman) -> kind of the main table
 ('CARD','I'):'sign_symptom',('CARD','II'):'disease',('CARD','III'):'diagnostic_test',
 ('NUTR','I'):'sign_symptom',('NUTR','II'):'disease',('NUTR','III'):'diagnostic_test',('NUTR','IV'):'intervention',
 ('DERM','I'):'sign_symptom',('DERM','II'):'disease',('DERM','III'):'diagnostic_test',('DERM','IV'):'procedure',
 ('ENDO','I'):'sign_symptom',('ENDO','II'):'disease',('ENDO','III'):'diagnostic_test',('ENDO','IV'):'preventive',
 ('GAST','I'):'sign_symptom',('GAST','II'):'disease',('GAST','III'):'diagnostic_test',('GAST','IV'):'procedure',
 ('GERI','I'):'sign_symptom',('GERI','II'):'disease',('GERI','III'):'diagnostic_test',('GERI','IV'):'supportive_care',
 ('HEMA','I'):'sign_symptom',('HEMA','II'):'disease',('HEMA','III'):'transfusion_topic',('HEMA','IV'):'diagnostic_test',('HEMA','V'):'procedure',
 ('IMAL','I'):'sign_symptom',('IMAL','II'):'disease',('IMAL','III'):'diagnostic_test',('IMAL','IV'):'procedure',
 ('INFD','I'):'sign_symptom',('INFD','II'):'disease',('INFD','III'):'diagnostic_test',('INFD','IV'):'preventive',
 ('NEPH','I'):'sign_symptom',('NEPH','II'):'disease',('NEPH','III'):'diagnostic_test',('NEPH','IV'):'rrt_option',
 ('NEUR','I'):'sign_symptom',('NEUR','II'):'disease',('NEUR','III'):'diagnostic_test',('NEUR','IV'):'procedure',
 ('ONCO','I'):'sign_symptom',('ONCO','II'):'disease',('ONCO','III'):'diagnostic_test',('ONCO','IV'):'supportive_care',
 ('PULM','I'):'sign_symptom',('PULM','II'):'disease',('PULM','III'):'diagnostic_test',('PULM','IV'):'procedure',('PULM','V'):'preventive',
 ('RHEU','I'):'sign_symptom',('RHEU','II'):'disease',('RHEU','III'):'diagnostic_test',('RHEU','IV'):'procedure',
 ('TOXI','I'):'sign_symptom',('TOXI','II'):'disease',('TOXI','III'):'diagnostic_test',('TOXI','IV'):'procedure',('TOXI','V'):'preventive'}
SECTION_TITLE_FIX = {
 ('INFD','IV'):'INFECTION PREVENTION AND CONTROL, VACCINE RECOMMENDATIONS, and ANTIMICROBIAL STEWARDSHIP PROGRAMS',
 ('ONCO','III'):None}   # printed with no title: heading line is the terminal competency itself

# ---- page-break continuations: row index -> row index it continues -----------------------
CONTINUES = {13:12, 62:61, 211:210, 279:278, 364:363, 653:652}
SKIP_EMPTY = {280}

# ---- member splits: row index -> list of members (source wording, wraps joined) ------------
SPLITS = {
 14:['Deep Venous Insufficiency','Chronic Limb Ischemia','Venous/Arterial Ulcers','Aortic Aneurysm'],
 16:['Infective Endocarditis','Rheumatic Fever/Rheumatic Heart Disease/Native and prosthetic valve endocarditis'],
 17:['Chronic Atrial Fibrillation','Supraventricular Tachycardia','Other Arrhythmias'],
 18:['Restrictive','Hypertrophic','Dilated','Myocarditis'],
 19:['AS','MR','AR/AI','MS','TR'],
 20:['Constrictive pericarditis','Pericardial effusion'],
 22:['Takayasu arteritis','Giant cell arteritis','SLE','Other Vasculitides'],
 61:['Non-Inflammatory (Protein-Energy Malnutrition (PEM), Marasmus/Kwashiorkor)','Inflammatory causes (Acute and/or Chronic Disease-related Malnutrition/Wasting)'],
 63:['Type 2 Diabetes','Dyslipidemia','Metabolic Syndrome'],
 67:['Diabetes patient','Liver patient (compensated, hepatic encephalopathy)','Renal patient (CKD, ESRD)','Cancer (Cachexia-anorexia syndrome)','COPD (Muscle wasting)','Sepsis/Pancreatitis/Burns)'],
 81:['Primary lesions (macule, patch, papule, nodule, tumor, plaque, vesicle, pustule, bulla, wheal, telangiectasia)','Secondary lesions (lichenification, scale, crust, erosion, ulcer, atrophy, scar'],
 84:['Pruritius','Dysesthesias/paresthesias (burning/tingling/numbness/pain)'],
 85:['Atopic dermatitis','Lichen simplex chronicus','Contact dermatitis (allergic & irritant);','Eczema (hand, nummular)','Stasis dermatitis/ulceration','Seborrheic dermatitis'],
 86:['Psoriasis','Lichen planus','Pityriasis Rosea'],
 87:['Chronic/acute urticaria','Angioedema'],
 88:['Acne vulgaris','Rosacea','Acneiform eruptions'],
 89:['Alopecia','Nail disorders'],
 90:['Hypopigmentation (vitiligo/albinism)','Hyperpigmentation (seborrheic/keratosis/melasma/ acanthosis nigricans/ephelides)'],
 91:['Bacterial (impetigo,echthyma, furuncle, erysipelas, cellulitis)','Viral (HSV, VZV, exanthems, HPV, molluscum)','Fungal (dermatophytoses, candidiasis, pityriasis versicolor);','Infestations (scabies, lice)','Arthropod bites'],
 92:['Melanocytic nevi','Vascular tumors','Benign epithelial tumors/hamartomas/ hyperplasias (seborrheic keratosis/ cysts/milia)','Appendage tumors (syringoma)'],
 94:['Exacerbation or induction of dermatologic diseases','Warfarin necrosis of skin','Drug-induced hair disorders','Drug-induced nail disorders','Chemotherapy reactions','Stevens-Johnson syndrome','Toxic epidermal necrolysis','Drug reaction with eosinophilia and systemic symptoms','Acute generalized exanthematous pustulosis','Fixed drug eruption'],
 95:['Basal cell carcinoma','Squamous cell carcinoma','Melanoma'],
 96:['Systemic lupus erythematosus','Dermatomyositis','Vasculitis','Scleroderma/morphea'],
 97:['Pemphigus, foliaceus and vulgaris','Bullous pemphigoid','Dermatitis herpetiformis','Linear IgA bullous dermatosis','Epidermolysis bullosa acquisita'],
 142:['MEN 1','MEN 2','CARCINOID'],
 207:['diverticulosis','diverticulitis','inflammatory bowel disease','ischemic bowel disease)'],
 209:['Metabolic dysfunction-associated steatotic liver disease (MASLD)','Alcoholic liver disease'],
 210:['Compensated cirrhosis','Cirrhosis complications – portal hypertension, spontaneous bacterial peritonitis (SBP), hepatorenal syndrome (HRS), hepatic encephalopathy)'],
 216:['Acute cholecystitis','cholangitis'],
 223:['Acute hepatic encephalopathy','acute liver failure'],
 247:['Delirium','Dementia (Alzheimer’s, Vascular)'],
 248:['Parkinson’s Disease','Stroke sequelae'],
 249:['Orthostatic hypotension','Heart failure in the elderly'],
 250:['Osteoporosis','Osteoarthritis','Fragility fractures'],
 251:['Frailty','Malnutrition','Pressure injuries or sores'],
 252:['Late-life depression','Anxiety'],
 288:['Reactive thrombocytosis','Thrombotic thrombocytopenic purpura','Venous thromboembolism','Thrombophilias'],
 349:['Pharyngitis/Laryngitis/Tonsillitis','Parotitis','Epiglottitis','Para- and retro-pharyngeal abscess/Submandibular abscess'],
 350:['Endophthalmitis','Orbital/periorbital cellulitis'],
 359:['Peritonitis','Appendicitis/Diverticulitis/Typhlitis'],
 363:['Gonococcal and Non-Gonococcal Urethritis','Vulvovaginitis and Cervicitis','Syphilis/Herpes','Chancroid/ Lymphogranuloma venereum/ Donovanosis / Granuloma inguinale','HPV'],
 387:['Solid organ and hematopoietic malignancies/transplants','Immunosuppressive therapy','Diabetes mellitus','Chronic dialysis','Pregnancy/Elderly/ Congenital Immunodeficiencies/Asplenia'],
 389:['Methicillin-resistant Staphylococcus aureus (MRSA)','Vancomycin-resistant Enterococci (VRE)','Extended-spectrum beta-lactamases (ESBL)','Carbapenem-resistance'],
 439:['Metabolic acidosis','Metabolic Alkalosis','Mixed Acid-Base Disorders'],
 443:['Stage 1- 4','Stage 5 (ESRD)'],
 448:['Simple/Multiple/Polycystic','Nephrocalcinosis','Medullary sponge kidneys'],
 449:['Preeclampsia','HELLP Syndrome','DM','Lupus','autoimmune diseases'],
 450:['Bladder CA','Renal cell CA'],
 498:['Migraine','Tension-type headache','Cluster headache','Trigeminal neuralgia and other facial pain syndromes'],
 500:['Meningitis/Encephalitis','Brain abscess'],
 501:['Primary tumors - Gliomas/Glioblastoma/Meningiomas/Ependymomas/Medulloblastoma/Pituitary adenomas/Craniopharyngiomas','Secondary Tumors – Metastatic'],
 504:['Trigeminal neuralgia','Bell’s palsy','Ramsay-Hunt Syndrome'],
 554:['Asthma','Chronic Obstructive Pulmonary Disease (COPD)','Bronchiectasis'],
 555:['Pneumonia','Tuberculosis (pulmonary)','Pulmonary Abscess'],
 556:['Pleural effusion (transudative, exudative)','pneumothorax','Empyema'],
 557:['Acute respiratory failure','Chronic respiratory failure','ARDS'],
 558:['Primary Lung cancer','secondary/metastatic lung tumors'],
 559:['Pulmonary Embolism','Pulmonary hypertension'],
 560:['Obstructive Sleep Apnea','Central Sleep Apnea'],
 561:['Pneumoconiosis','hypersensitivity pneumonitis','asbestos-related illnesses'],
 562:['Idiopathic Pulmonary Fibrosis','Sarcoidosis','Hypersensitivity pneumonitis'],
 563:['Bronchiolitis','Cystic Fibrosis','Tracheal stenosis'],
 565:['Upper airway obstruction','Foreign body aspiration','Acute inhalation injury'],
 573:['Massive pleural effusion & hemothorax','Pneumothorax (including tension pneumothorax)','Mediastinitis & Pneumomediastinum','Superior vena cava syndrome'],
 575:['Pulmonary embolism','Massive hemoptysis'],
 651:['Acetaminophen','Salicylates','NSAIDs'],
 652:['Beta blockers','Calcium channel blockers','Digoxin'],
 654:['Benzodiazepines','Antidepressants','Antipsychotics'],
 655:['Organophosphates','Carbamates','Paraquat'],
 656:['Caustics','Hydrocarbons','Alcohol and other cleaning agents'],
 657:['Ethanol','Opioids','Methamphetamine'],
 658:['Carbon monoxide','Cyanide'],
 659:['Red tide','Ciguatera','Mushroom'],
 660:['Lead','Mercury','Arsenic'],
 661:['Snake bite','Marine envenomation','Insect stings'],
}
# rows whose name cell carries a printed sub-heading that becomes the category label
CATEGORY_FROM_CELL = {
 80:('SKIN LESIONS','a. Distribution Localized/isolated, grouped, regional, generalized, universal, symmetrical, sun-exposed, flexural, extensor extremities, acral, intertriginous, dermatomal, follicular'),
 81:('SKIN LESIONS',None),82:('SKIN LESIONS',None),83:('SKIN LESIONS',None),
 84:('NO SKIN LESIONS BUT WITH SYMPTOMS',None),
 94:('Cutaneous drug reactions',None),95:('Neoplasia - cancerous',None),
 96:('Connective tissue/autoimmune disorders',None),97:('Bullous diseases',None)}
MEMBER_NOTES = {(94,i):('Non-immunologic' if i<5 else 'Immunologic') for i in range(10)}
# rows where the name cell is only "Example: ..." under a named test method
EXAMPLE_ROWS = {330,331,332}

# ---- flags --------------------------------------------------------------------------------
FLAGS = []  # filled below; each = dict
def flag(code, severity, where, page, issue, handling, decision=True):
    FLAGS.append({'flag_id':code,'severity':severity,'location':where,'page':page,'issue':issue,
                  'proposed_handling':handling,'needs_decision':decision})

# terminal competency parsing
YL_RE = re.compile(r'\((YL\s*[IVX ,]+?)\)\.?$')
def parse_statements(lines):
    text = ' '.join(l['text'] for l in lines)
    text = re.sub(r'\s+', ' ', text).strip()
    label = None
    m = re.match(r'^(Terminal Competency:|Terminal Competencies:)\s*(.*)$', text)
    if m: label, text = m.group(1), m.group(2)
    parts = re.split(r'\s(?=\d\.\s)', ' ' + text)
    out = []
    for p in [p.strip() for p in parts if p.strip()]:
        num = None
        mm = re.match(r'^(\d)\.\s(.*)$', p)
        if mm: num, p = int(mm.group(1)), mm.group(2)
        yl = None; levels = None
        m2 = re.search(r'\((YL\s*[^)]*)\)\.?$', p)
        if m2:
            yl = m2.group(1)
            core = yl.replace('YL','').replace(' ','')
            toks = [t for t in core.split(',') if t]
            levels = [{'I':1,'II':2,'III':3}.get(t) for t in toks]
        out.append({'printed_number':num,'text':p,'yl_designation':yl,'yl_levels':levels})
    return label, out

def aliases_for(name):
    """Searchable aliases: parenthetical contents, slash/comma parts. Derived, not source items."""
    al = set()
    for inner in re.findall(r'\(([^()]*)\)', name):
        for t in re.split(r'[,/;]| or ', inner):
            t = t.strip(' .-–)')
            if 2 <= len(t) <= 60: al.add(t)
    head = re.split(r'[(:]', name)[0]
    if '/' in head or ',' in head:
        for t in re.split(r'[/,]', head):
            t = t.strip(' .-–')
            if 2 <= len(t) <= 60: al.add(t)
    al.discard(name)
    return sorted(al)

SPELLING_ALIASES = {'Pruritius':'Pruritus','impetigo,echthyma':'ecthyma','Handy hygiene':'Hand hygiene',
 'Myelofribrosis':'Myelofibrosis','polydypsia':'polydipsia','pancres':'pancreas','arrythmias':'arrhythmias',
 'Creatinine-Kinases':'Creatine kinase (CK)','Tendonopathy':'Tendinopathy'}

# ---- assemble -------------------------------------------------------------------------
domains = []
for di, (dc, dname, dtitle) in enumerate(DOMAIN_META, 1):
    bd = next(d for d in B['domains'] if d['name'] == dname)
    dom = {'code':dc,'ordinal':di,'name':dtitle,'printed_name':dname,'start_page':bd['start_page'],'sections':[]}
    domains.append(dom)
    for s in bd['sections']:
        roman = s['heading'].split('.')[0]
        title = re.sub(r'^[IVX]+\.\s*','',s['heading']).strip()
        intro = s['intro_lines']
        if (dc,roman) in SECTION_TITLE_FIX:
            fixed = SECTION_TITLE_FIX[(dc,roman)]
            if fixed is None:   # Oncology III: heading line is the competency statement
                intro = [{'page':s['page'],'text':title}] + intro; title = None
            else:
                title = fixed; intro = intro[1:]
        if (dc,roman) == ('ONCO','IV'):   # statement 1 sits in a text box that pdfplumber read as a table (p50)
            intro = intro[:1] + [{'page':50,'text':'1. Develop skills to communicate with patients and families regarding diagnosis, prognosis, and goals of care in a compassionate manner.'}] + intro[1:]
        label, stmts = parse_statements(intro)
        sec = {'code':f'{dc}.{roman}','roman':roman,'printed_title':title,'source_page':s['page'],
               'kind':SECTION_KIND[(dc,roman)],'statements_label':label,'terminal_competencies':stmts,'tables':[]}
        dom['sections'].append(sec)
        for sub in s['subtables']:
            kind = sec['kind']
            if sub['label']: kind = 'emergency'
            tab = {'label':sub['label'],'kind':kind,'logging_channel':CHANNEL[kind],'source_page':sub['page'],'groups':[]}
            sec['tables'].append(tab)

# map rows to (domain, section roman, subtable label)
def find_table(r):
    dom = next(d for d in domains if d['printed_name'] == r['domain'])
    roman = r['section'].split('.')[0]
    sec = next(s for s in dom['sections'] if s['roman'] == roman)
    tab = next(t for t in sec['tables'] if t['label'] == r['subtable'])
    return dom, sec, tab

merged = {}  # row -> merged cell texts
for i, r in enumerate(rows):
    if r.get('kind'): continue
    merged[i] = {'cat': r['category_cell'], 'name': r['name_cell'], 'pages': [r['page']], 'target': r['target_cell']}
for c, p in CONTINUES.items():
    rc = rows[c]
    m = merged[p]
    if rc['name_cell']: m['name'] = (m['name'] or '') + '\n' + rc['name_cell']
    if rc['category_cell']: m['cat'] = (m['cat'] or '') + '\n' + rc['category_cell']
    m['pages'].append(rc['page']); del merged[c]

prev_cat = {}   # per table id
last_page = {}
counters = defaultdict(int)
for i, r in enumerate(rows):
    kind = r.get('kind')
    if kind == 'empty_row' or i in CONTINUES: continue
    dom, sec, tab = find_table(r)
    tkey = id(tab)
    if kind == 'subheading':
        prev_cat[tkey] = (r['text'], False); continue
    m = merged[i]
    cat_cell, name_cell = m['cat'], m['name']
    category, cat_inferred = None, False
    if cat_cell is None:                      # merged cell from row above
        category, cat_inferred = prev_cat.get(tkey, (None, False))
    elif cat_cell.strip() == '':              # empty cell: continuation of the category above, if any
        if tkey in prev_cat and prev_cat[tkey][0]:
            # at the top of a page the empty cell is a merged category cut by the page break (certain);
            # mid-page it is an empty bordered cell (inferred, needs review)
            category, cat_inferred = prev_cat[tkey][0], last_page.get(tkey) == r['page']
    else:
        category = norm(cat_cell)
    name = norm(name_cell) if name_cell else ''
    examples = None
    if i in EXAMPLE_ROWS:
        examples, name, category = name, category, None
    if i in CATEGORY_FROM_CELL:
        category, override = CATEGORY_FROM_CELL[i]
        name = norm(name_cell)
        name = name.replace('NO SKIN LESIONS BUT WITH SYMPTOMS ','').replace('SKIN LESIONS ','')
        for lab in ['Cutaneous drug reactions: ','Neoplasia - cancerous ','Connective tissue/autoimmune disorders ','Bullous diseases ']:
            name = name.replace(lab,'')
    if name == '' and category:              # category-level row with no specific disease (e.g. Dyslipidemia 30)
        name, category = category, None
    if name == 'NONE':
        sec['none_listed'] = True
        sec['none_listed_page'] = r['page']
        continue
    prev_cat[tkey] = (category if cat_cell is not None or cat_inferred else category, False) if category else prev_cat.get(tkey,(None,False))
    if cat_cell not in (None,'') and i not in EXAMPLE_ROWS: prev_cat[tkey] = (category, False)
    tgt = m['target'].strip()
    targets = [tgt]
    if re.fullmatch(r'\d+\s+\d+', tgt): targets = tgt.split()
    gnames = [name]
    if i == 505:   # GBS / AMSAN: one cell, two lines, two printed values "1" and "1"
        gnames = ['Guillain-Barre Syndrome','AMSAN']
    for gi, (gname, t) in enumerate(zip(gnames, targets if len(targets) == len(gnames) else targets * len(gnames))):
        counters[tkey] += 1
        sub = 'E' if tab['label'] else ''
        gcode = f"{sec['code']}{sub}.{counters[tkey]:02d}"
        if t.isdigit(): tk, val = 'numeric', int(t)
        elif t.upper() == 'N/A': tk, val = 'not_applicable', None
        elif t == '': tk, val = 'blank_in_source', None
        else: raise ValueError((i, t))
        members = SPLITS.get(i, [gname]) if len(gnames) == 1 else [gname]
        if i in CATEGORY_FROM_CELL and i not in SPLITS:
            members = [name]
        grp = {'code':gcode,'ordinal':counters[tkey],'category':category,'category_inferred':cat_inferred,
               'source_text':gname if len(gnames) > 1 else name,'examples':examples,
               'target_kind':tk,'recommended_minimum':val,'source_pages':sorted(set(m['pages'])),
               'source_row_ref':f"p{r['page']} t{r['table']} r{r['row']}",'base_row':i,
               'continued_across_page_break': i in CONTINUES.values(),
               'members_derived': len(members) > 1, 'items':[]}
        for mi, mem in enumerate(members):
            al = aliases_for(mem)
            for wrong, right in SPELLING_ALIASES.items():
                if wrong in mem: al.append(right)
            item = {'code': gcode + ('' if len(members) == 1 else '.' + 'abcdefghijklmnop'[mi]),
                    'ordinal': mi + 1, 'name': mem, 'aliases': sorted(set(al)), 'note': MEMBER_NOTES.get((i, mi))}
            if examples: item['aliases'] = sorted(set(item['aliases'] + [x.strip() for x in re.split(r'[,()]', examples.replace('Example:','')) if 2 <= len(x.strip()) <= 40]))
            grp['items'].append(item)
        # source text verification: every member must appear in the joined source cell
        src_join = norm((m['cat'] or '') + '\n' + (m['name'] or ''))
        for it in grp['items']:
            probe = re.sub(r'[\s;)]+$', '', it['name'])[:25]
            if probe and probe.replace(' ','') not in src_join.replace(' ','') and i not in (505,):
                raise SystemExit(f'member not in source: row {i}: {it["name"]!r} / {src_join!r}')
        tab['groups'].append(grp)
    last_page[tkey] = r['page']

# ---- flags (each one checked against the page image) ------------------------------------
flag('F01','high','Cardiology II, Heart Failure','8–9',
 'Row "Chronic Compensated" (10) is followed at the top of p9 by a row reading "Heart Failure" with no number. Same pattern as other cells split by a page break.',
 'Read as one entry: "Chronic Compensated Heart Failure", 10 encounters. Confirm it is not a separate Heart Failure entry with a missing target.')
flag('F02','high','Hematology II, Emergency Conditions — Tumor lysis syndrome','31',
 'Tumor lysis syndrome is listed with an empty target cell.',
 'Stored as "blank in source": logged and reportable, excluded from numerical completion until a number is approved. Nephrology lists TLS with 3; Oncology includes it in a shared group of 2.')
flag('F03','high','Neurology II, Nerve and Muscle Disorders','46',
 'One cell holds "Guillain-Barre Syndrome" and "AMSAN" on two lines; the target cell holds "1" and "1" on two lines.',
 'Stored as two individual targets of 1 each. Alternative: one shared target of 1 (AMSAN is a GBS variant).')
flag('F04','medium','Gastroenterology II, Liver — cirrhosis','23–24',
 '"Compensated cirrhosis" and "Cirrhosis complications – …" share one cell with one target of 5; the cell continues onto p24.',
 'Stored as one shared target of 5 with two members. Alternative: two separate targets.')
flag('F05','medium','Nephrology II, Chronic Kidney Diseases','42',
 '"Stage 1- 4" and "Stage 5 (ESRD)" share one cell with one target of 15.',
 'Stored as one shared target of 15 with two members.')
flag('F06','medium','Infectious Diseases II, Pleuropulmonary and Bronchial Infections','36',
 'Lung abscess appears twice: in "Empyema and Lung abscess" (2) and "Lung Abscess" (2).',
 'Both rows kept as printed. Decide whether a lung abscess encounter may count toward both, or only "Lung Abscess".')
flag('F07','medium','Neurology and Rheumatology procedures','47, 57',
 '"Lumbar puncture*" and "Arthrocentesis*" carry an asterisk; the document contains no matching footnote.',
 'Asterisk preserved in the source text. Ask the PCP RTP Committee or the Training Officer what it qualifies (e.g., observed vs performed).')
flag('F08','low','Hematology II, Red Cell Disorders','30',
 'An empty table row follows "Anemia of renal/liver/endocrine and other chronic diseases" after the page break.',
 'Ignored as a layout artifact; no item created.', decision=False)
flag('F09','medium','Immunology and Allergology IV, Procedures','34',
 'The procedures table reads "NONE".',
 'Section stored with no items; the domain has no procedure targets.', decision=False)
flag('F10','medium','Infectious Diseases IV, Waste management and Hand hygiene','40',
 'Two rows carry "N/A" instead of a number ("Handy hygiene" is the printed wording).',
 'Stored as qualitative competencies (no numerical target), shown in gray and excluded from completion averages.', decision=False)
flag('F11','low','Year-level columns, all 15 domains','8–61',
 'Every YL I / YL II / YL III column in every table is empty. The only year-level expectations are the "(YL …)" designations on terminal competency statements.',
 'No per-year quotas created. Year-level distribution is computed from the year level at each encounter, for display only.', decision=False)
flag('F12','low','Dermatology II, terminal competency 1','15',
 'Designation printed as "(YL I, II, II)".',
 'Preserved as printed; read as YL I, II, III pending confirmation.')
flag('F13','low','Geriatric Medicine II and Infectious Diseases II','26, 35',
 'Terminal competencies are numbered 4, 5, 6 instead of 1, 2, 3.',
 'Printed numbers preserved; display order is by position.', decision=False)
flag('F14','low','Oncology III','49',
 'Section III has no title; the heading line is the terminal competency statement.',
 'Title left empty; competency text preserved. The table lists diagnostic tests.', decision=False)
flag('F15','low','Oncology IV, terminal competency 1','50',
 'Statement 1 sits in a separate text box from statements 2–3.',
 'Captured from the text box and placed first.', decision=False)
flag('F16','medium','Category assignments inferred from empty category cells','19, 36, 38, 43',
 'Some rows have an empty (not merged) category cell, e.g. "Multidrug-resistant infections" under "Emerging and re-emerging infections" and "Gonococcal and Non-Gonococcal Urethritis…" under "HIV and other Sexually Transmitted Infections".',
 'Assigned to the category above and marked "category inferred" so the reviewer can confirm each one.')
flag('F17','low','Spelling in source wording','various',
 'Printed spellings kept: Pruritius, echthyma, Handy hygiene, Myelofribrosis, polydypsia, pancres, arrythmias, Creatinine-Kinases, NUTRIONAL, RHEUMATOLGY.',
 'Source wording preserved; corrected spellings added as search aliases only.', decision=False)
flag('F18','low','Infectious Diseases II, Emerging and re-emerging infections','38',
 'Text reads "Avian Influenza (H1N1)"; avian influenza is usually H5N1/H7N9, while H1N1 is the 2009 pandemic strain.',
 'Preserved as printed. Raise with the PCP RTP Committee if a correction is wanted.', decision=False)
flag('F19','medium','Shared targets with multiple listed entities','many',
 'Many rows list several conditions against one number (e.g., Pulmonology "Pneumonia, Tuberculosis (pulmonary), Pulmonary Abscess" = 30).',
 'Each such row is one target group. Members were split out only to make them selectable; a resident encounter counts at most once per group however many members it matches. Splits are marked "derived" for review.')
flag('F20','high','Same condition in more than one target','see cross-listing table',
 'Some conditions appear in more than one target, within a domain (e.g., Tetanus in ID diseases and ID emergencies) or across domains (e.g., Dyslipidemia in Cardiology, Endocrinology and Clinical Nutrition).',
 'Proposed rule: one verified encounter may count toward each distinct target it is linked to and verified for (spec §10). The department must confirm this, or limit credit to one domain per encounter.')

# cross-listing: identical item names in different groups
def key(n):
    n = unicodedata.normalize('NFKD', n).lower()
    n = re.sub(r'\(.*?\)', '', n); n = re.sub(r'[^a-z0-9 ]', ' ', n)
    return re.sub(r'\s+', ' ', n).strip()
occ = defaultdict(list)
for d in domains:
    for s in d['sections']:
        for t in s['tables']:
            for g in t['groups']:
                for it in g['items']:
                    occ[key(it['name'])].append((d['name'], s['code'], g['code'], it['name'], g['recommended_minimum'], t['kind']))
cross = {k: v for k, v in occ.items() if len({x[2] for x in v}) > 1 and k}

dataset = {'curriculum':{'code':'PCP-ANNEX-A-2026','title':'Annex A: Terminal Competencies and Specific Content for General Internal Medicine Residency Training',
  'publisher':'Philippine College of Physicians, Committee on Residency Training Program','copyright':'Copyright © 2026',
  'source_file':'Annex-A-Terminal-Competencies-2026-1.pdf','source_pages':64,
  'target_column_heading':'Recommended Minimum Number of Cases Encountered (YL I, II, III)',
  'status':'extracted_pending_verification'},
  'domains':domains,'flags':FLAGS,
  'cross_listings':[{'normalized':k,'occurrences':[{'domain':a,'section':b,'group':c,'name':n,'target':tv,'table_kind':tk} for a,b,c,n,tv,tk in v]} for k,v in sorted(cross.items())]}
json.dump(dataset, open(f'{outdir}/annex_a_2026.json','w'), indent=1, ensure_ascii=False)

# flat CSV: one row per selectable item
with open(f'{outdir}/annex_a_2026_items.csv','w',newline='',encoding='utf-8') as f:
    w = csv.writer(f)
    w.writerow(['item_code','domain','section_code','section_title','table','table_kind','logging_channel','category','category_inferred',
                'group_code','group_source_text','target_kind','recommended_minimum','group_member_count','members_derived',
                'item_ordinal','item_name','search_aliases','note','source_pages','source_row_ref'])
    for d in domains:
        for s in d['sections']:
            for t in s['tables']:
                for g in t['groups']:
                    for it in g['items']:
                        w.writerow([it['code'],d['name'],s['code'],s['printed_title'] or '',t['label'] or '',t['kind'],t['logging_channel'],
                                    g['category'] or '','yes' if g['category_inferred'] else '',g['code'],g['source_text'],g['target_kind'],
                                    g['recommended_minimum'] if g['recommended_minimum'] is not None else '',len(g['items']),
                                    'yes' if g['members_derived'] else '',it['ordinal'],it['name'],'; '.join(it['aliases']),it['note'] or '',
                                    ', '.join(map(str,g['source_pages'])),g['source_row_ref']])
with open(f'{outdir}/annex_a_2026_flags.csv','w',newline='',encoding='utf-8') as f:
    w = csv.DictWriter(f, fieldnames=list(FLAGS[0].keys())); w.writeheader(); w.writerows(FLAGS)

# summary
tot_g = tot_i = 0
print(f"{'domain':28} sec grp num  N/A blank items sum_min")
for d in domains:
    gs = [g for s in d['sections'] for t in s['tables'] for g in t['groups']]
    its = sum(len(g['items']) for g in gs)
    num = [g for g in gs if g['target_kind']=='numeric']
    print(f"{d['name']:28} {len(d['sections']):3} {len(gs):3} {len(num):3} {sum(g['target_kind']=='not_applicable' for g in gs):4} {sum(g['target_kind']=='blank_in_source' for g in gs):5} {its:5} {sum(g['recommended_minimum'] for g in num):7}")
    tot_g += len(gs); tot_i += its
print('groups', tot_g, 'items', tot_i, 'cross-listed names', len(cross))
