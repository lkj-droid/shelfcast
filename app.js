/* ShelfCast — one product photo in, one marketplace-ready file per shop out.
   No dependencies, no network calls, no uploads: Canvas + a hand-rolled ZIP writer. */

(function () {
  'use strict';

  /* ------------------------------------------------------------- marketplace data
     Each entry mirrors the published main-image guidance in the on-page table.
     `fill` is the share of the square the product should span after Trim & fit;
     `white` forces a pure-white pad because the marketplace asks for one. */

  var CHANNELS = [
    {
      id: 'amazon', name: 'Amazon', color: 'd1', target: 2000, min: 1000, max: 10000,
      capKB: 10240, fill: 0.88, white: true,
      rule: 'pure white \u00B7 product fills 85%'
    },
    {
      id: 'walmart', name: 'Walmart', color: 'd5', target: 2200, min: 1500, max: 2200,
      capKB: 5120, fill: 0.88, white: true,
      rule: 'seamless white \u00B7 5 MB or less'
    },
    {
      id: 'etsy', name: 'Etsy', color: 'd3', target: 2000, min: 635, max: 10000,
      capKB: 1024, fill: 0.9, white: false,
      rule: 'recommended \u00B7 about 1 MB'
    },
    {
      id: 'ebay', name: 'eBay', color: 'd4', target: 1600, min: 500, max: 10000,
      capKB: 12288, fill: 0.9, white: false,
      rule: '500 px minimum \u00B7 no added borders'
    },
    {
      id: 'shopify', name: 'Shopify', color: 'd6', target: 2048, min: 800, max: 5000,
      capKB: 20480, fill: 0.9, white: false,
      rule: 'square \u00B7 under 20 MB'
    },
    {
      id: 'tiktok', name: 'TikTok Shop', color: 'd7', target: 1080, min: 600, max: 10000,
      capKB: 5120, fill: 0.9, white: false,
      rule: '1:1 \u00B7 5 MB or less'
    },
    {
      id: 'google', name: 'Google Shopping', color: 'd2', target: 1500, min: 500, max: 10000,
      capKB: 16384, fill: 0.82, white: false,
      rule: 'recommended \u00B7 75-90% fill'
    }
  ];

  var CHAN_BY_ID = {};
  CHANNELS.forEach(function (ch) { CHAN_BY_ID[ch.id] = ch; });

  var MAX_FILES = 24;
  var DEFAULT_ON = ['amazon', 'walmart', 'etsy', 'ebay'];
  var ACCEPT = /^image\/(png|jpeg|webp|gif|bmp)$/;

  var state = {
    mode: 'fit',
    pad: 'white',
    selected: {},
    items: []      // { id, file, name, base, url, bitmap, audit, results: {chanId: {blob,url,w,h,kb,quality,scaled}} }
  };
  var uid = 0;
  var toastTimer = null;

  /* ---------------------------------------------------------------- utilities	 */

  function $(sel, root) { return (root || document).querySelector(sel); }
  function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }

  function pct(n) { return Math.round(n * 100) + '%'; }

  function formatKB(kb) {
    if (kb >= 1024) return (kb / 1024).toFixed(kb >= 10240 ? 0 : 1) + ' MB';
    return Math.max(1, Math.round(kb)) + ' KB';
  }

  function hex(rgb) {
    return '#' + rgb.map(function (v) {
      var s = Math.max(0, Math.min(255, Math.round(v))).toString(16);
      return s.length === 1 ? '0' + s : s;
    }).join('');
  }

  function baseName(name) {
    var n = String(name || 'photo');
    n = n.replace(/\.[^.]+$/, '');
    n = n.replace(/[^\w\-. ]+/g, '').trim().replace(/\s+/g, '-');
    return n || 'photo';
  }

  function announce(text) { $('#live').textContent = text; }

  function toast(message, isError) {
    var el = $('#toast');
    el.textContent = message;
    el.classList.toggle('is-error', !!isError);
    el.classList.add('is-visible');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.remove('is-visible'); }, isError ? 5200 : 3400);
  }

  function nextFrame() {
    return new Promise(function (resolve) { setTimeout(resolve, 0); });
  }

  /* ------------------------------------------------------------------ theme */

  function initTheme() {
    var btn = $('#themeBtn');
    function sync() {
      var light = document.documentElement.getAttribute('data-theme') === 'light';
      btn.setAttribute('aria-pressed', light ? 'true' : 'false');
      btn.setAttribute('aria-label', light ? 'Switch to dark theme' : 'Switch to light theme');
    }
    btn.addEventListener('click', function () {
      var next = document.documentElement.getAttribute('data-theme') === 'light' ? 'dark' : 'light';
      document.documentElement.setAttribute('data-theme', next);
      try { localStorage.setItem('shelfcast-theme', next); } catch (e) { /* fine */ }
      sync();
    });
    sync();
  }

  /* ------------------------------------------------------------ channel chips */

  function buildChips() {
    var wrap = $('#channels');
    wrap.innerHTML = '';
    CHANNELS.forEach(function (ch) {
      var label = document.createElement('label');
      label.className = 'chip';
      label.setAttribute('for', 'chan-' + ch.id);

      var box = document.createElement('input');
      box.type = 'checkbox';
      box.id = 'chan-' + ch.id;
      box.setAttribute('data-channel', ch.id);
      box.checked = DEFAULT_ON.indexOf(ch.id) !== -1;
      state.selected[ch.id] = box.checked;

      var dot = document.createElement('span');
      dot.className = 'dot ' + ch.color;
      dot.setAttribute('aria-hidden', 'true');

      var name = document.createElement('span');
      name.textContent = ch.name;

      var size = document.createElement('em');
      size.textContent = ch.target + '\u00B2';

      label.appendChild(box);
      label.appendChild(dot);
      label.appendChild(name);
      label.appendChild(size);
      wrap.appendChild(label);

      box.addEventListener('change', function () {
        state.selected[ch.id] = box.checked;
        syncChips();
        syncActions();
      });
    });
    syncChips();
  }

  function syncChips() {
    $$('.chip', $('#channels')).forEach(function (label) {
      var box = $('input', label);
      label.classList.toggle('is-on', !!box.checked);
    });
    var count = selectedChannels().length;
    var hint = $('#chanHint');
    if (count === 0) hint.textContent = 'Choose at least one marketplace.';
    else if (count === 1) hint.textContent = 'One marketplace selected — one file per photo.';
    else hint.textContent = count + ' marketplaces selected. Each photo gets ' + count + ' files.';
  }

  function selectedChannels() {
    return CHANNELS.filter(function (ch) { return state.selected[ch.id]; });
  }

  function setAll(on) {
    $$('.chip input', $('#channels')).forEach(function (box) {
      box.checked = on;
      state.selected[box.getAttribute('data-channel')] = on;
    });
    syncChips();
    syncActions();
  }

  /* --------------------------------------------------------------- file intake */

  function addFiles(list) {
    var incoming = Array.prototype.slice.call(list || []);
    if (!incoming.length) return;
    var room = MAX_FILES - state.items.length;
    if (room <= 0) {
      toast('That is the limit: ' + MAX_FILES + ' photos per pass. Prepare these first.', true);
      return;
    }
    var skipped = 0;
    incoming.slice(0, room).forEach(function (file) {
      if (!ACCEPT.test(file.type)) { skipped++; return; }
      var item = {
        id: ++uid,
        file: file,
        name: file.name || 'photo',
        base: baseName(file.name),
        url: URL.createObjectURL(file),
        bitmap: null,
        audit: null,
        results: {},
        error: null
      };
      state.items.push(item);
      decodeItem(item);
    });
    if (incoming.length > room) skipped += incoming.length - room;
    if (skipped) toast(skipped + ' file' + (skipped === 1 ? '' : 's') + ' skipped (format or ' + MAX_FILES + '-photo limit).', true);
    renderQueue();
    syncActions();
  }

  function decodeItem(item) {
    createImageBitmap(item.file).then(function (bitmap) {
      item.bitmap = bitmap;
      item.audit = auditBitmap(bitmap);
      renderQueue();
      syncActions();
    }).catch(function (err) {
      item.error = 'This file could not be decoded.';
      renderQueue();
      syncActions();
      announce('One file could not be read.');
    });
  }

  /* ------------------------------------------------------------------- audit */

  function auditBitmap(bitmap) {
    var sw = bitmap.width, sh = bitmap.height;
    var scale = Math.min(1, 480 / Math.max(sw, sh));
    var w = Math.max(1, Math.round(sw * scale));
    var h = Math.max(1, Math.round(sh * scale));

    var c = document.createElement('canvas');
    c.width = w; c.height = h;
    var ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(bitmap, 0, 0, w, h);
    var data;
    try {
      data = ctx.getImageData(0, 0, w, h).data;
    } catch (e) {
      return { w: sw, h: sh, edge: [255, 255, 255], edgeHex: '#ffffff', whiteDist: 0, fill: null, box: null };
    }

    /* modal colour along the border, quantised so JPEG noise cannot split it */
    var band = Math.max(1, Math.round(Math.min(w, h) * 0.02));
    var hist = {};
    function addPixel(x, y) {
      var i = (y * w + x) * 4;
      if (data[i + 3] < 16) return;
      var key = ((data[i] >> 3) << 10) | ((data[i + 1] >> 3) << 5) | (data[i + 2] >> 3);
      var slot = hist[key] || (hist[key] = { n: 0, r: 0, g: 0, b: 0 });
      slot.n++; slot.r += data[i]; slot.g += data[i + 1]; slot.b += data[i + 2];
    }
    for (var y = 0; y < band; y++) {
      for (var x = 0; x < w; x++) { addPixel(x, y); addPixel(x, h - 1 - y); }
    }
    for (var x2 = 0; x2 < band; x2++) {
      for (var y2 = band; y2 < h - band; y2++) { addPixel(x2, y2); addPixel(w - 1 - x2, y2); }
    }
    var best = null;
    Object.keys(hist).forEach(function (k) { if (!best || hist[k].n > hist[best].n) best = k; });
    var edge = best ? [hist[best].r / hist[best].n, hist[best].g / hist[best].n, hist[best].b / hist[best].n] : [255, 255, 255];
    var whiteDist = Math.max(Math.abs(255 - edge[0]), Math.abs(255 - edge[1]), Math.abs(255 - edge[2]));

    /* bounding box of everything that is not the border colour (or is opaque only) */
    var minX = w, minY = h, maxX = -1, maxY = -1;
    var productPixels = 0;
    for (var py = 0; py < h; py += 1) {
      for (var px = 0; px < w; px += 1) {
        var idx = (py * w + px) * 4;
        if (data[idx + 3] < 16) continue;
        var diff = Math.max(
          Math.abs(data[idx] - edge[0]),
          Math.abs(data[idx + 1] - edge[1]),
          Math.abs(data[idx + 2] - edge[2])
        );
        if (diff > 20) {
          productPixels++;
          if (px < minX) minX = px;
          if (px > maxX) maxX = px;
          if (py < minY) minY = py;
          if (py > maxY) maxY = py;
        }
      }
    }

    var box = null, fill = null, ink = null;
    if (maxX > minX && maxY > minY) {
      var bw = (maxX - minX + 1) / w;
      var bh = (maxY - minY + 1) / h;
      box = {
        x: (minX / w) * sw,
        y: (minY / h) * sh,
        w: bw * sw,
        h: bh * sh
      };
      fill = Math.max(bw, bh);
      ink = productPixels / (w * h);
    }

    return {
      w: sw, h: sh,
      edge: edge, edgeHex: hex(edge), whiteDist: whiteDist,
      fill: fill, ink: ink, box: box
    };
  }

  /* ---------------------------------------------------------------- rendering */

  function padColourFor(ch, audit) {
    if (ch.white) return '#ffffff';
    if (state.pad === 'edge' && audit && audit.edge) return hex(audit.edge);
    return '#ffffff';
  }

  function renderFor(item, ch) {
    var bitmap = item.bitmap;
    var audit = item.audit || {};
    var side = ch.target;
    var canvas = document.createElement('canvas');
    canvas.width = side;
    canvas.height = side;
    var ctx = canvas.getContext('2d');
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.fillStyle = padColourFor(ch, audit);
    ctx.fillRect(0, 0, side, side);

    var sw = bitmap.width, sh = bitmap.height;
    var scale, dx, dy;

    if (state.mode === 'crop') {
      scale = side / Math.min(sw, sh);
      dx = (side - sw * scale) / 2;
      dy = (side - sh * scale) / 2;
    } else if (state.mode === 'fit' && audit.box && audit.fill) {
      var box = audit.box;
      scale = (side * ch.fill) / Math.max(box.w, box.h);
      scale = Math.min(scale, 8);
      var cx = box.x + box.w / 2;
      var cy = box.y + box.h / 2;
      dx = side / 2 - cx * scale;
      dy = side / 2 - cy * scale;
    } else {
      scale = Math.min(side / sw, side / sh);
      dx = (side - sw * scale) / 2;
      dy = (side - sh * scale) / 2;
    }

    ctx.drawImage(bitmap, dx, dy, sw * scale, sh * scale);
    return { canvas: canvas, scale: scale, upscaled: scale > 1.001 };
  }

  function canvasToBlob(canvas, quality) {
    return new Promise(function (resolve, reject) {
      canvas.toBlob(function (blob) {
        if (blob) resolve(blob); else reject(new Error('encode failed'));
      }, 'image/jpeg', quality);
    });
  }

  function downscale(canvas, factor) {
    var w = Math.max(1, Math.round(canvas.width * factor));
    var h = Math.max(1, Math.round(canvas.height * factor));
    var c = document.createElement('canvas');
    c.width = w; c.height = h;
    var ctx = c.getContext('2d');
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(canvas, 0, 0, w, h);
    return c;
  }

  var QUALITIES = [0.92, 0.9, 0.86, 0.82, 0.78, 0.74, 0.7, 0.66, 0.62, 0.58, 0.54, 0.5];

  function encodeUnderCap(canvas, capKB) {
    var current = canvas;
    var capBytes = capKB * 1024;
    var attempt = 0;

    function round() {
      var i = 0;
      function step() {
        if (i >= QUALITIES.length) return null;
        var q = QUALITIES[i++];
        return canvasToBlob(current, q).then(function (blob) {
          if (blob.size <= capBytes) {
            return { blob: blob, quality: q, width: current.width, height: current.height };
          }
          return step();
        });
      }
      return Promise.resolve(step()).then(function (result) {
        if (result) return result;
        if (attempt >= 2) {
          return canvasToBlob(current, 0.5).then(function (blob) {
            return { blob: blob, quality: 0.5, width: current.width, height: current.height, overCap: true };
          });
        }
        attempt++;
        current = downscale(current, 0.88);
        return round();
      });
    }
    return round();
  }

  /* ------------------------------------------------------------------ preparing */

  function syncActions() {
    var ready = state.items.filter(function (i) { return i.bitmap; });
    var chans = selectedChannels();
    var btn = $('#prepBtn');
    var note = $('#actionsNote');
    var clear = $('#clearBtn');

    clear.disabled = state.items.length === 0;

    if (!state.items.length) {
      btn.disabled = true;
      btn.textContent = 'Prepare images';
      note.textContent = 'Add a photo to begin.';
      return;
    }
    if (!ready.length) {
      btn.disabled = true;
      btn.textContent = 'Reading photos\u2026';
      note.textContent = 'Decoding the files on your device.';
      return;
    }
    var total = ready.length * chans.length;
    btn.disabled = chans.length === 0 || total === 0;
    btn.textContent = 'Prepare ' + total + ' file' + (total === 1 ? '' : 's');
    note.textContent = ready.length + ' photo' + (ready.length === 1 ? '' : 's') +
      ' \u00D7 ' + chans.length + ' marketplace' + (chans.length === 1 ? '' : 's') +
      ' \u2014 nothing is uploaded.';
  }

  function prepareAll() {
    var ready = state.items.filter(function (i) { return i.bitmap; });
    var chans = selectedChannels();
    if (!ready.length || !chans.length) return;

    var btn = $('#prepBtn');
    btn.disabled = true;
    var original = btn.textContent;
    var jobs = [];
    ready.forEach(function (item) { chans.forEach(function (ch) { jobs.push({ item: item, ch: ch }); }); });

    var done = 0;
    $('#results').hidden = true;

    function step() {
      if (done >= jobs.length) return Promise.resolve();
      var job = jobs[done];
      btn.textContent = 'Preparing ' + (done + 1) + ' of ' + jobs.length + '\u2026';
      return Promise.resolve().then(function () {
        var rendered = renderFor(job.item, job.ch);
        return encodeUnderCap(rendered.canvas, job.ch.capKB).then(function (out) {
          if (job.item.results[job.ch.id] && job.item.results[job.ch.id].url) {
            URL.revokeObjectURL(job.item.results[job.ch.id].url);
          }
          job.item.results[job.ch.id] = {
            blob: out.blob,
            url: URL.createObjectURL(out.blob),
            width: out.width,
            height: out.height,
            kb: out.blob.size / 1024,
            quality: out.quality,
            upscaled: rendered.upscaled,
            overCap: !!out.overCap
          };
          done++;
          return nextFrame().then(step);
        });
      }).catch(function (err) {
        done++;
        job.item.results[job.ch.id] = { error: err && err.message ? err.message : 'encode failed' };
        return nextFrame().then(step);
      });
    }

    step().then(function () {
      btn.disabled = false;
      btn.textContent = original;
      renderResults();
      syncActions();
      announce('Files ready to download.');
    });
  }

  /* ------------------------------------------------------------------- queue UI */

  function renderQueue() {
    var list = $('#queueList');
    var wrap = $('#queue');
    list.innerHTML = '';
    if (!state.items.length) {
      wrap.hidden = true;
      return;
    }
    wrap.hidden = false;
    $('#queueTitle').textContent = state.items.length + ' photo' + (state.items.length === 1 ? '' : 's');

    var failed = state.items.filter(function (i) { return i.error; }).length;
    var smallTargets = 0;
    $('#queueNote').textContent = failed
      ? failed + ' file' + (failed === 1 ? '' : 's') + ' could not be read.'
      : 'Measured on your device. The fill figure is an estimate of the product against the border colour.';

    state.items.forEach(function (item) {
      var li = document.createElement('li');
      li.className = 'qcard';
      li.setAttribute('data-id', item.id);

      var thumb = document.createElement('div');
      thumb.className = 'qthumb';
      var img = document.createElement('img');
      img.alt = '';
      img.src = item.url;
      thumb.appendChild(img);

      var body = document.createElement('div');
      body.className = 'qbody';

      var name = document.createElement('div');
      name.className = 'qname';
      name.textContent = item.name;
      name.title = item.name;
      body.appendChild(name);

      var facts = document.createElement('div');
      facts.className = 'qfacts';

      if (item.error) {
        var err = document.createElement('span');
        err.className = 'pill bad';
        err.textContent = item.error;
        facts.appendChild(err);
      } else if (item.audit) {
        var a = item.audit;
        facts.appendChild(pill(a.w + ' \u00D7 ' + a.h + ' px'));
        facts.appendChild(pill(ratioText(a.w, a.h)));
        var edge = pill('edge ' + a.edgeHex);
        if (a.whiteDist > 12) edge.className = 'pill warn';
        facts.appendChild(edge);
        if (a.fill !== null && a.fill !== undefined) {
          var fillPill = pill('fill ' + pct(a.fill));
          fillPill.className = 'pill ' + (a.fill >= 0.85 ? 'good' : (a.fill >= 0.7 ? '' : 'warn'));
          facts.appendChild(fillPill);
        }
        if (a.whiteDist > 12) {
          var bgNote = document.createElement('span');
          bgNote.className = 'pill warn';
          bgNote.textContent = 'not pure white';
          facts.appendChild(bgNote);
        }
        var targets = selectedChannels();
        var tooSmall = targets.filter(function (ch) { return Math.max(a.w, a.h) < ch.min; });
        if (tooSmall.length) {
          smallTargets++;
          var s = document.createElement('span');
          s.className = 'pill bad';
          s.textContent = 'under ' + tooSmall[0].name + ' minimum';
          facts.appendChild(s);
        }
      } else {
        facts.appendChild(pill('reading\u2026'));
      }
      body.appendChild(facts);

      var drop = document.createElement('button');
      drop.type = 'button';
      drop.className = 'qdrop';
      drop.setAttribute('aria-label', 'Remove ' + item.name);
      drop.textContent = '\u00D7';
      drop.addEventListener('click', function () { removeItem(item.id); });

      li.appendChild(thumb);
      li.appendChild(body);
      li.appendChild(drop);
      list.appendChild(li);
    });

    if (smallTargets) {
      $('#queueNote').textContent = smallTargets + ' photo' + (smallTargets === 1 ? ' is' : 's are') +
        ' smaller than a selected marketplace asks for — those files will be upscaled. Shoot or export larger if you can.';
    }
  }

  function pill(text) {
    var el = document.createElement('span');
    el.className = 'pill';
    el.textContent = text;
    return el;
  }

  function ratioText(w, h) {
    var g = gcd(w, h);
    var rw = w / g, rh = h / g;
    if (rw > 40 || rh > 40) return (w / h).toFixed(2) + ':1';
    return rw + ':' + rh;
  }

  function gcd(a, b) { return b ? gcd(b, a % b) : a; }

  function removeItem(id) {
    var idx = -1;
    state.items.forEach(function (item, i) { if (item.id === id) idx = i; });
    if (idx < 0) return;
    var item = state.items[idx];
    if (item.url) URL.revokeObjectURL(item.url);
    Object.keys(item.results).forEach(function (k) {
      if (item.results[k] && item.results[k].url) URL.revokeObjectURL(item.results[k].url);
    });
    if (item.bitmap && item.bitmap.close) item.bitmap.close();
    state.items.splice(idx, 1);
    renderQueue();
    renderResults();
    syncActions();
  }

  function clearAll() {
    state.items.forEach(function (item) {
      if (item.url) URL.revokeObjectURL(item.url);
      Object.keys(item.results).forEach(function (k) {
        if (item.results[k] && item.results[k].url) URL.revokeObjectURL(item.results[k].url);
      });
      if (item.bitmap && item.bitmap.close) item.bitmap.close();
    });
    state.items = [];
    $('#fileInput').value = '';
    renderQueue();
    renderResults();
    syncActions();
  }

  /* ------------------------------------------------------------------ results */

  /* A setting changed after files were written: drop them rather than keep
     showing output that no longer matches the controls. */
  function invalidateResults() {
    var had = resultEntries().length > 0;
    state.items.forEach(function (item) {
      Object.keys(item.results).forEach(function (k) {
        var r = item.results[k];
        if (r && r.url) URL.revokeObjectURL(r.url);
      });
      item.results = {};
    });
    renderResults();
    if (had) {
      syncActions();
      toast('Settings changed — press Prepare again.');
    }
  }

  function resultEntries() {
    var out = [];
    state.items.forEach(function (item) {
      CHANNELS.forEach(function (ch) {
        var r = item.results[ch.id];
        if (r && r.blob) out.push({ item: item, ch: ch, result: r });
      });
    });
    return out;
  }

  function renderResults() {
    var wrap = $('#results');
    var body = $('#resultsBody');
    var entries = resultEntries();
    body.innerHTML = '';
    if (!entries.length) {
      wrap.hidden = true;
      return;
    }
    wrap.hidden = false;

    var totalKB = entries.reduce(function (sum, e) { return sum + e.result.kb; }, 0);
    $('#resultsTitle').textContent = entries.length + ' file' + (entries.length === 1 ? '' : 's') + ' ready';
    $('#resultsNote').textContent = formatKB(totalKB) + ' in total \u00B7 grouped by the folder each marketplace wants \u00B7 ' +
      'download one, or take the whole ZIP.';

    CHANNELS.forEach(function (ch) {
      var mine = entries.filter(function (e) { return e.ch.id === ch.id; });
      if (!mine.length) return;

      var group = document.createElement('section');
      group.className = 'rgroup';

      var head = document.createElement('div');
      head.className = 'rgroup-head';
      var dot = document.createElement('span');
      dot.className = 'dot ' + ch.color;
      dot.setAttribute('aria-hidden', 'true');
      var h4 = document.createElement('h4');
      h4.textContent = ch.name;
      var rule = document.createElement('span');
      rule.className = 'rpath';
      rule.textContent = ch.target + ' \u00D7 ' + ch.target + ' \u00B7 ' + ch.rule;
      head.appendChild(dot);
      head.appendChild(h4);
      head.appendChild(rule);

      var files = document.createElement('div');
      files.className = 'rfiles';

      mine.forEach(function (entry) {
        var r = entry.result;
        var card = document.createElement('div');
        card.className = 'rfile';

        var thumb = document.createElement('img');
        thumb.alt = '';
        thumb.src = r.url;

        var meta = document.createElement('div');
        meta.className = 'fmeta';
        var fname = document.createElement('div');
        fname.className = 'fname';
        fname.textContent = entry.item.base + '.jpg';
        fname.title = ch.id + '/' + entry.item.base + '.jpg';
        var fstat = document.createElement('div');
        fstat.className = 'fstat';
        fstat.textContent = r.width + '\u00D7' + r.height + ' \u00B7 ' + formatKB(r.kb) +
          ' \u00B7 q' + Math.round(r.quality * 100) + (r.upscaled ? ' \u00B7 upscaled' : '');
        meta.appendChild(fname);
        meta.appendChild(fstat);

        var btn = document.createElement('button');
        btn.type = 'button';
        btn.textContent = 'Save';
        btn.addEventListener('click', function () {
          triggerDownload(r.blob, ch.id + '-' + entry.item.base + '.jpg');
          announce('Saved ' + ch.id + '-' + entry.item.base + '.jpg');
        });

        card.appendChild(thumb);
        card.appendChild(meta);
        card.appendChild(btn);
        files.appendChild(card);
      });

      group.appendChild(head);
      group.appendChild(files);
      body.appendChild(group);
    });
  }

  function triggerDownload(blob, filename) {
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
  }

  /* ------------------------------------------------- minimal dependency-free ZIP */

  var CRC_TABLE = (function () {
    var table = new Uint32Array(256);
    for (var n = 0; n < 256; n++) {
      var c = n;
      for (var k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
      table[n] = c >>> 0;
    }
    return table;
  })();

  function crc32(bytes) {
    var c = 0xFFFFFFFF;
    for (var i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xFF] ^ (c >>> 8);
    return (c ^ 0xFFFFFFFF) >>> 0;
  }

  function buildZip(entries) {
    var encoder = new TextEncoder();
    var now = new Date();
    var dosTime = ((now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1)) & 0xFFFF;
    var dosDate = (((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate()) & 0xFFFF;

    var chunks = [];
    var central = [];
    var offset = 0;

    return entries.reduce(function (chain, entry) {
      return chain.then(function () {
        return entry.blob.arrayBuffer().then(function (buffer) {
          var data = new Uint8Array(buffer);
          var nameBytes = encoder.encode(entry.name);
          var crc = crc32(data);

          var local = new Uint8Array(30 + nameBytes.length);
          var lv = new DataView(local.buffer);
          lv.setUint32(0, 0x04034b50, true);
          lv.setUint16(4, 20, true);
          lv.setUint16(6, 0x0800, true);
          lv.setUint16(8, 0, true);
          lv.setUint16(10, dosTime, true);
          lv.setUint16(12, dosDate, true);
          lv.setUint32(14, crc, true);
          lv.setUint32(18, data.length, true);
          lv.setUint32(22, data.length, true);
          lv.setUint16(26, nameBytes.length, true);
          lv.setUint16(28, 0, true);
          local.set(nameBytes, 30);

          chunks.push(local, data);

          var cd = new Uint8Array(46 + nameBytes.length);
          var cv = new DataView(cd.buffer);
          cv.setUint32(0, 0x02014b50, true);
          cv.setUint16(4, 20, true);
          cv.setUint16(6, 20, true);
          cv.setUint16(8, 0x0800, true);
          cv.setUint16(10, 0, true);
          cv.setUint16(12, dosTime, true);
          cv.setUint16(14, dosDate, true);
          cv.setUint32(16, crc, true);
          cv.setUint32(20, data.length, true);
          cv.setUint32(24, data.length, true);
          cv.setUint16(28, nameBytes.length, true);
          cv.setUint16(30, 0, true);
          cv.setUint16(32, 0, true);
          cv.setUint16(34, 0, true);
          cv.setUint16(36, 0, true);
          cv.setUint32(38, 0, true);
          cv.setUint32(42, offset, true);
          cd.set(nameBytes, 46);

          central.push(cd);
          offset += local.length + data.length;
        });
      });
    }, Promise.resolve()).then(function () {
      var centralSize = central.reduce(function (sum, c) { return sum + c.length; }, 0);
      var end = new Uint8Array(22);
      var ev = new DataView(end.buffer);
      ev.setUint32(0, 0x06054b50, true);
      ev.setUint16(4, 0, true);
      ev.setUint16(6, 0, true);
      ev.setUint16(8, entries.length, true);
      ev.setUint16(10, entries.length, true);
      ev.setUint32(12, centralSize, true);
      ev.setUint32(16, offset, true);
      ev.setUint16(20, 0, true);
      return new Blob(chunks.concat(central, [end]), { type: 'application/zip' });
    });
  }

  function downloadZip() {
    var entries = resultEntries();
    if (!entries.length) return;
    var used = {};
    var rows = entries.map(function (entry) {
      var folder = entry.ch.id;
      var name = entry.item.base + '.jpg';
      var path = folder + '/' + name;
      if (used[path]) {
        used[path] += 1;
        path = folder + '/' + entry.item.base + '-' + used[path] + '.jpg';
      } else {
        used[path] = 1;
      }
      return { name: path, blob: entry.result.blob };
    });

    var btn = $('#downloadAll');
    btn.disabled = true;
    buildZip(rows).then(function (blob) {
      triggerDownload(blob, 'shelfcast-' + new Date().toISOString().slice(0, 10) + '.zip');
      toast(rows.length + ' files saved in one ZIP');
      announce('ZIP with ' + rows.length + ' files downloaded.');
    }).catch(function (err) {
      toast('Could not build the ZIP: ' + (err && err.message ? err.message : 'unknown error'), true);
    }).then(function () {
      btn.disabled = false;
    });
  }

  /* -------------------------------------------------------------------- wiring */

  function initDropzone() {
    var drop = $('#drop');
    var input = $('#fileInput');

    drop.addEventListener('click', function () { input.click(); });
    drop.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); input.click(); }
    });
    input.addEventListener('change', function () {
      addFiles(input.files);
      input.value = '';
    });

    ['dragenter', 'dragover'].forEach(function (type) {
      drop.addEventListener(type, function (e) {
        e.preventDefault();
        drop.classList.add('is-over');
      });
    });
    ['dragleave', 'dragend', 'drop'].forEach(function (type) {
      drop.addEventListener(type, function (e) {
        e.preventDefault();
        drop.classList.remove('is-over');
      });
    });
    drop.addEventListener('drop', function (e) {
      if (e.dataTransfer && e.dataTransfer.files) addFiles(e.dataTransfer.files);
    });

    document.addEventListener('paste', function (e) {
      if (!e.clipboardData) return;
      var files = [];
      Array.prototype.forEach.call(e.clipboardData.files || [], function (f) { files.push(f); });
      if (!files.length) {
        Array.prototype.forEach.call(e.clipboardData.items || [], function (item) {
          if (item.kind === 'file') {
            var f = item.getAsFile();
            if (f) files.push(f);
          }
        });
      }
      if (files.length) addFiles(files);
    });
  }

  function initControls() {
    $$('.chip input', $('#channels'));
    $('#selectAll').addEventListener('click', function () { setAll(true); });
    $('#selectNone').addEventListener('click', function () { setAll(false); });

    $('#fitMode').addEventListener('change', function (e) {
      state.mode = e.target.value;
      var hint = $('#fitHint');
      if (state.mode === 'fit') hint.textContent = 'Trims a uniform border, then sizes the product to each marketplace\u2019s fill target.';
      else if (state.mode === 'framing') hint.textContent = 'No trimming: the whole photo is fitted inside the square and the rest is padded.';
      else hint.textContent = 'Fills the square edge to edge and cuts whatever falls outside — best for photos already centred.';
      invalidateResults();
    });

    $('#padColor').addEventListener('change', function (e) {
      state.pad = e.target.value;
      $('#padHint').textContent = state.pad === 'edge'
        ? 'Uses the colour found along the photo\u2019s border. Amazon, Walmart and Google Shopping still get pure white.'
        : 'Amazon, Walmart and Google Shopping always get pure white.';
      invalidateResults();
    });

    $('#prepBtn').addEventListener('click', prepareAll);
    $('#clearBtn').addEventListener('click', clearAll);
    $('#downloadAll').addEventListener('click', downloadZip);
  }

  function initFooterYear() {
    var el = $('#year');
    if (el) el.textContent = String(new Date().getFullYear());
  }

  function init() {
    initTheme();
    buildChips();
    initDropzone();
    initControls();
    initFooterYear();
    syncActions();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
