/* DocScanner: photo -> canvas -> QR + OCR (sab phone ke andar, free, bina kisi API ke) */
(function () {
  'use strict';
  var base = new URL('.', location.href).href;
  var workerPromise = null;
  var progressCb = null;

  function loadImage(file) {
    return new Promise(function (ok, no) {
      var url = URL.createObjectURL(file), img = new Image();
      img.onload = function () {
        var max = 3200, sc = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
        var c = document.createElement('canvas');
        c.width = Math.round(img.naturalWidth * sc); c.height = Math.round(img.naturalHeight * sc);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url); ok(c);
      };
      img.onerror = function () { URL.revokeObjectURL(url); no(new Error('Photo khul nahi payi')); };
      img.src = url;
    });
  }

  function scaled(src, w) {
    var sc = w / src.width, c = document.createElement('canvas');
    c.width = Math.round(src.width * sc); c.height = Math.round(src.height * sc);
    var x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(src, 0, 0, c.width, c.height);
    return c;
  }

  async function readQR(canvas) {
    if ('BarcodeDetector' in window) {
      try {
        var fm = await window.BarcodeDetector.getSupportedFormats();
        if (fm.indexOf('qr_code') >= 0) {
          var det = new window.BarcodeDetector({ formats: ['qr_code'] });
          var found = await det.detect(canvas);
          var best = found.sort(function (a, b) { return (b.rawValue || '').length - (a.rawValue || '').length; })[0];
          if (best && best.rawValue) return best.rawValue;
        }
      } catch (e) { /* jsQR par chalo */ }
    }
    if (!window.jsQR) return null;
    function tryQR(c) {
      var d = c.getContext('2d').getImageData(0, 0, c.width, c.height);
      var r = window.jsQR(d.data, c.width, c.height, { inversionAttempts: 'dontInvert' });
      return r && r.data ? r.data : null;
    }
    var widths = [Math.min(canvas.width, 1800), 1200, 800].filter(function (w, i, a) { return w <= canvas.width && a.indexOf(w) === i; });
    for (var i = 0; i < widths.length; i++) {
      var hit = tryQR(widths[i] === canvas.width ? canvas : scaled(canvas, widths[i]));
      if (hit) return hit;
      await new Promise(function (ok) { setTimeout(ok, 0); });
    }
    // QR chhota ho to photo ke tukde (tiles) karke zoom karke dhoondho
    var grids = [2, 3];
    for (var g = 0; g < grids.length; g++) {
      var n = grids[g], tw = canvas.width / n, th = canvas.height / n;
      for (var y = 0; y < n; y++) for (var x = 0; x < n; x++) {
        var ox = Math.max(0, x * tw - tw * 0.25), oy = Math.max(0, y * th - th * 0.25);
        var cw = Math.min(canvas.width - ox, tw * 1.5), ch = Math.min(canvas.height - oy, th * 1.5);
        var sc = Math.min(3, 1400 / Math.max(cw, ch)), t = document.createElement('canvas');
        t.width = Math.round(cw * sc); t.height = Math.round(ch * sc);
        var tx = t.getContext('2d'); tx.imageSmoothingEnabled = sc < 1; tx.drawImage(canvas, ox, oy, cw, ch, 0, 0, t.width, t.height);
        var h2 = tryQR(t);
        if (h2) return h2;
        await new Promise(function (ok) { setTimeout(ok, 0); });
      }
    }
    return null;
  }

  function prepForOcr(src) {
    var w = Math.max(1400, Math.min(2200, src.width));
    var c = scaled(src, w), x = c.getContext('2d');
    var d = x.getImageData(0, 0, c.width, c.height), p = d.data;
    for (var i = 0; i < p.length; i += 4) {
      var g = 0.299 * p[i] + 0.587 * p[i + 1] + 0.114 * p[i + 2];
      g = Math.max(0, Math.min(255, (g - 128) * 1.35 + 128));   // thoda contrast
      p[i] = p[i + 1] = p[i + 2] = g;
    }
    x.putImageData(d, 0, 0);
    return c;
  }

  function getWorker() {
    if (!workerPromise) {
      workerPromise = window.Tesseract.createWorker('eng', 1, {
        workerPath: base + 'vendor/worker.min.js',
        corePath: base + 'vendor/core/',
        langPath: base + 'vendor/lang',
        workerBlobURL: false,
        logger: function (m) { if (progressCb) progressCb(m); }
      }).then(async function (w) {
        await w.setParameters({ preserve_interword_spaces: '1' });
        return w;
      }).catch(function (e) { workerPromise = null; throw e; });
    }
    return workerPromise;
  }

  async function ocr(canvas, onProgress) {
    progressCb = onProgress || null;
    var w = await getWorker();
    var res = await w.recognize(prepForOcr(canvas));
    progressCb = null;
    return res.data.text || '';
  }

  function thumb(canvas) { return scaled(canvas, Math.min(480, canvas.width)).toDataURL('image/jpeg', 0.7); }

  window.DocScanner = { loadImage: loadImage, readQR: readQR, ocr: ocr, thumb: thumb, warmUp: function () { return getWorker().catch(function () {}); } };
})();
