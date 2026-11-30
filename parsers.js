/* DocScan parsers: OCR text / QR se fields nikalna. Browser aur Node dono mein chalta hai. */
(function (root) {
  'use strict';

  /* ---------- helpers ---------- */
  // har line ko columns mein todo (OCR 3+ space chhodta hai jab do column ho)
  function linesOf(text) {
    var out = [];
    String(text || '').split(/\r?\n/).forEach(function (l) {
      l.replace(/[|_~`"“”!]+/g, '   ').split(/\s{3,}/).forEach(function (seg) {
        seg = seg.replace(/\s+/g, ' ').replace(/^[\s:;.,\-]+|[\s:;,\-]+$/g, '').trim();
        if (seg) out.push(seg);
      });
    });
    return out;
  }
  var NAME_STOP = /(GOVERNMENT|GOVEMMENT|GOVT|INDIA|AADHAAR|UNIQUE|AUTHORITY|IDENTIFICATION|ADDRESS|DOB|BIRTH|MALE|FEMALE|ENROL|INCOME|TAX|DEPARTMENT|PERMANENT|ACCOUNT|NUMBER|CARD|SIGNATURE|FATHER|NAME|DATE|ISSUE|DOWNLOAD|VID)/i;
  // asli naam jaisa? 1-5 shabd, har shabd Title Case ya ALL CAPS, koi junk nahi
  function nameScore(seg) {
    if (!nameLike(seg) || NAME_STOP.test(seg)) return 0;
    var w = seg.replace(/[.']/g, ' ').trim().split(/\s+/);
    if (w.length > 5) return 0;
    var ok = w.every(function (x) { return /^[A-Z][a-z]+$/.test(x) || /^[A-Z]+$/.test(x); });
    if (!ok) return 0;
    var long = w.filter(function (x) { return x.length >= 3; });
    if (!long.length || long.join('').length < 4) return 0;
    if (w.filter(function (x) { return x.length <= 2; }).length > 1) return 0;
    return long.join('').length + (w.length >= 2 ? 5 : 0);
  }
  function normDate(s) {
    var m = String(s || '').match(/(\d{1,2})\s?[\/\-.]\s?(\d{1,2})\s?[\/\-.]\s?(\d{4})/);
    if (!m) return '';
    var d = +m[1], mo = +m[2];
    if (d < 1 || d > 31 || mo < 1 || mo > 12) return '';
    return ('0' + d).slice(-2) + '/' + ('0' + mo).slice(-2) + '/' + m[3];
  }
  function allDates(text) {
    var re = /(\d{1,2})\s?[\/\-.]\s?(\d{1,2})\s?[\/\-.]\s?(\d{4})/g, out = [], m;
    while ((m = re.exec(text))) { var d = normDate(m[0]); if (d) out.push(d); }
    return out;
  }
  // mostly-English naam jaisa line?
  function nameLike(l) {
    if (!l || l.length < 3 || l.length > 60) return false;
    var letters = (l.match(/[A-Za-z]/g) || []).length;
    if (letters < 3 || letters / l.replace(/\s/g, '').length < 0.85) return false;
    return !/\d/.test(l);
  }
  function tidyName(l) {
    return String(l || '').replace(/[^A-Za-z .']/g, ' ').replace(/\s+/g, ' ').trim().toUpperCase();
  }
  // junk OCR segment pehchaano: zyada shabd asli lagne chahiye
  function looksReal(seg) {
    var w = seg.split(/[\s,]+/).filter(Boolean);
    var good = w.filter(function (x) { return /^\d{1,6}$/.test(x) || /^[A-Z][a-z]{2,}$/.test(x) || /^[A-Z]{3,}$/.test(x) || /^[a-z]{3,}$/.test(x) || /^[A-Z]{1,3}[\/\-]?\d*$/.test(x) || /^(-|\/)$/.test(x); });
    return w.length && good.length / w.length >= 0.75;
  }
  function titleish(s) { return String(s || '').replace(/\s+/g, ' ').trim(); }

  // label ke baad wali value: usi line mein (label ke baad) ya agli line mein
  function afterLabel(lines, labelRe, stopRe, valid) {
    valid = valid || function (v) { return v.length >= 2; };
    for (var i = 0; i < lines.length; i++) {
      var m = lines[i].match(labelRe);
      if (!m) continue;
      var rest = lines[i].slice(m.index + m[0].length).replace(/^[\s:;.\-–=]+/, '');
      if (stopRe) { var s = rest.search(stopRe); if (s >= 0) rest = rest.slice(0, s); }
      rest = rest.trim();
      if (valid(rest)) return rest;
      var nxt = lines[i + 1] || '';
      if (stopRe) { var s2 = nxt.search(stopRe); if (s2 === 0) continue; if (s2 > 0) nxt = nxt.slice(0, s2); }
      if (valid(nxt.trim())) return nxt.trim();
    }
    return '';
  }

  /* ---------- Aadhaar QR ---------- */
  // inflate: function(Uint8Array) -> Uint8Array (gzip)
  function decodeAadhaarQR(raw, ungzip) {
    raw = String(raw || '').trim();
    if (!raw) return null;
    if (/^<\?xml|<PrintLetterBarcodeData/i.test(raw)) return fromXml(raw);
    if (!/^\d{50,}$/.test(raw) || typeof BigInt === 'undefined') return null;
    var hex = BigInt(raw).toString(16);
    if (hex.length % 2) hex = '0' + hex;
    var bytes = new Uint8Array(hex.length / 2);
    for (var i = 0; i < bytes.length; i++) bytes[i] = parseInt(hex.substr(i * 2, 2), 16);
    var data;
    try { data = ungzip(bytes); } catch (e) { return null; }
    var fields = [], start = 0;
    for (var j = 0; j < data.length && fields.length < 18; j++) {
      if (data[j] === 255) { fields.push(latin1(data, start, j)); start = j + 1; }
    }
    var o = /^V\d+$/.test(fields[0] || '') ? 1 : 0;
    var f = function (k) { return (fields[o + k] || '').trim(); };
    var ref = f(1);
    if (!/^\d{4}/.test(ref)) return null;
    var g = f(4).toUpperCase();
    var addr = uniq([f(8), f(13), f(7), f(9), f(15), f(11), f(14), f(6), f(12)]).join(', ');
    var pin = f(10);
    return {
      source: 'qr',
      name: titleish(f(2)), dob: normDate(f(3)) || f(3),
      gender: g === 'M' ? 'MALE' : g === 'F' ? 'FEMALE' : g === 'T' ? 'TRANSGENDER' : g,
      aadhaar: 'XXXX XXXX ' + ref.slice(0, 4), co: titleish(f(5)),
      address: addr + (pin ? ' - ' + pin : ''), pincode: pin
    };
  }
  function latin1(arr, a, b) { var s = ''; for (var i = a; i < b; i++) s += String.fromCharCode(arr[i]); return s; }
  function uniq(a) { var seen = {}; return a.filter(function (x) { x = (x || '').trim(); if (!x || seen[x.toLowerCase()]) return false; seen[x.toLowerCase()] = 1; return true; }); }
  function fromXml(x) {
    var at = function (k) { var m = x.match(new RegExp('\\b' + k + '="([^"]*)"', 'i')); return m ? m[1].trim() : ''; };
    var uid = at('uid').replace(/\D/g, '');
    var g = at('gender').toUpperCase();
    var pin = at('pc');
    return {
      source: 'qr', name: titleish(at('name')), dob: normDate(at('dob')) || at('yob'),
      gender: g === 'M' ? 'MALE' : g === 'F' ? 'FEMALE' : g,
      aadhaar: uid.length >= 4 ? 'XXXX XXXX ' + uid.slice(-4) : '', co: at('co'),
      address: uniq([at('house'), at('street'), at('lm'), at('loc'), at('vtc'), at('po'), at('subdist'), at('dist'), at('state')]).join(', ') + (pin ? ' - ' + pin : ''),
      pincode: pin
    };
  }

  /* ---------- Aadhaar OCR ---------- */
  function parseAadhaar(text) {
    var L = linesOf(text), r = { name: '', dob: '', gender: '', aadhaar: '', co: '', address: '', pincode: '' };
    // Aadhaar number (VID wali line chhod ke)
    var mk = String(text).match(/[Xx×*]{4}\s?[Xx×*]{4}\s?(\d{4})(?!\s?\d)/);
    if (mk) r.aadhaar = 'XXXX XXXX ' + mk[1];
    for (var i = 0; i < L.length && !r.aadhaar; i++) {
      if (/VID/i.test(L[i])) continue;
      var m = L[i].replace(/[Oo]/g, '0').match(/(?:^|\D)(\d{4})\s?(\d{4})\s?(\d{4})(?!\s?\d)/);
      if (m) { r.aadhaar = 'XXXX XXXX ' + m[3]; break; }
    }
    // DOB
    var dobIdx = -1;
    for (i = 0; i < L.length; i++) {
      if (/(DOB|D0B|Birth|जन्म)/i.test(L[i])) {
        var d = normDate(L[i]);
        if (d) { r.dob = d; dobIdx = i; break; }
        var y = L[i].match(/(?:Year|YoB)[^\d]*(\d{4})/i);
        if (y) { r.dob = y[1]; dobIdx = i; break; }
      }
    }
    if (!r.dob) { var ds = allDates(text); if (ds.length) r.dob = ds[0]; }
    // Gender
    var gm = String(text).match(/\b(FEMALE|MALE|TRANSGENDER)\b/i) || String(text).match(/(महिला|पुरुष)/);
    if (gm) r.gender = /FEMALE|महिला/i.test(gm[1]) ? 'FEMALE' : /TRANS/i.test(gm[1]) ? 'TRANSGENDER' : 'MALE';
    // Naam: DOB line ke upar wali English line
    if (dobIdx > 0) {
      var best = 0;
      for (var k = dobIdx - 1; k >= Math.max(0, dobIdx - 6); k--) {
        var sc = nameScore(L[k]);
        if (sc > best) { best = sc; r.name = tidyName(L[k]); }
      }
    }
    // Back side: C/O + Address + Pincode
    var co = String(text).match(/\b([CSDW])\s?\/\s?[O0]\s*[:,.]?\s*([A-Za-z .]{3,50})/);
    if (co) r.co = co[1].toUpperCase() + '/O ' + tidyName(co[2]);
    var ai = -1;
    for (i = 0; i < L.length; i++) if (/Address|पता/i.test(L[i])) { ai = i; if (/Address/i.test(L[i])) break; }
    if (ai >= 0) {
      var parts = [];
      for (i = ai; i < L.length && parts.length < 6 && i < ai + 12; i++) {
        var line = L[i].replace(/^.*?(Address|पता)\s*[:.]?\s*/i, '');
        line = line.replace(/[^\x20-\x7E]/g, ' ').replace(/\s+/g, ' ').trim();
        var hasPin = /\b\d{6}\b/.test(line);
        if (hasPin) line = line.slice(0, line.search(/\b\d{6}\b/) + 6);
        line = line.replace(/(^|,)\s*[CSDW]\s?\/\s?O\s*[:.]?\s*[^,]*(,|$)/i, '$1');
        line = line.split(',').map(function (part) {
          part = part.split(/\s+/).filter(function (t) { return t && !/[^A-Za-z0-9\/\-.]/.test(t); }).join(' ').trim();
          return looksReal(part) ? part : '';
        }).filter(function (x) { return x.length > 1; }).join(', ');
        if (line.length > 3 && !/(DOB|Birth|MALE|FEMALE|VID|Government|Aadhaar)/i.test(line)) parts.push(line);
        if (hasPin) break;
      }
      r.address = parts.join(', ').replace(/^[CSDW]\s?\/\s?O\s*[:.]?\s*[^,]*,\s*/i, '').replace(/\s*,\s*,/g, ',');
    }
    var pins = String(text).match(/(?:^|[^\d])(\d{6})(?!\d)/g);
    if (pins) r.pincode = pins[pins.length - 1].replace(/\D/g, '');
    return r;
  }

  /* ---------- PAN ---------- */
  var L2D = { O: '0', D: '0', Q: '0', I: '1', L: '1', Z: '2', S: '5', B: '8', G: '6', T: '7' };
  var D2L = { '0': 'O', '1': 'I', '2': 'Z', '5': 'S', '8': 'B', '6': 'G', '7': 'T', '4': 'A' };
  function fixPan(tok) {
    tok = tok.toUpperCase();
    if (tok.length !== 10 || !/[A-Z]/.test(tok[9]) || (tok.slice(5, 9).match(/\d/g) || []).length < 2) return '';
    var a = tok.split('').map(function (c, i) {
      if (i < 5 || i === 9) return D2L[c] || c;
      return L2D[c] || c;
    }).join('');
    return /^[A-Z]{3}[ABCFGHLJPT][A-Z]\d{4}[A-Z]$/.test(a) ? a : '';
  }
  var PAN_SKIP = /(INCOME|TAX|DEPARTMENT|GOVT|GOVERNMENT|INDIA|PERMANENT|ACCOUNT|NUMBER|CARD|SIGNATURE|FATHER|NAME|DATE|BIRTH|e-?PAN)/i;
  function parsePan(text) {
    var L = linesOf(text), r = { pan: '', name: '', father: '', dob: '' };
    var toks = String(text).toUpperCase().replace(/[^A-Z0-9\s]/g, ' ').split(/\s+/);
    for (var i = 0; i < toks.length && !r.pan; i++) r.pan = fixPan(toks[i]);
    for (i = 0; i < toks.length && !r.pan; i++) { // kabhi OCR beech mein space daal deta hai
      var two = toks[i] + (toks[i + 1] || ''), three = two + (toks[i + 2] || '');
      [two, three].forEach(function (c) { if (!r.pan && c.length === 10 && toks[i].length < 10) r.pan = fixPan(c); });
    }
    var ds = allDates(text); if (ds.length) r.dob = ds[0];
    // Naye PAN: "Name" label ke neeche naam, "Father's Name" ke neeche pita
    var stop = /(Father|Date of Birth|Signature)/i;
    var isName = function (v) { return nameScore(v) > 0; };
    var nm = afterLabel(L, /(^|\/|\s)Name\b(?![^\n]*Father)/i, stop, isName);
    var fl = afterLabel(L, /Father'?s?\s*Name/i, /(Date of Birth|Signature|\d{2}\/\d{2})/i, isName) || afterLabel(L, /पिता/, null, isName);
    if (nm && nameLike(nm) && !PAN_SKIP.test(nm)) r.name = tidyName(nm);
    if (fl && nameLike(fl) && !PAN_SKIP.test(fl)) r.father = tidyName(fl);
    if (!r.name || !r.father) { // Purane PAN: header aur DOB ke beech ki naam lines
      var from = 0, to = L.length;
      for (var a = 0; a < L.length; a++) { if (/(INCOME|DEPARTMENT|GOVT|INDIA)/i.test(L[a])) from = a + 1; else if (from) break; }
      for (var b = from; b < L.length; b++) if (normDate(L[b]) || /Permanent|Account/i.test(L[b])) { to = b; break; }
      var cands = L.slice(from, to).filter(function (l) { return nameScore(l) && l === l.toUpperCase(); });
      if (!r.name && cands[0]) r.name = tidyName(cands[0]);
      if (!r.father) { var c2 = cands.filter(function (c) { return tidyName(c) !== r.name; })[0]; if (c2) r.father = tidyName(c2); }
    }
    return r;
  }

  /* ---------- Smart-card (chip) RC ---------- */
  var RC_LABELS = /(Regn\.?|Registration|Reg\.?)\s*(No|Number|Date|Validity|Valid)|Date of Reg|Chassis|Ch\.?\s*No|Engine|Motor|Owner|Son\s*\/|S\/W\/D|Address|Fuel|Emission|Maker|Model|Colou?r|Body|Vehicle Class|Seating|Cubic|Wheel|Unladen|Mfg|Month|Tax|Financier|Hypothecat/i;
  function parseRc(text) {
    var L = linesOf(text), T = String(text).toUpperCase(), r = { reg_no: '', owner: '', relation: '', reg_date: '', valid_upto: '', chassis: '', engine: '', fuel: '', maker_model: '', address: '' };
    function regFrom(s) {
      s = String(s || '').toUpperCase().replace(/[^A-Z0-9 ]/g, ' ');
      var bh = s.match(/\b(\d{2})\s?BH\s?(\d{4})\s?([A-Z]{1,2})\b/);
      if (bh) return bh[1] + 'BH' + bh[2] + bh[3];
      var m = s.match(/\b([A-Z]{2})\s?(\d{1,2})\s?([A-Z]{0,3})\s?(\d{3,4})\b/);
      return m ? m[1] + m[2] + m[3] + m[4] : '';
    }
    r.reg_no = regFrom(afterLabel(L, /(Regn\.?|Registration|Reg\.?)\s*(No\.?|Number)/i)) || regFrom(T);
    r.reg_date = normDate(afterLabel(L, /(Date of Regn?\.?|Date of Registration|Regn?\.?\s*Date|Registration Date)/i));
    r.valid_upto = normDate(afterLabel(L, /(Regn?\.?\s*Validity|Valid\s*(Upto|Up to|till)|Validity)/i));
    if (!r.reg_date || !r.valid_upto) {
      var ds = allDates(text);
      if (!r.reg_date && ds[0]) r.reg_date = ds[0];
      if (!r.valid_upto && ds[1] && ds[1] !== r.reg_date) r.valid_upto = ds[1];
    }
    var ch = afterLabel(L, /(Chassis|Ch\.?\s*No)\s*(No\.?|Number)?/i, /(Engine|Motor)/i).toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (ch.length >= 8) r.chassis = ch.slice(0, 20);
    if (!r.chassis) { var vin = T.replace(/[^A-Z0-9\s]/g, ' ').match(/\b(MA[A-HJ-NPR-Z0-9]{15})\b/) || T.match(/\b([A-HJ-NPR-Z0-9]{17})\b/); if (vin && /\d/.test(vin[1]) && /[A-Z]/.test(vin[1])) r.chassis = vin[1]; }
    var en = afterLabel(L, /(Engine|Motor)\s*(\/\s*Motor)?\s*(No\.?|Number)?/i, /(Owner|Chassis|Fuel)/i).toUpperCase();
    var et = (en.match(/[A-Z0-9]{5,20}/) || [''])[0]; if (et && /\d/.test(et)) r.engine = et;
    var ow = afterLabel(L, /Owner'?s?\s*Name|Name of (the )?Owner|^Owner\b|^Name\b/i, RC_LABELS);
    if (ow && nameLike(ow)) r.owner = tidyName(ow);
    var rel = afterLabel(L, /(Son\s*\/\s*Wife\s*\/\s*Daughter\s*of|S\s*\/\s*W\s*\/\s*D\s*(of)?|S\/O|W\/O|D\/O|Father'?s?\s*Name)/i, RC_LABELS);
    if (rel && nameLike(rel)) r.relation = tidyName(rel);
    var fm = T.match(/\b(PETROL\s*\/\s*CNG|PETROL\s*\/\s*LPG|PETROL\s*\/\s*HYBRID|DIESEL\s*\/\s*HYBRID|PETROL|DIESEL|CNG|LPG|ELECTRIC(?:\s*\(BOV\))?|EV|HYBRID)\b/);
    if (fm) r.fuel = fm[1].replace(/\s+/g, '');
    var mk = afterLabel(L, /Maker'?s?\s*(Name)?|Manufacturer/i, RC_LABELS);
    var md = afterLabel(L, /Model\s*(Name)?/i, RC_LABELS);
    r.maker_model = [mk, md].map(function (s) { return s.replace(/[^A-Za-z0-9 .\-\/()]/g, '').trim(); }).filter(function (s) { return s.length > 1; }).join(' / ');
    var ai = -1;
    for (var i = 0; i < L.length; i++) if (/^Address|\bAddress\b/i.test(L[i])) { ai = i; break; }
    if (ai >= 0) {
      var parts = [];
      for (i = ai; i < L.length && parts.length < 4; i++) {
        var line = i === ai ? L[i].replace(/^.*?Address\s*[:.]?\s*/i, '') : L[i];
        if (i > ai && RC_LABELS.test(line)) break;
        line = line.replace(/[^\x20-\x7E]/g, ' ').trim();
        if (line.length > 2) parts.push(line);
        if (/\b\d{6}\b/.test(line)) break;
      }
      r.address = parts.join(', ');
    }
    return r;
  }

  var api = { decodeAadhaarQR: decodeAadhaarQR, parseAadhaar: parseAadhaar, parsePan: parsePan, parseRc: parseRc, normDate: normDate, fixPan: fixPan };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.DocParsers = api;
})(this);
