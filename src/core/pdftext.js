/* PDF 文本层提取与页数统计（纯 pdf-lib）
 * 替代整包 pdf.js + worker：解析页面内容流、解析字体 ToUnicode CMap，
 * 将 Tj / TJ 文本按原始顺序还原为文本串，供信息提取与查重使用。
 * 依赖全局 PDFLib（构建时内联）。 */
(function (global) {
  'use strict';
  var WCF = global.WCF || (global.WCF = {});

  function lib() {
    if (!global.PDFLib) throw new Error('PDFLib 未加载');
    return global.PDFLib;
  }

  function bytesToString(bytes) {
    var s = '', chunk = 8192;
    for (var i = 0; i < bytes.length; i += chunk) {
      s += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    return s;
  }

  function hexToInt(hex) {
    var v = 0;
    for (var i = 0; i < hex.length; i++) { v = v * 16 + parseInt(hex.charAt(i), 16); }
    return v;
  }

  function hexToUtf16(hex) {
    var s = '';
    hex = String(hex || '').replace(/[^0-9A-Fa-f]/g, '');
    for (var i = 0; i + 3 < hex.length; i += 4) {
      s += String.fromCharCode(parseInt(hex.slice(i, i + 4), 16));
    }
    return s;
  }

  /* WinAnsi(Windows-1252) 常用 0x80-0x9F 映射；其余按 Latin-1 */
  var CP1252 = {
    0x80: 0x20AC, 0x82: 0x201A, 0x83: 0x0192, 0x84: 0x201E, 0x85: 0x2026,
    0x86: 0x2020, 0x87: 0x2021, 0x88: 0x02C6, 0x89: 0x2030, 0x8A: 0x0160,
    0x8B: 0x2039, 0x8C: 0x0152, 0x8E: 0x017D, 0x91: 0x2018, 0x92: 0x2019,
    0x93: 0x201C, 0x94: 0x201D, 0x95: 0x2022, 0x96: 0x2013, 0x97: 0x2014,
    0x98: 0x02DC, 0x99: 0x2122, 0x9A: 0x0161, 0x9B: 0x203A, 0x9C: 0x0153,
    0x9E: 0x017E, 0x9F: 0x0178
  };

  function decodeWinAnsi(bytesStr) {
    var out = '';
    for (var i = 0; i < bytesStr.length; i++) {
      var c = bytesStr.charCodeAt(i) & 0xff;
      out += String.fromCharCode(CP1252[c] || c);
    }
    return out;
  }

  /* 解析 ToUnicode CMap 流文本 → Map<code, string> 与代码字节长度 */
  function parseCMap(txt) {
    var map = new Map();
    var codeLen = 0;
    txt = String(txt || '').replace(/%[^\r\n]*/g, '');
    var cs = txt.match(/begincodespacerange([\s\S]*?)endcodespacerange/);
    if (cs) {
      var cm = cs[1].match(/<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>/);
      if (cm) codeLen = Math.max(1, Math.floor(cm[1].length / 2));
    }
    var m;
    var bfcharRe = /beginbfchar([\s\S]*?)endbfchar/g;
    while ((m = bfcharRe.exec(txt))) {
      var pairRe = /<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]*)>/g, pm;
      while ((pm = pairRe.exec(m[1]))) {
        map.set(hexToInt(pm[1]), hexToUtf16(pm[2]));
      }
    }
    var bfrangeRe = /beginbfrange([\s\S]*?)endbfrange/g;
    while ((m = bfrangeRe.exec(txt))) {
      var entRe = /<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>\s*(?:<([0-9A-Fa-f]+)>|\[([\s\S]*?)\])/g, em;
      while ((em = entRe.exec(m[1]))) {
        var start = hexToInt(em[1]), end = hexToInt(em[2]);
        if (!(end >= start)) continue;
        if (end - start > 65535) end = start + 65535;
        var code;
        if (em[3] !== undefined) {
          var dstHex = em[3];
          var dstLen = Math.max(4, dstHex.length + (dstHex.length % 4));
          var base = hexToInt(dstHex);
          for (code = start; code <= end; code++) {
            var h = (base + (code - start)).toString(16);
            while (h.length < dstLen) h = '0' + h;
            map.set(code, hexToUtf16(h));
          }
        } else if (em[4] !== undefined) {
          var dsts = [], arrRe = /<([0-9A-Fa-f]+)>/g, am;
          while ((am = arrRe.exec(em[4]))) dsts.push(hexToUtf16(am[1]));
          for (code = start; code <= end; code++) {
            map.set(code, dsts[code - start] || '');
          }
        }
      }
    }
    return { map: map, codeLen: codeLen };
  }

  function decoderForCMap(cmap) {
    var map = cmap.map, codeLen = cmap.codeLen || 1;
    return function (bytesStr) {
      var out = '';
      if (codeLen >= 2) {
        for (var i = 0; i + 1 < bytesStr.length; i += 2) {
          var code2 = (bytesStr.charCodeAt(i) << 8) | bytesStr.charCodeAt(i + 1);
          var hit = map.get(code2);
          if (hit !== undefined) out += hit;
          else if (code2 >= 0x20 && code2 <= 0x7e) out += String.fromCharCode(code2);
        }
      } else {
        for (var j = 0; j < bytesStr.length; j++) {
          var code = bytesStr.charCodeAt(j) & 0xff;
          var h = map.get(code);
          out += h !== undefined ? h : String.fromCharCode(code);
        }
      }
      return out;
    };
  }

  /* 字体解码器：优先 ToUnicode；简单字体回退 WinAnsi */
  function makeFontDecoder(doc, fontRef) {
    var PL = lib();
    var fd = null;
    try { fd = doc.context.lookup(fontRef); } catch (e) { fd = null; }
    if (!fd || typeof fd.get !== 'function') return decodeWinAnsi;
    var subtype = fd.get(PL.PDFName.of('Subtype'));
    var isType0 = subtype && String(subtype) === '/Type0';
    var toUnicode = fd.get(PL.PDFName.of('ToUnicode'));
    if (toUnicode) {
      try {
        var stream = doc.context.lookup(toUnicode);
        var raw = PL.decodePDFRawStream(stream).decode();
        var cmap = parseCMap(bytesToString(raw));
        if (!cmap.codeLen) cmap.codeLen = isType0 ? 2 : 1;
        if (cmap.map.size) return decoderForCMap(cmap);
      } catch (e) { /* 继续回退 */ }
    }
    var enc = fd.get(PL.PDFName.of('Encoding'));
    var encStr = enc ? String(enc) : '';
    if (isType0) {
      /* Identity-H 且无 ToUnicode：无法可靠映射到 Unicode，跳过避免乱码污染提取 */
      return function () { return ''; };
    }
    if (/MacRoman/.test(encStr)) {
      return function (s) { return s; };
    }
    return decodeWinAnsi;
  }

  function decodeLiteral(token) {
    var out = '', i = 1, n = token.length - 1;
    while (i < n) {
      var c = token.charAt(i++);
      if (c !== '\\') { out += c; continue; }
      if (i >= n) break;
      var e = token.charAt(i++);
      if (e >= '0' && e <= '7') {
        var oct = e;
        while (oct.length < 3 && i < n && token.charAt(i) >= '0' && token.charAt(i) <= '7') {
          oct += token.charAt(i++);
        }
        out += String.fromCharCode(parseInt(oct, 8) & 0xff);
      } else if (e === 'n') out += '\n';
      else if (e === 'r') out += '\r';
      else if (e === 't') out += '\t';
      else if (e === 'b') out += '\b';
      else if (e === 'f') out += '\f';
      else if (e === '\n') { /* 续行 */ }
      else if (e === '\r') { if (token.charAt(i) === '\n') i++; }
      else out += e;
    }
    return out;
  }

  function decodeHex(token) {
    var h = token.slice(1, -1).replace(/\s+/g, '');
    if (h.length % 2) h += '0';
    var out = '';
    for (var i = 0; i < h.length; i += 2) {
      out += String.fromCharCode(parseInt(h.slice(i, i + 2), 16) || 0);
    }
    return out;
  }

  /* 内容流 token 化：保留字符串/名字/数字/数组/操作符 */
  function tokenize(src) {
    var toks = [], i = 0, n = src.length;
    function isWs(c) { return c === ' ' || c === '\n' || c === '\r' || c === '\t' || c === '\f' || c === '\0'; }
    function isDelim(c) { return '()<>[]{}/%'.indexOf(c) >= 0; }
    while (i < n) {
      var c = src.charAt(i);
      if (isWs(c)) { i++; continue; }
      if (c === '%') { while (i < n && src.charAt(i) !== '\n' && src.charAt(i) !== '\r') i++; continue; }
      if (c === '/') {
        var p = i + 1;
        while (p < n && !isWs(src.charAt(p)) && !isDelim(src.charAt(p))) p++;
        toks.push({ t: 'name', v: src.slice(i + 1, p) });
        i = p; continue;
      }
      if (c === '(') {
        var depth = 1, j = i + 1;
        while (j < n && depth > 0) {
          var d = src.charAt(j);
          if (d === '\\') { j += 2; continue; }
          if (d === '(') depth++;
          else if (d === ')') depth--;
          j++;
        }
        toks.push({ t: 'str', v: src.slice(i, j) });
        i = j; continue;
      }
      if (c === '<') {
        if (src.charAt(i + 1) === '<') { i += 2; continue; }
        var k = src.indexOf('>', i + 1);
        if (k < 0) k = n;
        toks.push({ t: 'str', v: src.slice(i, k + 1) });
        i = k + 1; continue;
      }
      if (c === '>') { i++; continue; }
      if (c === '[' || c === ']' || c === '{' || c === '}') {
        toks.push({ t: 'sym', v: c });
        i++; continue;
      }
      var q = i;
      while (i < n && !isWs(src.charAt(i)) && !isDelim(src.charAt(i))) i++;
      if (i === q) { i++; continue; }
      var word = src.slice(q, i);
      if (/^[-+]?(\d+\.?\d*|\.\d+)$/.test(word)) toks.push({ t: 'num', v: parseFloat(word) });
      else toks.push({ t: 'op', v: word });
    }
    return toks;
  }

  function decodeStringToken(tk, decoder) {
    if (!tk || tk.t !== 'str' || !tk.v) return '';
    var bytes = tk.v.charAt(0) === '<' ? decodeHex(tk.v) : decodeLiteral(tk.v);
    return decoder(bytes);
  }

  function getContentString(doc, page) {
    if (WCF.PdfBox && typeof WCF.PdfBox.contentText === 'function') {
      return WCF.PdfBox.contentText(doc, page);
    }
    var PL = lib();
    var raw = page.node.get(PL.PDFName.of('Contents'));
    if (raw == null) return '';
    var obj = doc.context.lookup(raw);
    var streams = [];
    if (obj instanceof PL.PDFArray) {
      var arr = obj.asArray();
      for (var i = 0; i < arr.length; i++) streams.push(doc.context.lookup(arr[i]));
    } else {
      streams.push(obj);
    }
    var out = '';
    for (var j = 0; j < streams.length; j++) {
      try {
        var bytes = PL.decodePDFRawStream(streams[j]).decode();
        out += bytesToString(bytes) + '\n';
      } catch (e) { /* skip */ }
    }
    return out;
  }

  function readPageResources(doc, page) {
    var PL = lib();
    try {
      var raw = page.node.get(PL.PDFName.of('Resources'));
      var res = raw ? doc.context.lookup(raw) : page.node.Resources();
      return res && typeof res.lookup === 'function' ? res : (page.node.Resources ? page.node.Resources() : null);
    } catch (e) { return null; }
  }

  function fontMapFor(doc, resources) {
    var PL = lib();
    var dict = null;
    try {
      var raw = resources ? resources.get(PL.PDFName.of('Font')) : null;
      dict = raw ? doc.context.lookup(raw) : null;
    } catch (e) { dict = null; }
    var map = {};
    if (dict && typeof dict.entries === 'function') {
      try {
        dict.entries().forEach(function (pair) {
          var name = String(pair[0]).replace(/^\//, '');
          map[name] = makeFontDecoder(doc, pair[1]);
        });
      } catch (e) { /* ignore */ }
    }
    return map;
  }

  function formXObject(doc, resources, name) {
    var PL = lib();
    try {
      var xobjs = resources.get(PL.PDFName.of('XObject'));
      var dict = xobjs ? doc.context.lookup(xobjs) : null;
      if (!dict || typeof dict.get !== 'function') return null;
      var ref = dict.get(PL.PDFName.of(name));
      var stream = ref ? doc.context.lookup(ref) : null;
      if (!stream || !stream.dict) return null;
      var subtype = stream.dict.get(PL.PDFName.of('Subtype'));
      if (!subtype || String(subtype) !== '/Form') return null;
      var rawRes = stream.dict.get(PL.PDFName.of('Resources'));
      var formRes = rawRes ? doc.context.lookup(rawRes) : resources;
      var bytes = PL.decodePDFRawStream(stream).decode();
      return { src: bytesToString(bytes), resources: formRes || resources };
    } catch (e) { return null; }
  }

  function extractTextFromStream(doc, src, resources, depth) {
    var toks = tokenize(src);
    var fonts = fontMapFor(doc, resources);
    var defaultDec = decodeWinAnsi;
    var curDec = defaultDec;
    var decStack = [];
    var items = [];
    var ops = [];
    var stack = [ops]; // 支持简单数组（TJ）操作数
    var i;
    for (i = 0; i < toks.length; i++) {
      var tk = toks[i];
      if (tk.t === 'sym') {
        if (tk.v === '[') { stack.push([]); }
        else if (tk.v === ']') {
          if (stack.length > 1) {
            var arr = stack.pop();
            stack[stack.length - 1].push({ t: 'arr', items: arr });
          }
        }
        continue;
      }
      if (tk.t !== 'op') {
        stack[stack.length - 1].push(tk);
        continue;
      }
      var op = tk.v;
      ops = stack[0];
      if (op === 'q') {
        decStack.push(curDec);
      } else if (op === 'Q') {
        curDec = decStack.length ? decStack.pop() : defaultDec;
      } else if (op === 'Tf') {
        var nameTok = null;
        for (var a = ops.length - 1; a >= 0; a--) {
          if (ops[a].t === 'name') { nameTok = ops[a]; break; }
        }
        if (nameTok) curDec = fonts[nameTok.v] || defaultDec;
      } else if (op === 'Tj' || op === "'" || op === '"') {
        var st = null;
        for (var b = ops.length - 1; b >= 0; b--) {
          if (ops[b].t === 'str') { st = ops[b]; break; }
        }
        var s = decodeStringToken(st, curDec);
        if (s) items.push(s);
      } else if (op === 'TJ') {
        var arrTok = null;
        for (var c = ops.length - 1; c >= 0; c--) {
          if (ops[c].t === 'arr') { arrTok = ops[c]; break; }
        }
        if (arrTok) {
          var joined = '';
          for (var d = 0; d < arrTok.items.length; d++) {
            var it = arrTok.items[d];
            if (it.t === 'str') joined += decodeStringToken(it, curDec);
          }
          if (joined) items.push(joined);
        }
      } else if (op === 'Do' && depth < 3) {
        var xname = null;
        for (var e = ops.length - 1; e >= 0; e--) {
          if (ops[e].t === 'name') { xname = ops[e]; break; }
        }
        if (xname && resources) {
          var form = formXObject(doc, resources, xname.v);
          if (form) {
            var sub = extractTextFromStream(doc, form.src, form.resources, depth + 1);
            if (sub) items.push(sub);
          }
        }
      }
      stack = [[]];
    }
    return items.join(' ');
  }

  function extractPageText(doc, page) {
    var PL = lib();
    var resources = readPageResources(doc, page);
    var src = getContentString(doc, page);
    if (!src) return '';
    // page.node.get('Resources') 可能直接返回已解引用的 PDFDict
    if (!resources) {
      try {
        var rawRes = page.node.get(PL.PDFName.of('Resources'));
        resources = rawRes && typeof rawRes.lookup === 'function' ? rawRes : null;
      } catch (e) {}
    }
    return extractTextFromStream(doc, src, resources, 0);
  }

  /** 解析一次 PDF，供文本提取/裁边/拼版共用，避免同一文件被 PDFDocument.load 三次 */
  async function load(bytes) {
    /* objectsPerTick 默认 50 会在解析每个对象后让出事件循环（浏览器 setTimeout 最小 4ms），
       批量发票时累积成百毫秒；1000 在不阻塞 UI 的前提下大幅减少让出次数 */
    return await lib().PDFDocument.load(bytes, { objectsPerTick: 1000 });
  }

  /** 从已加载文档提取文本与页数（只取第一页文本，与既有识别行为一致） */
  function inspectDoc(doc) {
    var n = doc.getPageCount();
    var text = '';
    if (n > 0) {
      try { text = extractPageText(doc, doc.getPage(0)); } catch (e) { text = ''; }
    }
    return { pageCount: n, text: text };
  }

  /**
   * 提取 PDF 文本与页数。
   * @param {Uint8Array} bytes
   * @returns {Promise<{pageCount:number,text:string}>}
   */
  async function inspect(bytes) { return inspectDoc(await load(bytes)); }

  /** 只统计页数（Lite 无识别时用于列表/估算） */
  function countPagesDoc(doc) { return doc.getPageCount(); }
  async function countPages(bytes) { return countPagesDoc(await load(bytes)); }

  WCF.PdfText = {
    load: load,
    inspectDoc: inspectDoc,
    countPagesDoc: countPagesDoc,
    inspect: inspect,
    countPages: countPages,
    extractPageText: extractPageText,
    parseCMap: parseCMap,
    tokenize: tokenize
  };
})(typeof window !== 'undefined' ? window : globalThis);
