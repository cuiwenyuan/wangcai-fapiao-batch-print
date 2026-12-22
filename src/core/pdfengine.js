/* PDF 拼版引擎（FR-02 / FR-03）
 * 用 pdf-lib 复制源页面内容流做矢量变换，不栅格化，保证印章/二维码清晰。
 * 依赖全局 PDFLib（构建时内联）。 */
(function (global) {
  'use strict';
  var WCF = global.WCF || (global.WCF = {});

  function lib() {
    if (!global.PDFLib) throw new Error('PDFLib 未加载');
    return global.PDFLib;
  }

  /**
   * 把多份 PDF 拼成目标 PDF。
   * @param {Array<{bytes:Uint8Array,name:string,boxes?:Array}>} docs 每份源 PDF；boxes[i] 为第 i 页内容归一化框
   * @param {object} opts 版面参数：rows, cols, paper, orientation, marginMm, gapMm, scale, topOffsetPt,
   *                             cropLines, numbering, dup（一式两份）, autoCrop（自动裁边，默认 true）,
   *                             fitMode（填充方式：contain 适应 / cover 放大顶格 / shrink 只缩不放，默认 contain）
   * @returns {Promise<Uint8Array>} 拼版后的 PDF 字节
   */
  async function merge(docs, opts) {
    var PDFLib = lib();
    opts = opts || {};
    var rows = opts.rows || 2, cols = opts.cols || 1;
    var autoCrop = opts.autoCrop !== false;

    /* 1. 加载每个源文档，展开为页引用（携带该页内容框）；页数组缓存避免逐格重复 getPages() */
    var loaded = [], pageArrays = [], flat = [];
    for (var d = 0; d < docs.length; d++) {
      var doc = docs[d].doc || await PDFLib.PDFDocument.load(docs[d].bytes, { objectsPerTick: 1000 });
      loaded.push(doc);
      var pages = doc.getPages();
      pageArrays.push(pages);
      var n = pages.length;
      var boxes = (autoCrop && docs[d].boxes) ? docs[d].boxes : null;
      for (var p = 0; p < n; p++) {
        var box = boxes && boxes[p] ? boxes[p] : null;
        flat.push({ d: d, p: p, name: docs[d].name || ('第' + (flat.length + 1) + '张'), box: box });
      }
    }
    if (!flat.length) throw new Error('没有可拼版的页面');

    /* 一式两份：页序列重复一次 */
    if (opts.dup) flat = flat.concat(flat.map(function (x) {
      return { d: x.d, p: x.p, name: x.name, box: x.box };
    }));

    /* 2. 布局 */
    var layout = WCF.Layout.compute({
      pageCount: flat.length, rows: rows, cols: cols,
      paper: opts.paper, orientation: opts.orientation,
      marginMm: opts.marginMm, gapMm: opts.gapMm,
      scale: opts.scale, topOffsetPt: opts.topOffsetPt
    });

    /* 3. 输出文档 + 字体（仅编号时才需要嵌入字体） */
    var out = await PDFLib.PDFDocument.create();
    var font = opts.numbering ? await out.embedFont(PDFLib.StandardFonts.Helvetica) : null;
    var perSheet = rows * cols;
    var sheets = Math.ceil(flat.length / perSheet);
    /* 同一源页只 embedPage 一次并复用（一式两份/重复页可省一半以上嵌入开销） */
    var embedCache = {};

    async function embeddedFor(ref) {
      var key = ref.d + ':' + ref.p;
      if (!embedCache[key]) {
        embedCache[key] = await out.embedPage(pageArrays[ref.d][ref.p]);
      }
      return embedCache[key];
    }

    for (var s = 0; s < sheets; s++) {
      var sheet = out.addPage([layout.pageW, layout.pageH]);
      for (var k = 0; k < perSheet; k++) {
        var pi = s * perSheet + k;
        if (pi >= flat.length) break;
        var ref = flat[pi], cell = layout.cells[pi];

        /* 嵌入源页为 PDFEmbeddedPage（矢量），再绘制到目标页 —— drawPage 要求 EmbeddedPage，
           不能直接用 copyPages 返回的 PDFPage，否则运行时报 embeddedPage NaN。 */
        var embedded = await embeddedFor(ref);
        var sw = embedded.width, sh = embedded.height;

        /* 填充方式 + 自动裁边：按 fitMode 把内容框放入单元格（整页缩放 + 平移）。
           contain 适应 / cover 放大顶格 / shrink 只缩不放；三者均不裁切内容。 */
        var place = WCF.Crop.placement(sw, sh, ref.box, cell, layout.scale, opts.fitMode);
        sheet.drawPage(embedded, {
          x: place.x, y: place.y, width: place.width, height: place.height
        });

        /* 裁剪线（虚线居中） */
        if (opts.cropLines) {
          var dash = [4, 3];
          sheet.drawLine({ start: { x: cell.x, y: cell.y }, end: { x: cell.x + cell.w, y: cell.y },
            thickness: 0.5, color: { type: 'RGB', red: 0.7, green: 0.7, blue: 0.7 }, dashArray: dash });
          sheet.drawLine({ start: { x: cell.x, y: cell.y + cell.h }, end: { x: cell.x + cell.w, y: cell.y + cell.h },
            thickness: 0.5, color: { type: 'RGB', red: 0.7, green: 0.7, blue: 0.7 }, dashArray: dash });
          sheet.drawLine({ start: { x: cell.x, y: cell.y }, end: { x: cell.x, y: cell.y + cell.h },
            thickness: 0.5, color: { type: 'RGB', red: 0.7, green: 0.7, blue: 0.7 }, dashArray: dash });
          sheet.drawLine({ start: { x: cell.x + cell.w, y: cell.y }, end: { x: cell.x + cell.w, y: cell.y + cell.h },
            thickness: 0.5, color: { type: 'RGB', red: 0.7, green: 0.7, blue: 0.7 }, dashArray: dash });
        }
        /* 编号（便于与报销单核对） */
        if (opts.numbering) {
          sheet.drawText(String(pi + 1), {
            x: cell.x + 2, y: cell.y + cell.h - 12, size: 9, font: font,
            color: { type: 'RGB', red: 0.6, green: 0.1, blue: 0.1 }
          });
        }
      }
    }
    /* objectsPerTick: 默认 50 会让 save() 每 50 个对象 setTimeout(0) 一次（浏览器最小 4ms）；
       useObjectStreams:false 省掉对象流压缩/解包（20 页实测 167ms→71ms），
       代价仅约 4% 体积，拼版结果在 PDF 阅读器中完全等价 */
    return await out.save({ objectsPerTick: 1000, useObjectStreams: false });
  }

  WCF.PdfEngine = { merge: merge };
})(typeof window !== 'undefined' ? window : globalThis);
