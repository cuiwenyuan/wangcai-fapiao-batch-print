/* 报销单（FR-08 / 决策项 F：内置费用、差旅两套模板）*/
(function (global) {
  'use strict';
  var WCF = global.WCF || (global.WCF = {});

  var TEMPLATES = {
    expense: {
      name: '费用报销单',
      fields: ['报销人', '部门', '报销日期', '费用事由', '金额合计']
    },
    travel: {
      name: '差旅费报销单',
      fields: ['姓名', '部门', '出差事由', '出差起止日期', '交通费', '住宿费', '金额合计']
    }
  };

  function buildRows(records, tplKey) {
    var tpl = TEMPLATES[tplKey] || TEMPLATES.expense;
    var total = records.reduce(function (s, r) { return s + (r.amount || 0); }, 0);
    function catOf(r) {
      return WCF.Extract && WCF.Extract.categoryOf ? WCF.Extract.categoryOf(r) :
        (r.isTrain ? '交通-铁路' : (r.isRide ? '交通-打车' : '其他'));
    }
    var traffic = ['交通-铁路', '交通-打车', '交通-飞机', '交通-公交客运', '交通-加油', '交通-通行费', '交通-货运'];
    var rows = tpl.fields.map(function (f) {
      var v;
      if (/金额合计/.test(f)) v = Number(total.toFixed(2));
      else if (/交通费/.test(f)) v = Number(records.filter(function (r) { return traffic.indexOf(catOf(r)) >= 0; })
        .reduce(function (s, r) { return s + (r.amount || 0); }, 0).toFixed(2));
      else if (/住宿费/.test(f)) v = Number(records.filter(function (r) { return catOf(r) === '住宿费'; })
        .reduce(function (s, r) { return s + (r.amount || 0); }, 0).toFixed(2));
      else v = '';
      return [f, v];
    });
    return { title: tpl.name, rows: rows, total: Number(total.toFixed(2)) };
  }

  /* 用 canvas 把表单渲染成 PNG（系统字体正常显示中文），再嵌入 PDF。
     pdf-lib 内置字体只有 WinAnsi 编码，直接 drawText 中文会抛
     `WinAnsi cannot encode`（此前生成报销单必崩），故不再走内嵌字体路径。 */
  function renderFormPng(data) {
    if (typeof document === 'undefined') return null;
    var W = 595.28, H = 841.89, scale = 2;
    var canvas = document.createElement('canvas');
    canvas.width = Math.round(W * scale);
    canvas.height = Math.round(H * scale);
    var ctx = canvas.getContext('2d');
    if (!ctx) return null;
    var X = function (v) { return v * scale; };
    var Y = function (v) { return (H - v) * scale; };
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#111111';
    ctx.textBaseline = 'alphabetic';
    ctx.font = (18 * scale) + 'px sans-serif';
    ctx.fillText(String(data.title || '报销单'), X(50), Y(790));
    ctx.font = (11 * scale) + 'px sans-serif';
    var y = 750;
    data.rows.forEach(function (r) {
      ctx.fillText(String(r[0]) + '：' + String(r[1] == null ? '' : r[1]), X(50), Y(y));
      y -= 22;
    });
    ctx.font = (13 * scale) + 'px sans-serif';
    ctx.fillText('金额合计：' + data.total, X(50), Y(y - 10));
    return canvas.toDataURL('image/png');
  }

  /* 生成报销单 PDF（与发票合并由调用方把两份 PDF 传给 PdfEngine.merge） */
  async function toPdf(data) {
    var PDFLib = global.PDFLib;
    var out = await PDFLib.PDFDocument.create();
    var page = out.addPage([595.28, 841.89]);
    var png = null;
    try { png = renderFormPng(data); } catch (e) { png = null; }
    if (png) {
      var img = await out.embedPng(png);
      page.drawImage(img, { x: 0, y: 0, width: 595.28, height: 841.89 });
    } else {
      /* 兜底（无 canvas，如 Node 测试环境）：只绘制 ASCII 文本，
         非可编码字符跳过，绝不触发 WinAnsi 编码异常 */
      var font = await out.embedFont(PDFLib.StandardFonts.Helvetica);
      var ascii = function (s) { return /^[\x20-\x7e]*$/.test(String(s)); };
      if (ascii(data.title)) page.drawText(String(data.title), { x: 50, y: 790, size: 18, font: font });
      var y = 750;
      data.rows.forEach(function (r) {
        var line = String(r[0]) + ':' + String(r[1] == null ? '' : r[1]);
        if (ascii(line)) page.drawText(line, { x: 50, y: y, size: 11, font: font });
        y -= 22;
      });
      var totalLine = 'Total: ' + data.total;
      if (ascii(totalLine)) page.drawText(totalLine, { x: 50, y: y - 10, size: 13, font: font });
    }
    return await out.save();
  }

  WCF.Reimburse = { TEMPLATES: TEMPLATES, buildRows: buildRows, toPdf: toPdf };
})(typeof window !== 'undefined' ? window : globalThis);
