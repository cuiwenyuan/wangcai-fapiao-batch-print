/* 内容边界检测（FR-02 自动裁边）
 * 主路径：纯 pdf-lib 解析内容流坐标（WCF.PdfBox），不依赖 pdf.js / canvas / worker，Lite 可用。
 * 兜底：pdf.js 离屏 canvas 渲染扫描非白像素（Standard/Pro 有 pdf.js 时）。 */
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

  /* canvas 兜底检测单页（仅 Standard/Pro 有 pdf.js 时） */
  async function detectByCanvas(bytes, pageNum, renderScale) {
    var pdfjs = global.pdfjsLib;
    if (!pdfjs) return null;
    try {
      var doc = await pdfjs.getDocument({ data: bytes.slice(0) }).promise;
      var page = await doc.getPage(pageNum || 1);
      var vp = page.getViewport({ scale: renderScale || 1.5 });
      var canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.floor(vp.width));
      canvas.height = Math.max(1, Math.floor(vp.height));
      var ctx = canvas.getContext('2d', { willReadFrequently: true });
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvasContext: ctx, viewport: vp }).promise;
      var box = scanBox(ctx.getImageData(0, 0, canvas.width, canvas.height));
      if (doc.destroy) doc.destroy();
      return box;
    } catch (e) {
      return null;
    }
  }

  /* 判断框是否「过小/无意义」：面积占比极小说明解析不可信，退回整页 */
  function sane(box) {
    return !!(box && box.w > 0.02 && box.h > 0.02 && box.w <= 1.001 && box.h <= 1.001);
  }

  /**
   * 检测一份 PDF 每一页的内容框（主入口）。
   * 返回数组 boxes[i]（归一化框或 null）。优先 pdf-lib，失败再 canvas 兜底。
   * @param {Uint8Array} bytes
   * @returns {Promise<Array>}
   */
  async function detectAll(bytes) {
    var boxes = [], usePdfBox = !!(global.PDFLib && WCF.PdfBox && WCF.PdfBox.detectFromDoc);
    var doc = null;
    if (usePdfBox) {
      try { doc = await global.PDFLib.PDFDocument.load(bytes.slice(0)); }
      catch (e) { doc = null; }
    }
    var pageCount = doc ? doc.getPageCount() : 0;
    if (!pageCount) {
      /* pdf-lib 加载失败或不可用时，尝试从 pdf.js 取页数 */
      if (!global.pdfjsLib) return [];
      try {
        var pdoc = await global.pdfjsLib.getDocument({ data: bytes.slice(0) }).promise;
        pageCount = pdoc.numPages;
        if (pdoc.destroy) pdoc.destroy();
      } catch (e) { return []; }
    }
    for (var pn = 1; pn <= pageCount; pn++) {
      var box = null;
      if (doc) {
        try { box = await WCF.PdfBox.detectFromDoc(doc, pn); } catch (e) { box = null; }
      }
      if (!sane(box)) box = await detectByCanvas(bytes, pn, 1.2);
      if (!sane(box)) box = null; /* 整页 */
      boxes.push(box);
    }
    return boxes;
  }

  WCF.ContentBox = {
    detectAll: detectAll,
    detectByCanvas: detectByCanvas,
    scanBox: scanBox,
    sane: sane
  };
})(typeof window !== 'undefined' ? window : globalThis);
