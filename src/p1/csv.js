/* CSV 导出（FR-06）*/
(function (global) {
  'use strict';
  var WCF = global.WCF || (global.WCF = {});

  function quote(v) {
    var s = String(v == null ? '' : v);
    return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }

  function build(records, flags) {
    var head = ['序号', '开票日期', '发票号码', '发票代码', '销方', '购买方', '发票类型', '金额',
      '项目名称', '税收分类（报税口径）', '报销类别', '类别', '车次', '乘车人', '查重'];
    var rows = records.map(function (r, i) {
      return [i + 1, r.date || '', r.number || '', r.code || '', r.seller || '', r.buyer || '',
        WCF.Extract && WCF.Extract.invoiceTypeLabel ? WCF.Extract.invoiceTypeLabel(r) : (r.invoiceType || '未识别'),
        r.amount == null ? '' : r.amount,
        r.item || '', r.taxCategory || '', r.category || '',
        WCF.Extract && WCF.Extract.categoryLabel ? WCF.Extract.categoryLabel(r) : '数电发票',
        r.train || '', r.passenger || '',
        flags && flags[i] && flags[i].duplicate ? '重复' : '正常'].map(quote).join(',');
    });
    return '\ufeff' + head.map(quote).join(',') + '\n' + rows.join('\n');
  }

  function download(records, flags, name) {
    var blob = new Blob([build(records, flags)], { type: 'text/csv;charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url; a.download = name || ('旺财发票明细_' + WCF.stamp() + '.csv');
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 30000);
  }

  WCF.CSV = { build: build, download: download };
})(typeof window !== 'undefined' ? window : globalThis);
