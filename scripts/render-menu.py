"""Render the shared static booking menu and nav from the shipped menu.js."""
from pathlib import Path
import json, re
from html import escape as esc
from urllib.parse import urlencode
root = Path(__file__).resolve().parents[1]
menu = json.loads((root/'menu.js').read_text().split('window.MENU = ',1)[1].strip().rstrip(';'))
pay = menu['pay']
def offer(t):
    key = t['id']
    name, detail = t['name'].split(' · ')[-1], t['what']
    if key == 'crisis':
        name, detail = 'three questions this week', 'three deep dives in one week for three different questions.'
    listing = pay['etsy'].get(key)
    venmo = 'https://venmo.com/' + pay['venmo'] + '?' + urlencode(dict(txn='pay', amount=t['price'],note='cassette'))
    extras = '<small>'+esc(t['addons'])+'</small>' if t.get('addons') else ''
    return f"""<article class="offer" id="offer-{key}">
      <h3>{esc(name)}</h3><p>{esc(detail)}</p>{extras}
      <div class="actions"><a class="hot" href="{esc(venmo)}" target="_blank" rel="noopener noreferrer">venmo ${t['price']} ↗</a>
      <a href="{esc(listing or pay['shop'])}" target="_blank" rel="noopener noreferrer">{'etsy listing' if listing else 'etsy shop'} ↗</a></div>
    </article>"""
items = {t['id']:offer(t) for t in menu['tiers'] + menu['bundles']}
featured = '\n'.join(items.pop(k) for k in ['t1','t2','newclient','t3'])
offers = featured + '<details><summary>more bundles</summary>' + '\n'.join(items.values()) + '</details>'
pages = {'index.html':'today','archive.html':'archive','samples.html':'samples','chart/':'chart','beat/':'beat','about.html':'about'}
for page in pages:
    prefix = '../' if page.endswith('/') else ''
    path = root/(page + ('index.html' if prefix else ''))
    source = path.read_text()
    links = []
    for url, title in pages.items():
        active = ' class="active" aria-current="page"' if url == page else ''
        links.append(f'<a href="{prefix}{url}"{active}>{title}</a>')
    links.append(f'<a class="nav-book" href="{prefix}about.html#book">venmo / etsy</a>')
    source = re.sub(r'(<nav class="tui-nav".*?>).*?</nav>',lambda m:m[1]+'\n    '+'\n    '.join(links)+'\n  </nav>',source,count=1,flags=re.S)
    if page == 'about.html':
        start,end = '<!-- offers -->','<!-- /offers -->'
        source = source.split(start)[0]+start+'\n'+offers+'\n'+end+source.split(end)[1]
    path.write_text(source)
