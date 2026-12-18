/* 内容边界检测（FR-02 自动裁边）——纯 pdf-lib 方案
 * 直接解析页面内容流的绘图坐标求内容 bbox，不依赖 pdf.js / canvas / worker。
 * 因此 Lite 版（无 pdf.js）同样可用。输出归一化框 {x,y,w,h}，左下原点。 */
(function (global) {
  'use strict';
  var WCF = global.WCF || (global.WCF = {});

  /* 从页面内容流取回解码后的文本（支持 Contents 为单流或流数组） */
  function contentText(doc, page) {
    var PDFLib = global.PDFLib;
    var Name = PDFLib.PDFName.of('Contents');
    var raw = page.node.get(Name);
    if (raw == null) return '';
    var obj = doc.context.lookup(raw);
    var streams = [];
    if (obj instanceof PDFLib.PDFArray) {
      var arr = obj.asArray();
      for (var i = 0; i < arr.length; i++) streams.push(doc.context.lookup(arr[i]));
    } else {
      streams.push(obj);
    }
    var out = '';
    for (var j = 0; j < streams.length; j++) {
      var s = streams[j], bytes;
      try {
        bytes = (s instanceof PDFLib.PDFRawStream)
          ? PDFLib.decodePDFRawStream(s).decode()
          : (s.contents ? s.contents : PDFLib.decodePDFRawStream(s).decode());
      } catch (e) { continue; }
      out += bytesToString(bytes) + '\n';
    }
    return out;
  }

  function bytesToString(bytes) {
    var s = '', chunk = 8192;
    for (var i = 0; i < bytes.length; i += chunk) {
      s += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    return s;
  }

  /* 把内容流切成 token：数字 / 名称 / 字符串(...) / 十六进制<...> / 操作符 */
  function tokenize(src) {
    var toks = [], i = 0, n = src.length;
    var isWhite = function (c) { return c === ' ' || c === '\n' || c === '\r' || c === '\t' || c === '\f'; };
    var isDelim = function (c) { return '()<>[]{}/%'.indexOf(c) >= 0; };
    while (i < n) {
      var c = src.charAt(i);
      if (isWhite(c)) { i++; continue; }
      if (c === '%') { while (i < n && src.charAt(i) !== '\n') i++; continue; }
      if (c === '(') {
        var depth = 1, j = i + 1;
        while (j < n && depth > 0) {
          var d = src.charAt(j);
          if (d === '\\') { j += 2; continue; }
          if (d === '(') depth++;
          else if (d === ')') depth--;
          j++;
        }
        toks.push({ t: 'str', v: src.slice(i, j) }); i = j; continue;
      }
      if (c === '<') {
        var k = src.indexOf('>', i + 1);
        if (k < 0) k = n - 1;
        toks.push({ t: 'str', v: src.slice(i, k + 1) }); i = k + 1; continue;
      }
      if (c === '[' || c === ']' || c === '/' || c === '{' || c === '}') {
        toks.push({ t: 'sym', v: c }); i++; continue;
      }
      var q = i;
      while (i < n && !isWhite(src.charAt(i)) && !isDelim(src.charAt(i))) i++;
      if (i === q) { i++; continue; }
      var word = src.slice(q, i);
      if (/^[-+]?(\d+\.?\d*|\.\d+)$/.test(word)) toks.push({ t: 'num', v: parseFloat(word) });
      else toks.push({ t: 'op', v: word });
    }
    return toks;
  }

  /* 2D 仿射变换矩阵 [a,b,c,d,e,f]：x'=a*x+c*y+e, y'=b*x+d*y+f */
  var IDENT = [1, 0, 0, 1, 0, 0];
  function mul(m, n) { /* 先 m 后 n：返回 n·m */
    return [
      n[0] * m[0] + n[2] * m[1], n[1] * m[0] + n[3] * m[1],
      n[0] * m[2] + n[2] * m[3], n[1] * m[2] + n[3] * m[3],
      n[0] * m[4] + n[2] * m[5] + n[4], n[1] * m[4] + n[3] * m[5] + n[5]
    ];
  }
  function apply(m, x, y) { return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]; }

  /* 解析绘图坐标为内容点集合。
     关键：把「路径」暂存，只有被填充/描边(f/F/S/s/B/b)时才计入；
     遇到 clip(W/W*) 则丢弃该路径——真实发票开头常有整页 clip 路径，
     若误计入会把内容框撑成整页。文本 Tm/Td+Tj 直接计入，并按 CTM 变换到页面坐标。 */
  function scanPoints(src) {
    var toks = tokenize(src), nums = [], pts = [], hasVector = false;
    var fontSize = 10, textX = 0, textY = 0, lastTj = null;
    var ctm = IDENT, ctmStack = [], path = [];
    function flushPath() {
      if (path.length) hasVector = true;
      for (var q = 0; q < path.length; q++) pts.push(path[q]);
      path = [];
    }
    for (var i = 0; i < toks.length; i++) {
      var tk = toks[i];
      if (tk.t === 'num') { nums.push(tk.v); continue; }
      if (tk.t === 'str') { lastTj = tk; continue; }
      if (tk.t !== 'op') continue;
      var op = tk.v, m = nums.length;
      if (op === 'q') { ctmStack.push(ctm.slice()); }
      else if (op === 'Q') { ctm = ctmStack.length ? ctmStack.pop() : IDENT; }
      else if (op === 'cm' && m >= 6) { ctm = mul(ctm, nums.slice(m - 6, m)); }
      else if (op === 'BT') { nums = []; }
      else if (op === 'ET') { nums = []; lastTj = null; }
      else if (op === 'Tf' && m >= 1) { fontSize = Math.abs(nums[m - 1]); }
      else if (op === 'Tm' && m >= 6) {
        textX = nums[m - 2]; textY = nums[m - 1];
        pts.push(apply(ctm, textX, textY));
      } else if ((op === 'Td' || op === 'TD') && m >= 2) {
        textX += nums[m - 2]; textY += nums[m - 1];
        pts.push(apply(ctm, textX, textY));
      } else if ((op === 'Tj' || op === "'" || op === '"') && lastTj) {
        var chars = estimateChars(lastTj.v);
        pts.push(apply(ctm, textX + chars * fontSize * 0.55, textY));
        pts.push(apply(ctm, textX + chars * fontSize * 0.55, textY + fontSize));
        lastTj = null;
      } else if (op === 'TJ') {
        /* TJ 数组：字符在 [] 内，宽度累计近似；用 textX 起点 */
        lastTj = null;
      } else if (op === 're' && m >= 4) {
        var x = nums[m - 4], y = nums[m - 3], w = nums[m - 2], h = nums[m - 1];
        path.push(apply(ctm, x, y), apply(ctm, x + w, y + h));
      } else if ((op === 'm' || op === 'l') && m >= 2) {
        path.push(apply(ctm, nums[m - 2], nums[m - 1]));
      } else if (op === 'c' && m >= 6) {
        path.push(apply(ctm, nums[m - 6], nums[m - 5]), apply(ctm, nums[m - 4], nums[m - 3]), apply(ctm, nums[m - 2], nums[m - 1]));
      } else if (op === 'h') {
        /* close path，无新增点 */
      } else if (op === 'W' || op === 'W*') {
        path = []; /* clip：丢弃当前路径 */
      } else if (/^(f|F|f\*|S|s|B|B\*|b|b\*|n)$/.test(op)) {
        if (op === 'n') path = []; /* 无填充无描边，丢弃 */
        else flushPath();
      } else if (op === 'Do') {
        /* XObject 图片：无法从内容流取坐标，依赖文本/矢量点；若有 cm 变换，其平移点已计入 */
      }
      nums = [];
    }
    return { points: pts, hasVector: hasVector };
  }

  function estimateChars(str) {
    if (!str) return 0;
    if (str.charAt(0) === '<') return Math.max(0, Math.floor((str.length - 2) / 4)); /* 十六进制：4 位=2 字节≈1 字符 */
    var n = 0;
    for (var i = 1; i < str.length - 1; i++) { if (str.charAt(i) !== '\\') n++; }
    return n;
  }

  function normalize(points, pageW, pageH) {
    if (!points.length) return null;
    var minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (var i = 0; i < points.length; i++) {
      var p = points[i];
      if (!isFinite(p[0]) || !isFinite(p[1])) continue;
      if (p[0] < minX) minX = p[0];
      if (p[0] > maxX) maxX = p[0];
      if (p[1] < minY) minY = p[1];
      if (p[1] > maxY) maxY = p[1];
    }
    if (!isFinite(minX)) return null;
    /* 夹到页面内，避免 ~-1e9 之类哨兵或越界坐标污染 */
    minX = Math.max(0, Math.min(minX, pageW));
    maxX = Math.max(0, Math.min(maxX, pageW));
    minY = Math.max(0, Math.min(minY, pageH));
    maxY = Math.max(0, Math.min(maxY, pageH));
    var pad = Math.max(pageW, pageH) * 0.01; /* 1% 留白，避免贴边裁字 */
    minX = Math.max(0, minX - pad); maxX = Math.min(pageW, maxX + pad);
    minY = Math.max(0, minY - pad); maxY = Math.min(pageH, maxY + pad);
    var w = maxX - minX, h = maxY - minY;
    if (w <= 0 || h <= 0) return null;
    return { x: minX / pageW, y: minY / pageH, w: w / pageW, h: h / pageH };
  }

  /**
   * 检测某 PDF 某页的内容边界（纯 pdf-lib）。
   * @param {PDFDocument} doc 已加载的 pdf-lib 文档
   * @param {number} pageNum 从 1 开始
   * @returns {object|null} 归一化框 {x,y,w,h} 或 null（失败/空页）
   */
  async function detectFromDoc(doc, pageNum) {
    try {
      var page = doc.getPage((pageNum || 1) - 1);
      if (!page) return null;
      var sz = page.getSize();
      var src = contentText(doc, page);
      if (!src) return null;
      var scanned = scanPoints(src);
      if (!scanned.points.length) return null;
      return normalize(scanned.points, sz.width, sz.height);
    } catch (e) { return null; }
  }

  WCF.PdfBox = {
    detectFromDoc: detectFromDoc,
    contentText: contentText,
    tokenize: tokenize,
    scanPoints: scanPoints,
    normalize: normalize
  };
})(typeof window !== 'undefined' ? window : globalThis);
