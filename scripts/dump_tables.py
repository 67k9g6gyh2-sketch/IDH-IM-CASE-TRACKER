import pdfplumber, sys, json
pdf=pdfplumber.open(sys.argv[1])
out=[]
for pn in range(8,62):
    p=pdf.pages[pn-1]
    tables=p.find_tables()
    for ti,t in enumerate(tables):
        rows=t.extract()
        out.append({'page':pn,'table':ti,'bbox':t.bbox,'rows':rows})
json.dump(out,open(sys.argv[2],'w'),indent=0)
for o in out:
    print(f"=== p{o['page']} t{o['table']}")
    for r in o['rows']:
        print(' | '.join('·' if c is None else repr(c.replace('\n',' ')) for c in r))
