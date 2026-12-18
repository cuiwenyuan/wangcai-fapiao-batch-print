/* 格式扩展（FR-09）：数电票 XML 结构化解析 / OFD 页面图像 / 图片转 PDF
 * 依赖全局 PDFLib。所有解析在本地完成。 */
(function (global) {
  'use strict';
  var WCF = global.WCF || (global.WCF = {});

  function xmlToRecord(xml) {
    var doc = new DOMParser().parseFromString(xml, 'application/xml');
    if (doc.getElementsByTagName('parsererror').length) {
      throw new Error('XML 格式错误');
    }
    function pick(tags) {
      for (var i = 0; i < tags.length; i++) {
        var nodes = doc.getElementsByTagName(tags[i]);
        if (nodes.length && nodes[0].textContent) return nodes[0].textContent.trim();
      }
      return null;
    }
    var amount = pick(['金额合计', '价税合计', 'Amount', 'amount']);
    return {
      number: pick(['发票号码', 'InvoiceNumber', 'invoiceNo']),
      code: pick(['发票代码']),
      date: pick(['开票日期', 'IssueDate', 'issueDate']),
      seller: pick(['销方名称', '销售方名称', 'SellerName']),
      buyer: pick(['购方名称', '购买方名称', 'BuyerName']),
      amount: amount ? parseFloat(String(amount).replace(/[,¥￥]/g, '')) : null,
      isTrain: /铁路|客票/.test(xml),
      source: 'xml'
    };
  }

  /* 图片转 PDF（Canvas → PNG → PDFLib embedPng），JPG/PNG/WebP */
  async function imagesToPdf(images) {
    var PDFLib = global.PDFLib;
    if (!PDFLib) throw new Error('PDFLib 未加载');
    var out = await PDFLib.PDFDocument.create();
    for (var i = 0; i < images.length; i++) {
      var img = images[i];
      var buf = await img.arrayBuffer();
      var uint = new Uint8Array(buf);
      var pdfImg;
      var name = (img.name || '').toLowerCase();
      if (/\.png$/.test(name)) pdfImg = await out.embedPng(uint);
      else if (/\.jpe?g$/.test(name)) pdfImg = await out.embedJpg(uint);
      else {
        /* WebP/HEIC：先走 Canvas 转 PNG */
        var bitmap = await createImageBitmap(img);
        var canvas = document.createElement('canvas');
        canvas.width = bitmap.width; canvas.height = bitmap.height;
        canvas.getContext('2d').drawImage(bitmap, 0, 0);
        if (bitmap.close) bitmap.close();
        var dataUrl = canvas.toDataURL('image/png');
        var bin = atob(dataUrl.split(',')[1]);
        var arr = new Uint8Array(bin.length);
        for (var b = 0; b < bin.length; b++) arr[b] = bin.charCodeAt(b);
        pdfImg = await out.embedPng(arr);
      }
      var page = out.addPage([pdfImg.width, pdfImg.height]);
      page.drawImage(pdfImg, { x: 0, y: 0, width: pdfImg.width, height: pdfImg.height });
    }
    return await out.save();
  }

  WCF.Formats = { xmlToRecord: xmlToRecord, imagesToPdf: imagesToPdf };
})(typeof window !== 'undefined' ? window : globalThis);
