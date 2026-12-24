/* 财务四表 Excel 导出（FR-12）：明细台账 + 报销分类汇总 + 报税分类汇总 + 查重核查表
 * 生成极简 XLSX（内联，不依赖 SheetJS）：用 SpreadsheetML 2003 XML，
 * 浏览器可下载为 .xls，Excel/WPS 可直接打开，体积近乎为零。 */
(function (global) {
  'use strict';
  var WCF = global.WCF || (global.WCF = {});

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>]/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c];
    });
  }

  function cell(v, numeric) {
    return '<Cell><Data ss:Type="' + (numeric && typeof v === 'number' ? 'Number' : 'String') + '">' +
      esc(v) + '</Data></Cell>';
  }

  function sheet(name, header, rows, numericCols) {
    var head = '<Row>' + header.map(function (h) { return cell(h, false); }).join('') + '</Row>';
    var body = rows.map(function (r) {
      return '<Row>' + r.map(function (v, i) {
        return cell(v, (numericCols || []).indexOf(i) >= 0);
      }).join('') + '</Row>';
    }).join('');
    return '<Worksheet ss:Name="' + esc(name) + '"><Table>' + head + body + '</Table></Worksheet>';
  }

  function categoryOf(r) {
    return WCF.Extract && WCF.Extract.categoryOf ? WCF.Extract.categoryOf(r) :
      (r.isTrain ? '交通-铁路' : (r.isRide ? '交通-打车' : '其他'));
  }
  function typeOf(r) {
    return WCF.Extract && WCF.Extract.categoryLabel ? WCF.Extract.categoryLabel(r) :
      (r.isTrain ? '铁路电子客票' : (r.isRide ? '打车发票' : '增值税数电票'));
  }
  function invoiceTypeOf(r) {
    return WCF.Extract && WCF.Extract.invoiceTypeLabel ? WCF.Extract.invoiceTypeLabel(r) :
      (r.invoiceType || (r.isTrain ? '铁路电子客票' : (r.isFlight ? '航空运输电子客票行程单' : '未识别')));
  }

  /** 生成四表工作簿 XML 字符串 */
  function buildWorkbook(records, flags) {
    var detail = records.map(function (r, i) {
      return [i + 1, r.date || '', r.number || '', r.seller || '', r.buyer || '',
        invoiceTypeOf(r),
        r.amount == null ? '' : r.amount,
        r.item || '', r.taxCategory || '', categoryOf(r), typeOf(r),
        flags && flags[i] && flags[i].duplicate ? '重复' : '正常'];
    });
    var catMap = {}, catCount = {};
    records.forEach(function (r) {
      var k = categoryOf(r);
      catMap[k] = (catMap[k] || 0) + (r.amount || 0);
      catCount[k] = (catCount[k] || 0) + 1;
    });
    var cats = Object.keys(catMap).map(function (k) {
      return [k, Number(catMap[k].toFixed(2)), catCount[k] || 0];
    });
    var taxMap = {}, taxCount = {};
    records.forEach(function (r) {
      var k = r.taxCategory || '未分类';
      taxMap[k] = (taxMap[k] || 0) + (r.amount || 0);
      taxCount[k] = (taxCount[k] || 0) + 1;
    });
    var taxCats = Object.keys(taxMap).map(function (k) {
      return [k, Number(taxMap[k].toFixed(2)), taxCount[k] || 0];
    });
    var dups = [];
    if (flags) flags.forEach(function (f, i) {
      if (f.duplicate) dups.push([i + 1, records[i].number || '', records[i].amount == null ? '' : records[i].amount,
        '与第' + (f.firstIndex + 1) + '张重复']);
    });

    return '<?xml version="1.0"?>' +
      '<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" ' +
      'xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">' +
      '<Worksheet ss:Name="明细台账"><Table>' +
      '<Row>' + ['序号', '开票日期', '发票号码', '销方', '购买方', '发票类型', '金额', '项目名称', '税收分类（报税口径）', '报销类别', '类别', '查重'].map(function (h) { return cell(h, false); }).join('') + '</Row>' +
      detail.map(function (r) { return '<Row>' + r.map(function (v, i) { return cell(v, i === 6); }).join('') + '</Row>'; }).join('') +
      '</Table></Worksheet>' +
      sheet('报销分类汇总', ['报销类别', '金额合计', '票数'], cats, [1, 2]) +
      sheet('报税分类汇总', ['税收分类（报税口径）', '金额合计', '票数'], taxCats, [1, 2]) +
      sheet('查重核查表', ['序号', '发票号码', '金额', '说明'], dups, [2]) +
      '</Workbook>';
  }

  function download(records, flags, name) {
    var xml = buildWorkbook(records, flags);
    var blob = new Blob(['\ufeff' + xml], { type: 'application/vnd.ms-excel' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = name || ('旺财发票台账_' + WCF.stamp() + '.xls');
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 30000);
  }

  WCF.Excel = { buildWorkbook: buildWorkbook, download: download };
})(typeof window !== 'undefined' ? window : globalThis);
