"""Rebuild the two 100-record demo collections from traceable public datasets.

Existing reviewed records stay intact. Imported prices are historical demo
values; imported specifications are described as dataset values, not verified
offers. Laptop reference photos are explicitly marked illustrative.
"""
import ast
import csv
import io
import json
import re
import urllib.request
from collections import deque
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
LAPTOP_SOURCE = 'https://raw.githubusercontent.com/alexeygrigorev/datasets/master/laptops.csv'
PHONE_SOURCE = 'https://raw.githubusercontent.com/foykes/gsm-arena-dataset/master/gsm_arena_full_dataset.csv'


def download(url):
    request = urllib.request.Request(url, headers={'User-Agent': 'Mavora demo catalog importer'})
    with urllib.request.urlopen(request, timeout=25) as response:
        return response.read()


def records(url):
    return list(csv.DictReader(io.StringIO(download(url).decode('utf8'))))


def clean(value):
    if value.startswith(("b'", 'b"')):
        try:
            return ast.literal_eval(value).decode('utf8')
        except (ValueError, SyntaxError, UnicodeError):
            return value
    return value.strip()


def slug(value):
    return re.sub(r'[^a-z0-9]+', '-', value.lower()).strip('-')


def jpeg_size(content):
    offset = 2
    while offset < len(content):
        if content[offset] != 255:
            offset += 1
            continue
        marker = content[offset + 1]
        offset += 2
        if marker in (0xD8, 0xD9):
            continue
        length = int.from_bytes(content[offset:offset + 2], 'big')
        if marker in (0xC0, 0xC1, 0xC2):
            height = int.from_bytes(content[offset + 3:offset + 5], 'big')
            width = int.from_bytes(content[offset + 5:offset + 7], 'big')
            return width, height
        offset += length
    raise ValueError('JPEG dimensions unavailable')


def balanced(rows, key):
    groups = {}
    for row in rows:
        groups.setdefault(key(row), deque()).append(row)
    while any(groups.values()):
        for group in groups.values():
            if group:
                yield group.popleft()


def main():
    catalog_path = ROOT / 'src/data/products.json'
    products = [p for p in json.loads(catalog_path.read_text('utf8')) if p['id'] < 2000]
    known = {p['slug'] for p in products}
    imported = []
    laptop_rows = records(LAPTOP_SOURCE)
    for row in balanced(laptop_rows, lambda row: row['Brand']):
        if row['Status'] != 'New':
            continue
        brand = row['Brand']
        # Keep the manufacturer model/configuration identifier, without a long spec suffix.
        name = re.split(r'\s+(?:Intel|AMD|Apple M[123]|M[123]\s|Snapdragon)', row['Laptop'], maxsplit=1)[0]
        name = re.sub(r'^' + re.escape(brand) + r'\s+', '', name, flags=re.I).strip()
        product_slug = slug(f'{brand} {name}')
        if product_slug in known:
            continue
        known.add(product_slug)
        reference = next((p for p in products if p['category'] == 'laptops' and p['brand'].lower() == brand.lower()), products[4])
        image = dict(reference['images'][reference.get('coverIndex', 0)])
        image['alt'] = f'Illustrative laptop reference; not a photo of {brand} {name}'
        product = dict(
            id=2000 + sum(p['category'] == 'laptops' for p in imported),
            category='laptops', slug=product_slug, brand=brand, name=name,
            description=f"The {brand} {name} is listed with {row['CPU']}, {row['RAM']} GB of memory and {row['Storage']} GB of {row['Storage type']} storage. These are historical dataset details; confirm the exact configuration with its manufacturer.",
            priceAmount=round(float(row['Final Price']), 2), source=LAPTOP_SOURCE,
            priceSource='Historical public dataset value; demonstration only',
            currency=None, status='demo', retrievedAt='2026-12-07', verifiedAt=None,
            specs={k: None for k in ['Processor', 'Graphics', 'Memory', 'Storage', 'Display', 'Weight', 'Operating system']},
            images=[image], illustrativeImage=True,
        )
        imported.append(product)
        if sum(p['category'] == 'laptops' for p in products + imported) == 100:
            break

    phone_rows = [{k: clean(v or '') for k, v in row.items()} for row in records(PHONE_SOURCE)]
    wanted = {'apple', 'samsung', 'xiaomi', 'oneplus', 'google', 'sony', 'nokia', 'motorola', 'oppo', 'realme', 'huawei', 'honor'}
    phone_rows = [row for row in phone_rows if row['Brand'].lower() in wanted
                  and re.search(r'201[89]|202[01]', row['Announced'])
                  and not re.search(r'ipad|\bpad\b|tab|watch', row['Model Name'], re.I)
                  and ('Android' in row['OS'] or 'iOS' in row['OS'])]
    for row in balanced(phone_rows, lambda row: row['Brand']):
        brand = {'oppo': 'Oppo', 'oneplus': 'OnePlus'}.get(row['Brand'].lower(), row['Brand'].title())
        name = re.sub(r'^' + re.escape(brand) + r'\s+', '', row['Model Name'], flags=re.I)
        product_slug = slug(f'{brand} {name}')
        if product_slug in known:
            continue
        known.add(product_slug)
        price = re.search(r'\d+(?:\.\d+)?', row['Price'].replace(',', ''))
        product = dict(
            id=3000 + sum(p['category'] == 'mobile-phones' for p in imported),
            category='mobile-phones', slug=product_slug, brand=brand, name=name,
            description=f"The {brand} {name} appears in the historical phone dataset with {row['Chipset'] or 'an unspecified chipset'} and {row['Internal'] or 'unspecified storage'}. Check the model year, regional configuration and current software support before choosing.",
            priceAmount=float(price.group()) if price else 499.0,
            source=PHONE_SOURCE, priceSource='Historical dataset or illustrative demo value',
            currency=None, status='demo', retrievedAt='2026-12-07', verifiedAt=None,
            specs={k: None for k in ['Processor', 'Memory', 'Storage', 'Display', 'Rear camera', 'Battery', 'Operating system']},
            imageSource=row['Model Image'],
        )
        imported.append(product)
        if sum(p['category'] == 'mobile-phones' for p in products + imported) == 100:
            break

    def phone_image(product):
        url = product.pop('imageSource')
        try:
            content = download(url)
            if not content.startswith(b'\xff\xd8'):
                raise ValueError('Expected JPEG')
            src = f"/images/mobile-phones/{product['id']}-1.jpg"
            (ROOT / 'public' / src.lstrip('/')).write_bytes(content)
            width, height = jpeg_size(content)
            product['images'] = [dict(src=src, width=width, height=height,
                                      alt=f"{product['brand']} {product['name']}", source=url, credit='GSMArena via public dataset')]
        except Exception as error:
            reference = next(p for p in products if p['category'] == 'mobile-phones')
            image = dict(reference['images'][0])
            image['alt'] = f"Illustrative phone reference; not a photo of {product['brand']} {product['name']}"
            product['images'] = [image]
            product['illustrativeImage'] = True
            print(f"Image unavailable for {product['name']}: {type(error).__name__}")

    with ThreadPoolExecutor(max_workers=8) as executor:
        list(executor.map(phone_image, [p for p in imported if p['category'] == 'mobile-phones']))
    products += imported
    for category in ['laptops', 'mobile-phones']:
        assert sum(p['category'] == category for p in products) == 100
    catalog_path.write_text(json.dumps(products, ensure_ascii=False, indent=2) + '\n', 'utf8')
    (ROOT / 'public/images/provenance.json').write_text(json.dumps([image for p in products for image in p['images']], ensure_ascii=False, indent=2) + '\n', 'utf8')
    print(f"Saved {len(products)} products with unique model identifiers and source links.")


if __name__ == '__main__':
    main()
