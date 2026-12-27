"""Inject SEO head tags + related-post cards into every post, and write sitemap.xml, robots.txt, feed.xml.
Idempotent: re-run after adding a post to data/posts.json. Usage: python3 scripts/build_seo.py"""
import json, re, html, os, datetime
R = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
D = json.load(open(f'{R}/data/posts.json'))
SITE, NAME = D['site'], D['name']
P = {p['slug']: p for p in D['posts']}
esc = lambda s: html.escape(s, quote=True)

def block(s, tag, new, anchor_before):
    a, b = f'<!--{tag}:start-->', f'<!--{tag}:end-->'
    new = f'{a}\n{new}\n{b}'
    if a in s:
        return re.sub(re.escape(a) + '.*?' + re.escape(b), lambda m: new, s, flags=re.S)
    i = s.index(anchor_before)
    return s[:i] + new + '\n' + s[i:]

def desc_of(s):
    return re.search(r'<meta name="description" content="([^"]*)"', s).group(1)

for p in D['posts']:
    f = f"{R}/posts/{p['slug']}/index.html"; s = open(f).read()
    url = f"{SITE}/posts/{p['slug']}/"; img = f"{SITE}/assets/og/{p['slug']}.png"
    title = f"{p['title']} | {NAME}"
    s = re.sub(r'<title>.*?</title>', f'<title>{esc(title)}</title>', s, count=1)
    d = desc_of(s)
    ld = {"@context": "https://schema.org", "@type": "Article", "headline": p['title'], "description": html.unescape(d),
          "image": img, "datePublished": p['date'], "dateModified": p['date'], "inLanguage": "ko",
          "author": {"@type": "Organization", "name": f"{NAME} · 공인회계사", "url": SITE + "/"},
          "publisher": {"@type": "Organization", "name": NAME, "url": SITE + "/"},
          "mainEntityOfPage": url, "about": p['company']}
    head = '\n'.join([
        f'<link rel="canonical" href="{url}">',
        f'<link rel="alternate" type="application/rss+xml" title="{NAME}" href="{SITE}/feed.xml">',
        '<meta property="og:type" content="article">', f'<meta property="og:site_name" content="{NAME}">',
        f'<meta property="og:title" content="{esc(p["display"])}">', f'<meta property="og:description" content="{d}">',
        f'<meta property="og:url" content="{url}">', f'<meta property="og:image" content="{img}">',
        '<meta property="og:image:width" content="1200">', '<meta property="og:image:height" content="630">',
        '<meta property="og:locale" content="ko_KR">', f'<meta property="article:published_time" content="{p["date"]}">',
        '<meta name="twitter:card" content="summary_large_image">',
        f'<script type="application/ld+json">{json.dumps(ld, ensure_ascii=False)}</script>'])
    s = block(s, 'seo', head, '</head>')
    cards = ''.join(
        f'<a href="../{q}/"><span>기업 해부 · {esc(P[q]["tag"])}</span><b>{esc(P[q]["display"])}</b><small>{esc(P[q]["sub"])}</small><i>읽기 →</i></a>'
        for q in p['related'])
    latest = next(q for q in D['posts'] if q['slug'] != p['slug'] and q['slug'] not in p['related'])
    rel = (f'<nav class="related" aria-label="다음에 읽을 글"><div class="in"><span class="k">다음에 읽을 글</span>'
           f'<div class="cards">{cards}</div>'
           f'<p class="more"><a href="../{latest["slug"]}/">{esc(latest["company"])} 글도 있어요 →</a> · <a href="../../#posts">전체 글 보기</a></p></div></nav>')
    s = block(s, 'related', rel, '<footer')
    open(f, 'w').write(s)

# home
f = f'{R}/index.html'; s = open(f).read(); d = desc_of(s)
ld = {"@context": "https://schema.org", "@type": "WebSite", "name": NAME, "url": SITE + "/", "inLanguage": "ko", "description": html.unescape(d)}
head = '\n'.join([
    f'<link rel="canonical" href="{SITE}/">', f'<link rel="alternate" type="application/rss+xml" title="{NAME}" href="{SITE}/feed.xml">',
    '<meta property="og:type" content="website">', f'<meta property="og:site_name" content="{NAME}">',
    f'<meta property="og:title" content="{NAME} · 회계사가 말아주는 기업 분석">', f'<meta property="og:description" content="{d}">',
    f'<meta property="og:url" content="{SITE}/">', f'<meta property="og:image" content="{SITE}/assets/og/home.png">',
    '<meta property="og:image:width" content="1200">', '<meta property="og:image:height" content="630">',
    '<meta property="og:locale" content="ko_KR">', '<meta name="twitter:card" content="summary_large_image">',
    f'<script type="application/ld+json">{json.dumps(ld, ensure_ascii=False)}</script>'])
open(f, 'w').write(block(s, 'seo', head, '</head>'))

# sitemap, robots, feed
last = max(p['date'] for p in D['posts'])
urls = [(SITE + '/', last, '1.0'), (SITE + '/life/', '2026-12-11', '0.5')] + [(f"{SITE}/posts/{p['slug']}/", p['date'], '0.8') for p in D['posts']]
open(f'{R}/sitemap.xml', 'w').write('<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
    ''.join(f'  <url><loc>{u}</loc><lastmod>{m}</lastmod><priority>{pr}</priority></url>\n' for u, m, pr in urls) + '</urlset>\n')
open(f'{R}/robots.txt', 'w').write(f'User-agent: *\nAllow: /\n\nSitemap: {SITE}/sitemap.xml\n')
rfc = lambda d: datetime.datetime.strptime(d, '%Y-%m-%d').replace(hour=9).strftime('%a, %d %b %Y %H:%M:%S +0900')
items = ''
for p in D['posts']:
    s = open(f"{R}/posts/{p['slug']}/index.html").read(); u = f"{SITE}/posts/{p['slug']}/"
    items += (f'  <item><title>{esc(p["display"])}</title><link>{u}</link><guid>{u}</guid><pubDate>{rfc(p["date"])}</pubDate>'
              f'<category>{esc(p["tag"])}</category><description>{desc_of(s)}</description></item>\n')
open(f'{R}/feed.xml', 'w').write('<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0"><channel>\n'
    f'  <title>{NAME}</title><link>{SITE}/</link><description>순이익 너머를 읽는 회계사의 기업 분석</description><language>ko</language>\n'
    f'  <lastBuildDate>{rfc(last)}</lastBuildDate>\n{items}</channel></rss>\n')
print('ok', len(D['posts']))
