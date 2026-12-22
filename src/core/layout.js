/* 拼版布局计算 · 纯函数，便于单元测试（FR-02）
 * 输入页数与版面参数，输出每个单元格在目标 PDF 页面中的矩形与变换。 */
(function (global) {
  'use strict';
  var WCF = global.WCF || (global.WCF = {});

  /* 纸张物理尺寸（PDF 点，1pt = 1/72 inch） */
  var PAPER = {
    A4: { w: 595.28, h: 841.89 },
    A5: { w: 419.53, h: 595.28 }
  };

  /* 默认参数（PRD FR-02） */
  var DEFAULTS = {
    paper: 'A4',
    orientation: 'portrait',
    marginMm: 5,
    gapMm: 2,
    scale: 0.95,
    scale4: 0.90,
    topOffsetPt: 20,
    cropLines: false,
    numbering: false
  };

  function mm2pt(mm) { return mm * 72 / 25.4; }

  /**
   * 计算拼版布局。
   * @param {object} o {pageCount, rows, cols, paper, orientation, marginMm, gapMm, scale, topOffsetPt, scale4}
   * @returns {object} {pageW,pageH,cellW,cellH,marginPt,gapPt,scale,cells:[{x,y,w,h,index,row,col}]}
   */
  function compute(o) {
    o = o || {};
    var rows = Math.max(1, o.rows | 0), cols = Math.max(1, o.cols | 0);
    var paper = PAPER[o.paper || DEFAULTS.paper] || PAPER.A4;
    var portrait = (o.orientation || DEFAULTS.orientation) !== 'landscape';
    var pageW = portrait ? paper.w : paper.h;
    var pageH = portrait ? paper.h : paper.w;
    var marginPt = mm2pt(o.marginMm == null ? DEFAULTS.marginMm : o.marginMm);
    var gapPt = mm2pt(o.gapMm == null ? DEFAULTS.gapMm : o.gapMm);
    var topOff = o.topOffsetPt == null ? DEFAULTS.topOffsetPt : o.topOffsetPt;

    /* 4 联默认用 0.90 缩放留白（仅在调用方未显式传 scale 时生效） */
    var scale;
    if (o.scale != null) scale = o.scale;
    else scale = (rows * cols === 4) ? DEFAULTS.scale4 : DEFAULTS.scale;

    var availW = pageW - 2 * marginPt - (cols - 1) * gapPt;
    var availH = pageH - 2 * marginPt - topOff - (rows - 1) * gapPt;
    /* 边距/间隙输入过大时 avail 可能为负；夹到 1pt 防止 drawPage 出现 NaN/负尺寸整页空白 */
    var cellW = Math.max(1, availW) / cols;
    var cellH = Math.max(1, availH) / rows;

    var cells = [];
    for (var i = 0; i < (o.pageCount | 0); i++) {
      /* 行号按每张目标纸取模：全局第 i 页可能落在第 2 张以后的 A4，
         若直接用 floor(i/cols) 作行号，y 会越过页面顶部变成负值，后续页全空白。 */
      var rGlobal = Math.floor(i / cols), c = i % cols;
      var r = rGlobal % rows;
      cells.push({
        index: i, row: r, col: c,
        x: marginPt + c * (cellW + gapPt),
        y: marginPt + topOff + (rows - 1 - r) * (cellH + gapPt),
        w: cellW, h: cellH
      });
    }
    return {
      pageW: pageW, pageH: pageH, marginPt: marginPt, gapPt: gapPt,
      cellW: cellW, cellH: cellH, scale: scale, rows: rows, cols: cols,
      cells: cells
    };
  }

  /* 预计 A4 张数：纯函数，供 UI 在生成预览前实时显示（FR-02） */
  function estimateSheets(o) {
    o = o || {};
    var total = Math.max(0, o.totalPages | 0);
    var rows = Math.max(1, o.rows | 0), cols = Math.max(1, o.cols | 0);
    if (o.dup) total *= 2; /* 一式两份：每页拼两遍 */
    return Math.ceil(total / (rows * cols));
  }

  /* 把单页源尺寸缩放到目标单元格内（等比居中），返回绘制矩形与缩放系数 */
  function fit(srcW, srcH, cell, scale) {
    var boxW = cell.w * scale, boxH = cell.h * scale;
    var s = Math.min(boxW / srcW, boxH / srcH);
    var drawW = srcW * s, drawH = srcH * s;
    return {
      x: cell.x + (cell.w - drawW) / 2,
      y: cell.y + (cell.h - drawH) / 2,
      w: drawW, h: drawH, scale: s
    };
  }

  WCF.Layout = { PAPER: PAPER, DEFAULTS: DEFAULTS, compute: compute, fit: fit, mm2pt: mm2pt, estimateSheets: estimateSheets };
})(typeof window !== 'undefined' ? window : globalThis);
