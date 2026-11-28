# ShelfCast

One product photo in, one marketplace-ready file per shop out — Amazon, Walmart,
Etsy, eBay, Shopify, TikTok Shop and Google Shopping — downloaded as a single ZIP.
Everything runs in the browser tab: no upload, no account, no tracking, no CDN,
no image models.

Live path (once a repo exists): `https://lkj-droid.github.io/shelfcast/`

## Files

| File | Purpose |
| --- | --- |
| `index.html` | The tool, the size table, the process explanation, the FAQ, SoftwareApplication + FAQPage JSON-LD |
| `app.js` | Everything: audit, trim/fit/pad/crop, JPEG encoding under a cap, downloads, a hand-rolled ZIP writer |
| `styles.css` | Two themes (dark default, light), responsive down to 390 px, no web fonts |
| `about.html`, `privacy.html`, `terms.html` | The static pages the tool's claims depend on |
| `robots.txt`, `sitemap.xml`, `favicon.svg`, `og-cover.png` | Crawling and social cards |
| `verify_bluetool.py` | End-to-end harness: 129 checks in headless Chromium |
| `preview-desktop.png`, `preview-mobile.png`, `preview-results.png` | Local previews — keep them out of the deploy repo |

Only the first nine files are meant to be published.

## Verify

```bash
LD_LIBRARY_PATH=/workspace/.local/sysroot/usr/lib/x86_64-linux-gnu:/workspace/.local/sysroot/lib/x86_64-linux-gnu \
python3 bluetool/verify_bluetool.py
```

The harness serves this folder on `127.0.0.1:8947`, builds its own product-photo
fixtures (one white-background 4:3 JPEG carrying EXIF/GPS, one photo on a grey
backdrop, one 500 px transparent PNG), and asserts:

* every marketplace's file is written at its exact pixel size, under its KB cap,
  with no EXIF, the product trimmed, centred and filling the frame;
* pure-white padding where the marketplace demands it, sampled-edge padding when
  you ask for it, transparency flattened onto the pad rather than black;
* each file's four upload checks measure the file ShelfCast just wrote, and the fix
  for a flagged one is printed under the file (not left in a hover tooltip), including
  at a 390 px phone width;
* the ZIP has one folder per marketplace and valid CRCs;
* changing a control invalidates stale output instead of silently showing it;
* no request leaves the page's origin, no console or page errors, no failed requests;
* FAQ screen text and FAQPage JSON-LD agree, all seven rule sources are external;
* the 390 px layout has no horizontal scroll, 32 px+ tap targets, a stacked size
  table, and completes the whole flow.

It also refreshes `preview-desktop.png`, `preview-results.png` and `preview-mobile.png`.
Set `FONTCONFIG_FILE=/workspace/.fontconfig/fonts.conf` to render previews with Inter.

## Changing the marketplace rules

Two places, deliberately:

1. `index.html` — the visible table (`#rules`), including the source link and the
   "checked" date.
2. `app.js` — the `CHANNELS` array at the top: `target` (px), `min`, `max`, `capKB`,
   `fill` (share of the frame the product should span), `white` (force a pure-white
   pad) and `rule` (the one-line summary under each result group).

Then update `lastmod` in `sitemap.xml` and re-run the harness. If a marketplace
changes a number, change the date in the table too — the page promises it.

## Deploying

Static hosting only; nothing to build.

```bash
cd deploy-shelfcast
git add -A && git commit -m "ShelfCast: multi-marketplace product image prep"
git remote add origin https://github.com/lkj-droid/shelfcast.git
git push -u origin main
# then: Settings → Pages → Deploy from branch → main → / (root)
```

`canonical`, `og:url` and `sitemap.xml` already point at
`https://lkj-droid.github.io/shelfcast/`. If the repo is named differently, update
those three places and `robots.txt`.
