#!/usr/bin/env python3
"""Fetch each employer's own logo/favicon from its site and self-host it under assets/logos/."""
import json, os, re, subprocess, sys, urllib.parse

ROOT = '/downloads/fibeitak'
OUT = os.path.join(ROOT, 'assets/logos')
os.makedirs(OUT, exist_ok=True)

companies = json.load(open(os.path.join(ROOT, 'data/companies.json'), encoding='utf-8'))

def slugify(name):
    s = re.sub(r'[^a-z0-9]+', '-', name.lower()).strip('-')
    return s or 'company'

def curl(url, binary=False, timeout=20):
    try:
        r = subprocess.run(['curl', '-sL', '--max-time', str(timeout),
                            '-A', 'Mozilla/5.0 (compatible; RemotikBot/1.0)',
                            url], capture_output=True, timeout=timeout + 5)
        if r.returncode != 0 or not r.stdout:
            return None
        return r.stdout
    except Exception:
        return None

def candidate_urls(base):
    """Ordered candidates: declared icons first, then common paths."""
    cands = []
    html = curl(base)
    if html:
        text = html.decode('utf-8', 'ignore')
        for m in re.finditer(r'<link[^>]+rel=["\']([^"\']*icon[^"\']*)["\'][^>]*>', text, re.I):
            tag = m.group(0)
            href = re.search(r'href=["\']([^"\']+)["\']', tag)
            if not href:
                continue
            rel = m.group(1).lower()
            url = urllib.parse.urljoin(base + '/', href.group(1))
            size = re.search(r'sizes=["\'](\d+)', tag)
            score = 0
            if 'apple-touch' in rel: score = 3
            elif size and int(size.group(1)) >= 180: score = 3
            elif 'icon' in rel: score = 2
            cands.append((score, url))
        for m in re.finditer(r'<meta[^>]+property=["\']og:image["\'][^>]+content=["\']([^"\']+)["\']', text, re.I):
            cands.append((1, urllib.parse.urljoin(base + '/', m.group(1))))
    cands.sort(key=lambda x: -x[0])
    urls = [u for _, u in cands]
    for p in ['/apple-touch-icon.png', '/apple-touch-icon-precomposed.png', '/favicon.ico', '/favicon.png']:
        urls.append(base.rstrip('/') + p)
    return urls

results = {}
for name, info in companies.items():
    base = (info or {}).get('url')
    if not base:
        continue
    slug = slugify(name)
    dest = os.path.join(OUT, slug + '.png')
    if os.path.exists(dest):
        results[name] = f'/assets/logos/{slug}.png'
        continue
    got = False
    for url in candidate_urls(base)[:8]:
        data = curl(url)
        if not data or len(data) < 200:
            continue
        tmp = f'/tmp/logo-{slug}.bin'
        open(tmp, 'wb').write(data)
        fmt = None
        if data[:8] == b'\x89PNG\r\n\x1a\n': fmt = 'png'
        elif data[:3] == b'GIF': fmt = 'gif'
        elif data[:2] == b'\xff\xd8': fmt = 'jpeg'
        elif data[:4] == b'\x00\x00\x01\x00': fmt = 'ico'
        elif b'<svg' in data[:2000] or b'<?xml' in data[:200]: fmt = 'svg'
        elif data[:4] == b'RIFF' and data[8:12] == b'WEBP': fmt = 'webp'
        if not fmt:
            continue
        conv = subprocess.run(['magick', f'{fmt}:{tmp}', '-background', 'none', '-alpha', 'on',
                               '-resize', '96x96', '-gravity', 'center', '-extent', '96x96',
                               dest], capture_output=True)
        if conv.returncode == 0 and os.path.exists(dest) and os.path.getsize(dest) > 400:
            stat = subprocess.run(['magick', 'identify', '-format', '%[fx:standard_deviation]', dest],
                                  capture_output=True, text=True)
            try:
                sd = float(stat.stdout.strip() or 0)
            except ValueError:
                sd = 0
            if sd > 0.02:
                results[name] = f'/assets/logos/{slug}.png'
                got = True
                break
            os.remove(dest)
    print(('OK   ' if got else 'MISS '), name, base, results.get(name, ''), flush=True)

json.dump(results, open(os.path.join(ROOT, 'data/logos.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
print(f'\n{len(results)}/{len(companies)} logos')
