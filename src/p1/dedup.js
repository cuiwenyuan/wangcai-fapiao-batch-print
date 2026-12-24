/* 查重（FR-07）：按发票号码 + 金额指纹比对 */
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

  /* 已合并记录（Pro/Ultra）：本机只保存不可逆指纹（不含票号/金额明文与票面内容），可一键清除 */
  var MERGED_KEY = 'wcf.merged.v1', MERGED_MAX = 5000;
  function hashStr(s) {
    var h1 = 5381, h2 = 52711; s = String(s == null ? '' : s);
    for (var i = 0; i < s.length; i++) {
      var c = s.charCodeAt(i);
      h1 = (((h1 << 5) + h1) ^ c) >>> 0;
      h2 = (((h2 << 5) + h2) + c) >>> 0;
    }
    return ('00000000' + h1.toString(16)).slice(-8) + ('00000000' + h2.toString(16)).slice(-8);
  }
  function store() { try { return global.localStorage || null; } catch (e) { return null; } }
  function loadMerged() {
    var st = store();
    if (!st) return [];
    try {
      var a = JSON.parse(st.getItem(MERGED_KEY) || 'null');
      return Object.prototype.toString.call(a) === '[object Array]' ? a : [];
    } catch (e) { return []; }
  }
  function saveMerged(arr) {
    var st = store();
    if (!st) return false;
    try { st.setItem(MERGED_KEY, JSON.stringify(arr.slice(-MERGED_MAX))); return true; } catch (e) { return false; }
  }
  /* 有票号+金额按票据指纹哈希；无票号（如图片未校验）按文件名+大小哈希兜底 */
  function mergedKey(rec, name, size) {
    var fp = fingerprint(rec || {});
    return fp ? 'f:' + hashStr(fp) : (name ? 's:' + hashStr(String(name) + '|' + String(size == null ? '' : size)) : null);
  }
  function mergedAdd(items) {
    if (!items || !items.length) return false;
    var arr = loadMerged(), seen = {}, i, k;
    for (i = 0; i < arr.length; i++) seen[arr[i]] = 1;
    for (i = 0; i < items.length; i++) {
      var it = items[i] || {};
      k = mergedKey(it.record, it.name, it.size);
      if (k && !seen[k]) { arr.push(k); seen[k] = 1; }
    }
    return saveMerged(arr);
  }
  var MergedLog = {
    key: MERGED_KEY, hash: hashStr, keyOf: mergedKey, load: loadMerged, add: mergedAdd,
    count: function () { return loadMerged().length; },
    has: function (rec, name, size) {
      var k = mergedKey(rec, name, size);
      return !!k && loadMerged().indexOf(k) >= 0;
    },
    clear: function () {
      var st = store();
      if (st) { try { st.removeItem(MERGED_KEY); } catch (e) {} }
    }
  };
  WCF.Dedup = { fingerprint: fingerprint, markDuplicates: markDuplicates, parseLedger: parseLedger };
  WCF.MergedLog = MergedLog;
})(typeof window !== 'undefined' ? window : globalThis);
