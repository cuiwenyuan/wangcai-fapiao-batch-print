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
    /* 数电票 XML 常带命名空间前缀（如 <d:发票号码>），按 localName 匹配更稳 */
    var nodes = [];
    try { nodes = Array.prototype.slice.call(doc.getElementsByTagName('*')); } catch (e) { nodes = []; }
    function local(n) { return String(n.localName || n.nodeName || '').replace(/^.*:/, ''); }
    function pick(tags) {
      for (var i = 0; i < tags.length; i++) {
        for (var j = 0; j < nodes.length; j++) {
          if (local(nodes[j]) !== tags[i] && String(nodes[j].nodeName || '') !== tags[i]) continue;
          var v = String(nodes[j].textContent || nodes[j].nodeValue || '').trim();
          if (v) return v;
        }
      }
      return null;
    }
    function asAmount(v) {
      return v ? parseFloat(String(v).replace(/[,¥￥\s]/g, '')) : null;
    }
    var raw = String(xml || '');
    var number = pick(['发票号码', 'InvoiceNumber', 'InvoiceNo', 'invoiceNo']);
    var item = pick(['项目名称', '货物或应税劳务、服务名称', 'ItemName', '商品名称']);
    var taxCode = pick(['税收分类编码', '商品和服务税收分类编码', 'TaxCode']);
    var taxShort = pick(['税收分类简称', '商品和服务税收分类简称', 'TaxShorthand']);
    var parsed = WCF.Extract && WCF.Extract.parseItem ?
      WCF.Extract.parseItem('', item) : { item: item || '', shorthand: taxShort || '' };
    if (taxShort) parsed.shorthand = taxShort;
    var category = item && WCF.Extract && WCF.Extract.categoryFromText ?
      WCF.Extract.categoryFromText(item) :
      (WCF.Extract && WCF.Extract.categoryFromText ?
        WCF.Extract.categoryFromText(raw + ' ' + (number || '')) : null);
    var taxCategory = WCF.Extract && WCF.Extract.classifyTax ?
      WCF.Extract.classifyTax(parsed, raw, { item: item || '', taxShorthand: taxShort || '' }) : '';
    /* 与 extract.js 同口径：行业大类词不能作为打车/火车票的判据 */
    var isTrain = /铁路电子客票|中国铁路|铁路旅客|火车票|车次/.test(raw);
    var isRide = /滴滴|出租车|网约车|出行人|打车|代驾/.test(raw);
    var isFlight = /航空运输电子客票行程单|电子行程单|航班|民航/.test(raw);
    var invoiceType = WCF.Extract && WCF.Extract.invoiceType
      ? WCF.Extract.invoiceType(raw, { isTrain: isTrain, isRide: isRide, isFlight: isFlight })
      : (/增值税专用发票|专用发票/.test(raw) ? '增值税专用发票'
        : (/普通发票/.test(raw) ? '增值税普通发票' : ''));
    return {
      number: number,
      code: pick(['发票代码', 'InvoiceCode', 'invoiceCode']),
      date: pick(['开票日期', 'IssueDate', 'issueDate', 'kprq']),
      seller: pick(['销售方名称', '销方名称', 'SellerName', 'sellerName', 'xfmc']),
      buyer: pick(['购买方名称', '购方名称', 'BuyerName', 'buyerName', 'gfmc']),
      amount: asAmount(pick(['价税合计', '合计金额', '金额合计', 'TotalAmount', 'Amount', 'amount', '合计'])),
      tax: asAmount(pick(['税额', '增值税税额', 'TaxAmount', 'tax'])),
      item: parsed.item || item || '',
      taxShorthand: parsed.shorthand || taxShort || '',
      taxCode: taxCode || '',
      taxCategory: taxCategory,
      invoiceType: invoiceType,
      remark: pick(['备注', 'Remark']),
      drawer: pick(['开票人', 'Drawer']),
      passenger: pick(['旅客姓名', '乘车人', '旅客', 'Passenger']),
      flight: pick(['航班号', '航班', 'FlightNo']),
      route: pick(['行程', '航线', 'Route']),
      fare: asAmount(pick(['票价', 'Fare'])),
      fuelFee: asAmount(pick(['燃油附加费', 'FuelSurcharge'])),
      civilFund: asAmount(pick(['民航发展基金', 'CivilAviationFund'])),
      vin: pick(['车辆识别代号', '车架号码', 'VIN']),
      isTrain: isTrain,
      isRide: isRide,
      isFlight: isFlight,
      category: category,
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
