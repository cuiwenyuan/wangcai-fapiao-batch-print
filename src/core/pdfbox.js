/* 内容边界检测（FR-02 自动裁边）——纯 pdf-lib 方案
 * 直接解析页面内容流的绘图坐标求内容 bbox，不依赖 pdf.js / canvas / worker。
 * 因此 Lite 版（无 pdf.js）同样可用。输出归一化框 {x,y,w,h}，左下原点。 */
(function (global) {
  'use strict';
  var WCF = global.WCF || (global.WCF = {});

  /* 从页面内容流取回解码后的文本（支持 Contents 为单流或流数组） */
  function contentText(doc, page) {
    /* 文本提取与内容框检测都要读同一页内容流：解码结果缓存到页对象，避免重复 inflate + 字节转字符串 */
    if (page && page.__wcfContentText !== undefined) return page.__wcfContentText;
    var PDFLib = global.PDFLib;
    var Name = PDFLib.PDFName.of('Contents');
    var raw = page.node.get(Name);
    if (raw == null) return (page.__wcfContentText = '');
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
    return (page.__wcfContentText = out);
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
        if (src.charAt(i + 1) === '<') { i += 2; continue; }
        var k = src.indexOf('>', i + 1);
        if (k < 0) k = n - 1;
        toks.push({ t: 'str', v: src.slice(i, k + 1) }); i = k + 1; continue;
      }
      if (c === '/') {
        var p = i + 1;
        while (p < n && !isWhite(src.charAt(p)) && !isDelim(src.charAt(p))) p++;
        toks.push({ t: 'name', v: src.slice(i + 1, p) }); i = p; continue;
      }
      if (c === '[' || c === ']' || c === '{' || c === '}') {
        toks.push({ t: 'sym', v: c }); i++; continue;
      }
      if (c === '>' || c === '{' || c === '}') { i++; continue; }
      var q = i;
      while (i < n && !isWhite(src.charAt(i)) && !isDelim(src.charAt(i))) i++;
      if (i === q) { i++; continue; }
      var word = src.slice(q, i);
      if (/^[-+]?(\d+\.?\d*|\.\d+)$/.test(word)) toks.push({ t: 'num', v: parseFloat(word) });
      else toks.push({ t: 'op', v: word });
    }
    return toks;
  }

  /* 2D 仿射变换矩阵 [a,b,c,d,e,f]：x'=a*x+c*y+e, y'=b*x+d*y+f
     mul(m, n) 返回「先应用 m、再应用 n」的合成矩阵（即 n ∘ m）。 */
  var IDENT = [1, 0, 0, 1, 0, 0];
  function mul(m, n) {
    return [
      n[0] * m[0] + n[2] * m[1], n[1] * m[0] + n[3] * m[1],
      n[0] * m[2] + n[2] * m[3], n[1] * m[2] + n[3] * m[3],
      n[0] * m[4] + n[2] * m[5] + n[4], n[1] * m[4] + n[3] * m[5] + n[5]
    ];
  }
  function apply(m, x, y) { return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]; }

  function pageResources(doc, page) {
    try {
      var PL = global.PDFLib;
      if (!PL || !page || !page.node) return null;
      var raw = page.node.get(PL.PDFName.of('Resources'));
      if (!raw) return (page.node.Resources ? page.node.Resources() : null) || null;
      var res = doc.context.lookup(raw);
      return res && typeof res.get === 'function' ? res : null;
    } catch (e) { return null; }
  }

  /* 解析内容流中的「文本预设宽度」：数字/拉丁约 0.55em，十六进制(常为 2 字节 CJK)
     按每字节 0.55em 估算（CJK 2 字节 ≈ 1.1em，略保守，避免裁掉右边缘）。 */
  function advance(raw, fontSize) {
    if (!raw) return 0;
    var units;
    if (raw.charAt(0) === '<') {
      var inner = raw.slice(1, -1).replace(/\s+/g, '');
      units = Math.max(1, inner.length / 2);
    } else {
      var chars = 0;
      for (var i = 1; i < raw.length - 1; i++) {
        if (raw.charAt(i) === '\\') i++;
        chars++;
      }
      units = Math.max(1, chars);
    }
    return units * 0.55 * fontSize;
  }

  /* 解析绘图坐标为内容点集合。
     关键：把「路径」暂存，只有被填充/描边(f/F/S/s/B/b)时才计入；
     遇到 clip(W/W*) 则丢弃该路径——真实发票开头常有整页 clip 路径，
     若误计入会把内容框撑成整页。文本 Tm/Td+Tj/TJ 直接计入，并按 CTM 变换到页面坐标。 */
  function scanCore(src, resources, doc, depth, ctmInit) {
    var toks = tokenize(src), pts = [], hasVector = false;
    var fontSize = 10, textX = 0, textY = 0, leading = 0;
    var ctm = (ctmInit || IDENT).slice(), ctmStack = [], path = [];
    var stack = [[]];

    function flushPath() {
      if (path.length) hasVector = true;
      for (var q = 0; q < path.length; q++) pts.push(path[q]);
      path = [];
    }
    function addTextPoint(x, y) { pts.push(apply(ctm, x, y)); }
    function showText(raw, moveLine) {
      if (moveLine) textY -= (leading || fontSize * 1.2);
      if (!raw) return;
      var w = advance(raw, fontSize);
      addTextPoint(textX, textY);
      addTextPoint(textX + w, textY);
      addTextPoint(textX + w, textY + fontSize);
      textX += w;
    }

    for (var i = 0; i < toks.length; i++) {
      var tk = toks[i];
      if (tk.t === 'sym') {
        if (tk.v === '[') stack.push([]);
        else if (tk.v === ']') {
          if (stack.length > 1) {
            var arrVals = stack.pop();
            stack[stack.length - 1].push({ t: 'arr', items: arrVals });
          }
        }
        continue;
      }
      if (tk.t !== 'op') { stack[stack.length - 1].push(tk); continue; }

      var op = tk.v, ops = stack[0];
      var nums = [];
      for (var oi = 0; oi < ops.length; oi++) {
        if (ops[oi].t === 'num') nums.push(ops[oi].v);
      }
      var m = nums.length;

      if (op === 'q') { ctmStack.push(ctm.slice()); }
      else if (op === 'Q') { ctm = ctmStack.length ? ctmStack.pop() : IDENT.slice(); }
      else if (op === 'cm' && m >= 6) {
        /* PDF：CTM' = M × CTM，即先应用 cm 矩阵再应用旧 CTM */
        ctm = mul(nums.slice(m - 6, m), ctm);
      } else if (op === 'BT') { textX = 0; textY = 0; leading = 0; }
      else if (op === 'Tf' && m >= 1) { fontSize = Math.abs(nums[m - 1]) || 10; }
      else if (op === 'TL' && m >= 1) { leading = nums[m - 1]; }
      else if (op === 'Tm' && m >= 6) {
        textX = nums[m - 2]; textY = nums[m - 1];
        addTextPoint(textX, textY);
      } else if ((op === 'Td' || op === 'TD') && m >= 2) {
        textX += nums[m - 2]; textY += nums[m - 1];
        if (op === 'TD') leading = -nums[m - 1];
        addTextPoint(textX, textY);
      } else if (op === 'T*') {
        textY -= (leading || fontSize * 1.2);
        addTextPoint(textX, textY);
      } else if (op === 'Tj' || op === "'" || op === '"') {
        var lastStr = null;
        for (var si = ops.length - 1; si >= 0; si--) {
          if (ops[si].t === 'str') { lastStr = ops[si]; break; }
        }
        showText(lastStr ? lastStr.v : null, op !== 'Tj');
      } else if (op === 'TJ') {
        var arrTok = null;
        for (var ai = ops.length - 1; ai >= 0; ai--) {
          if (ops[ai].t === 'arr') { arrTok = ops[ai]; break; }
        }
        if (arrTok) {
          for (var ii = 0; ii < arrTok.items.length; ii++) {
            var it = arrTok.items[ii];
            if (it.t === 'str') showText(it.v, false);
            else if (it.t === 'num') textX -= it.v * fontSize / 1000;
          }
        }
      } else if (op === 're' && m >= 4) {
        var x = nums[m - 4], y = nums[m - 3], w = nums[m - 2], h = nums[m - 1];
        path.push(apply(ctm, x, y), apply(ctm, x + w, y),
          apply(ctm, x + w, y + h), apply(ctm, x, y + h));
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
      } else if (op === 'Do' && resources && doc && depth < 3) {
        var nameTok = null;
        for (var ni = ops.length - 1; ni >= 0; ni--) {
          if (ops[ni].t === 'name') { nameTok = ops[ni]; break; }
        }
        if (nameTok) {
          try {
            var PL = global.PDFLib;
            var xobjs = resources.get(PL.PDFName.of('XObject'));
            var xdict = xobjs ? doc.context.lookup(xobjs) : null;
            if (xdict && typeof xdict.get === 'function') {
              var xref = xdict.get(PL.PDFName.of(nameTok.v));
              var xstream = xref ? doc.context.lookup(xref) : null;
              if (xstream && xstream.dict) {
                var subtype = xstream.dict.get(PL.PDFName.of('Subtype'));
                var st = subtype ? String(subtype) : '';
                if (st === '/Image') {
                  /* 图像 XObject 在单位正方形 [0,1]×[0,1] 内由 CTM 变换 */
                  pts.push(apply(ctm, 0, 0), apply(ctm, 1, 0), apply(ctm, 1, 1), apply(ctm, 0, 1));
                } else if (st === '/Form') {
                  var rawRes = xstream.dict.get(PL.PDFName.of('Resources'));
                  var formRes = rawRes ? doc.context.lookup(rawRes) : resources;
                  var fm = IDENT;
                  var mat = xstream.dict.get(PL.PDFName.of('Matrix'));
                  if (mat && typeof mat.asArray === 'function') {
                    var ma = mat.asArray();
                    if (ma.length >= 6) {
                      fm = ma.slice(0, 6).map(function (n) { return typeof n.asNumber === 'function' ? n.asNumber() : Number(n); });
                    }
                  }
                  var fsrc = bytesToString(PL.decodePDFRawStream(xstream).decode());
                  var sub = scanCore(fsrc, formRes, doc, depth + 1, mul(fm, ctm));
                  for (var pi = 0; pi < sub.points.length; pi++) pts.push(sub.points[pi]);
                  if (sub.hasVector) hasVector = true;
                }
              }
            }
          } catch (e) { /* XObject 解析失败不影响主判定 */ }
        }
      }
      stack = [[]];
    }
    return { points: pts, hasVector: hasVector };
  }

  function scanPoints(src, resources, doc) {
    return scanCore(src, resources || null, doc || null, 0, null);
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
      var resources = pageResources(doc, page);
      var scanned = scanPoints(src, resources, doc);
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
