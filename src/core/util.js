/* 旺财发票打印助手 · 通用工具与命名空间
 * 内联进单文件 HTML；不产生任何网络请求。 */
(function (global) {
  'use strict';
  var WCF = global.WCF || (global.WCF = {});

  WCF.VERSION = '__WCF_VERSION__';
  WCF.FEATURES = global.__WCF_FEATURES__ || {};

  WCF.mm2pt = function (mm) { return mm * 72 / 25.4; };
  WCF.fmtSize = function (bytes) {
    if (bytes < 1024) return bytes + ' B';
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
    return (bytes / 1024 / 1024).toFixed(2) + ' MB';
  };
  WCF.escapeHtml = function (s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  };
  WCF.$ = function (sel, root) { return (root || document).querySelector(sel); };
  WCF.$$ = function (sel, root) {
    return Array.prototype.slice.call((root || document).querySelectorAll(sel));
  };
  WCF.stamp = function () {
    var d = new Date(), p = function (n) { return String(n).padStart(2, '0'); };
    return d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + '_' +
      p(d.getHours()) + p(d.getMinutes()) + p(d.getSeconds());
  };
  WCF.uid = (function () {
    var n = 0;
    return function () { return 'wcf-' + (++n) + '-' + Date.now().toString(36); };
  })();
  WCF.debounce = function (fn, wait) {
    var t = null;
    return function () {
      var self = this, args = arguments;
      clearTimeout(t);
      t = setTimeout(function () { fn.apply(self, args); }, wait || 120);
    };
  };

  /* 版面预设：键为「合1」数 */
  WCF.PRESETS = {
    '1': { rows: 1, cols: 1, label: '1 合 1' },
    '2': { rows: 2, cols: 1, label: '2 合 1（上下）' },
    '3': { rows: 3, cols: 1, label: '3 合 1' },
    '4': { rows: 2, cols: 2, label: '4 合 1（2×2）' },
    '6': { rows: 2, cols: 3, label: '6 合 1' },
    '10': { rows: 2, cols: 5, label: '10 合 1' }
  };

  /* 版本限制（单文件按档 1/3/5/10MB / 单批份数按档）：由 build.pl 注入，未注入时用默认值（Ultra 档上限） */
  WCF.LIMITS = global.__WCF_LIMITS__ || { maxFileBytes: 10 * 1024 * 1024, maxFileMB: 10, maxFiles: 500 };

  /* 按版本允许的扩展名（与界面 accept 一致）：由 build.pl 按档注入，未注入时全格式 */
  var acceptRaw = global.__WCF_ALLOWED_EXTS__ || '.pdf,.ofd,.xml,.jpg,.jpeg,.png,.webp,.heic';
  WCF.ACCEPT = String(acceptRaw).split(',').map(function (s) {
    return s.trim().replace(/^\./, '').toLowerCase();
  }).filter(function (s) { return !!s; });
})(typeof window !== 'undefined' ? window : globalThis);
