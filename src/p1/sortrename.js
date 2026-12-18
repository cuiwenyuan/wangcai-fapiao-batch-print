/* 排序与重命名（FR-11）*/
(function (global) {
  'use strict';
  var WCF = global.WCF || (global.WCF = {});

  function sort(records, key) {
    var arr = records.slice();
    var getters = {
      date: function (r) { return r.date || ''; },
      amount: function (r) { return r.amount == null ? -Infinity : r.amount; },
      name: function (r) { return r.name || ''; }
    };
    var g = getters[key] || getters.name;
    arr.sort(function (a, b) {
      var x = g(a), y = g(b);
      return x < y ? -1 : x > y ? 1 : 0;
    });
    return arr;
  }

  /* 按发票字段生成文件名（清洗非法字符） */
  function rename(rec, pattern) {
    pattern = pattern || '{date}_{number}_{amount}';
    var map = {
      date: rec.date || '无日期',
      number: rec.number || '无票号',
      amount: rec.amount == null ? '无金额' : Number(rec.amount).toFixed(2),
      seller: rec.seller || '无销方',
      name: rec.name || '发票'
    };
    return pattern.replace(/\{(\w+)\}/g, function (m0, k) {
      return map[k] != null ? map[k] : m0;
    }).replace(/[\\/:*?"<>|]/g, '_');
  }

  WCF.SortRename = { sort: sort, rename: rename };
})(typeof window !== 'undefined' ? window : globalThis);
