/* 内容边界检测（FR-02 自动裁边）
 * 主路径：纯 pdf-lib 解析内容流坐标（WCF.PdfBox），不依赖 pdf.js / canvas / worker，Lite 可用。
 * 兜底：若环境额外提供 pdf.js，则同一文档只加载一次并复用渲染（不再逐页重载整份 PDF）。 */
(function (global) {
  'use strict';
  var WCF = global.WCF || (global.WCF = {});

  /* 扫描 ImageData，返回非白内容归一化框 {x,y,w,h}，左下原点（canvas 兜底用） */
  function scanBox(imageData, threshold) {
    var data = imageData.data, W = imageData.width, H = imageData.height;
    threshold = threshold || 250;
    var minX = W, minY = H, maxX = -1, maxY = -1;
    for (var y = 0; y < H; y += 1) {
      for (var x = 0; x < W; x += 1) {
        var i = (y * W + x) * 4;
        var r = data[i], g = data[i + 1], b = data[i + 2];
        if (r < threshold || g < threshold || b < threshold) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }
    if (maxX < 0) return null;
    return {
      x: minX / W,
      y: (H - 1 - maxY) / H,
      w: (maxX - minX + 1) / W,
      h: (maxY - minY + 1) / H
    };
  }

  /* 用已加载的 pdf.js 文档渲染单页并扫描（复用文档，避免逐页重新 getDocument） */
  async function detectPageByCanvas(pdoc, pageNum, renderScale) {
    if (!pdoc || typeof document === 'undefined') return null;
    try {
      var page = await pdoc.getPage(pageNum || 1);
      var vp = page.getViewport({ scale: renderScale || 1.5 });
      var canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.floor(vp.width));
      canvas.height = Math.max(1, Math.floor(vp.height));
      var ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) return null;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvasContext: ctx, viewport: vp }).promise;
      return scanBox(ctx.getImageData(0, 0, canvas.width, canvas.height));
    } catch (e) {
      return null;
    }
  }

  /* canvas 兜底检测单页（独立调用入口；仅环境有 pdf.js 时生效） */
  async function detectByCanvas(bytes, pageNum, renderScale) {
    var pdfjs = global.pdfjsLib;
    if (!pdfjs) return null;
    var pdoc = null;
    try {
      pdoc = await pdfjs.getDocument({ data: bytes.slice(0) }).promise;
      return await detectPageByCanvas(pdoc, pageNum, renderScale);
    } catch (e) {
      return null;
    } finally {
      if (pdoc && pdoc.destroy) pdoc.destroy();
    }
  }

  /* 判断框是否「过小/无意义」：面积占比极小说明解析不可信，退回整页 */
  function sane(box) {
    return !!(box && box.w > 0.02 && box.h > 0.02 && box.w <= 1.001 && box.h <= 1.001);
  }

  /**
   * 检测一份 PDF 每一页的内容框（主入口）。
   * 返回数组 boxes[i]（归一化框或 null）。优先 pdf-lib，失败再 canvas 兜底（如有 pdf.js）。
   * @param {Uint8Array} bytes
   * @returns {Promise<Array>}
   */
  async function detectAll(bytes) {
    var doc = null;
    if (global.PDFLib) {
      try { doc = await global.PDFLib.PDFDocument.load(bytes, { objectsPerTick: 1000 }); } catch (e) { doc = null; }
    }
    if (doc) return detectAllFromDoc(doc, bytes);
    /* pdf-lib 无法解析（损坏/加密）时用 pdf.js 取页数并逐页 canvas 兜底 */
    if (!global.pdfjsLib) return [];
    var pdoc = null, boxes = [], pageCount = 0;
    try {
      pdoc = await global.pdfjsLib.getDocument({ data: bytes.slice(0) }).promise;
      pageCount = pdoc.numPages;
    } catch (e) { return []; }
    for (var pn = 1; pn <= pageCount; pn++) boxes.push(await detectPageByCanvas(pdoc, pn, 1.2));
    if (pdoc.destroy) pdoc.destroy();
    return boxes;
  }

  /** 从已加载的 pdf-lib 文档检测每页内容框（调用方复用同一份文档，省去重复解析） */
  async function detectAllFromDoc(doc, bytes) {
    var boxes = [], pdoc = null;
    if (!doc) return [];
    var pageCount = doc.getPageCount();
    for (var pn = 1; pn <= pageCount; pn++) {
      var box = null;
      try { box = await WCF.PdfBox.detectFromDoc(doc, pn); } catch (e) { box = null; }
      if (!sane(box) && global.pdfjsLib) {
        if (!pdoc) {
          if (!bytes) break;
          try { pdoc = await global.pdfjsLib.getDocument({ data: bytes.slice(0) }).promise; }
          catch (e) { pdoc = null; }
        }
        if (pdoc) box = await detectPageByCanvas(pdoc, pn, 1.2);
      }
      if (!sane(box)) box = null; /* 整页 */
      boxes.push(box);
    }
    if (pdoc && pdoc.destroy) pdoc.destroy();
    return boxes;
  }

  WCF.ContentBox = {
    detectAll: detectAll,
    detectAllFromDoc: detectAllFromDoc,
    detectByCanvas: detectByCanvas,
    scanBox: scanBox,
    sane: sane
  };
})(typeof window !== 'undefined' ? window : globalThis);
