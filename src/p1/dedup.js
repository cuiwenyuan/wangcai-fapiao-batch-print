/* 查重（FR-07）：按发票号码 + 金额指纹比对（Standard/Pro/Ultra 共用，仅批内内存） */
(function (global) {
  'use strict';
  var WCF = global.WCF || (global.WCF = {});

  function fingerprint(rec) {
    var n = String(rec.number || '').trim();
    /* 必须同时有发票号码：缺号码时仅凭金额会把同价的不同发票误判为重复 */
    if (!n) return null;
    var a = rec.amount == null ? '' : Number(rec.amount).toFixed(2);
    return n + '|' + a;
  }

  /** 返回每张记录的重复标记数组 */
  function markDuplicates(records) {
    var seen = {}, flags = [];
    records.forEach(function (rec, i) {
      var fp = fingerprint(rec);
      if (fp && seen[fp] != null) {
        flags[i] = { duplicate: true, firstIndex: seen[fp] };
      } else {
        flags[i] = { duplicate: false, firstIndex: -1 };
        if (fp) seen[fp] = i;
      }
    });
    return flags;
  }

  /** 导入本地历史台账（CSV 文本）合并查重键 */
  function parseLedger(csv) {
    var out = [];
    String(csv || '').split(/\r?\n/).forEach(function (line) {
      if (!line.trim()) return;
      var cols = line.split(',');
      out.push({ number: (cols[0] || '').trim(), amount: parseFloat(cols[1]) });
    });
    return out;
  }

  WCF.Dedup = { fingerprint: fingerprint, markDuplicates: markDuplicates, parseLedger: parseLedger };
})(typeof window !== 'undefined' ? window : globalThis);
