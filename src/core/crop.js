/* 内容裁切与动态填充计算（FR-02 自动裁边）
 * 输入：源页尺寸、页面内实际内容的归一化边界框、目标单元格、缩放留白
 * 输出：drawPage 应使用的 {x, y, width, height}
 *
 * 原理：pdf-lib 的 drawPage 会把「整页」绘制到给定矩形。若内容只占页面的一部分
 * (content box)，我们把整页放大 k 倍并平移，使 content box 恰好等比填满单元格，
 * 其余页面空白被推到单元格之外（由 PDF 页面边界自然裁掉显示）。
 * 不修改源页、不依赖 setCropBox，矢量保真。 */
(function (global) {
  'use strict';
  var WCF = global.WCF || (global.WCF = {});

  /**
   * @param {number} pageW 源 PDF 页宽(pt)
   * @param {number} pageH 源 PDF 页高(pt)
   * @param {object|null} box 内容归一化框 {x,y,w,h}，左下原点；null/全页表示不裁
   * @param {object} cell 目标单元格 {x,y,w,h}
   * @param {number} scale 缩放留白(0~1)，如 0.95
   * @param {string} fitMode 填充方式：'contain' 适应 / 'cover' 放大顶格 / 'shrink' 只缩不放
   * @returns {object} {x,y,width,height,scale,k,fitMode,contentW,contentH,cropped}
   */
  function placement(pageW, pageH, box, cell, scale, fitMode) {
    scale = (scale == null || scale <= 0) ? 1 : scale;
    fitMode = fitMode || 'contain';
    var full = { x: 0, y: 0, w: 1, h: 1 };
    var b = box && box.w > 0.02 && box.h > 0.02 ? box : full;
    var boxWpt = b.w * pageW, boxHpt = b.h * pageH;

    /* 基础等比系数：带留白地放入单元格 */
    var targetBoxW = cell.w * scale, targetBoxH = cell.h * scale;
    var containK = Math.min(targetBoxW / boxWpt, targetBoxH / boxHpt);
    var k;

    if (fitMode === 'cover') {
      /* 放大：顶格适应——忽略 scale 留白，尽量贴满单元格；
         仍取 min 保证等比完整、不裁切任何内容（宽高比不匹配时留白而非切边）。 */
      k = Math.min(cell.w / boxWpt, cell.h / boxHpt);
    } else if (fitMode === 'shrink') {
      /* 缩小：只缩不放。内容框原始尺寸已不超过单元格时保持 1:1，不放大；
         超过单元格时才等比缩小到带留白放入。 */
      k = Math.min(1, containK);
    } else {
      /* 适应（默认）：等比放入，可大可小，带留白 */
      k = containK;
    }

    var drawW = pageW * k, drawH = pageH * k;

    /* 整页绘制原点：使内容框中心与单元格中心重合 */
    var boxCxPdf = (b.x + b.w / 2) * drawW;
    var boxCyPdf = (b.y + b.h / 2) * drawH;
    var cellCx = cell.x + cell.w / 2, cellCy = cell.y + cell.h / 2;
    var dx = cellCx - boxCxPdf, dy = cellCy - boxCyPdf;

    return {
      x: dx, y: dy, width: drawW, height: drawH,
      scale: scale, k: k, fitMode: fitMode,
      contentW: boxWpt * k, contentH: boxHpt * k,
      cropped: b !== full
    };
  }

  /**
   * 判断一个内容框是否「值得裁」：内容占比过小（如 < 70%）才裁，
   * 避免在本身就贴合的发票上做无意义放大导致边缘被切。
   */
  function worthCropping(box, threshold) {
    if (!box) return false;
    threshold = threshold || 0.72;
    return (box.w * box.h) < threshold;
  }

  WCF.Crop = { placement: placement, worthCropping: worthCropping };
})(typeof window !== 'undefined' ? window : globalThis);
