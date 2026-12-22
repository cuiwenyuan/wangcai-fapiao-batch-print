/* 文件导入层（FR-01）
 * 拖拽 / 点击 / 文件夹选择；仅内存驻留 File 引用；拒绝项明确提示。 */
(function (global) {
  'use strict';
  var WCF = global.WCF || (global.WCF = {});

  var ACCEPT = '.pdf,.ofd,.xml,.jpg,.jpeg,.png,.webp,.heic';

  function allowedExts() {
    if (WCF.ACCEPT && WCF.ACCEPT.length) return WCF.ACCEPT;
    return ACCEPT.split(',').map(function (s) { return s.slice(1); });
  }

  /* 后缀提取：小写、无点；无后缀返回空串 */
  function extOf(file) {
    var name = (file && file.name || '').toLowerCase();
    var i = name.lastIndexOf('.');
    return i >= 0 ? name.slice(i + 1) : '';
  }

  function isAllowedExt(ext) {
    return !!ext && allowedExts().indexOf(ext) >= 0;
  }

  function extLabel(ext) {
    return ext ? '.' + ext : '（无后缀）';
  }

  function validate(file) {
    var ext = extOf(file);
    if (!isAllowedExt(ext)) return '不支持的格式：' + extLabel(ext);
    var lim = WCF.LIMITS;
    if (file.size > lim.maxFileBytes) return '单个文件超过 ' + lim.maxFileMB + 'MB 上限';
    return null;
  }

  function attach(opts) {
    var dropzone = opts.dropzone, input = opts.input, folderInput = opts.folderInput;
    var onFiles = opts.onFiles, onError = opts.onError;

    /* source: 'folder' 选择文件夹时先按后缀白名单排除，不支持的后缀不逐个报错，只汇总一次；
       其余入口（选择文件/拖拽）对不支持后缀逐项明确提示。 */
    function handle(fileList, source) {
      var arr = Array.prototype.slice.call(fileList || []);
      var accepted = [], errors = [], skipped = null;
      arr.forEach(function (f) {
        var ext = extOf(f);
        if (!isAllowedExt(ext)) {
          if (source === 'folder') {
            var label = extLabel(ext);
            if (!skipped) skipped = { count: 0, byExt: {}, order: [] };
            skipped.count++;
            if (!skipped.byExt[label]) { skipped.byExt[label] = 0; skipped.order.push(label); }
            skipped.byExt[label]++;
          } else {
            errors.push(f.name + '：不支持的格式：' + extLabel(ext));
          }
          return;
        }
        var err = validate(f);
        if (err) errors.push(f.name + '：' + err);
        else accepted.push(f);
      });
      if (skipped) {
        var parts = skipped.order.slice(0, 5).map(function (k) { return k + '×' + skipped.byExt[k]; });
        if (skipped.order.length > 5) parts.push('等 ' + skipped.order.length + ' 类');
        errors.push('文件夹中已按后缀过滤 ' + skipped.count + ' 个不支持的文件（' + parts.join('、') + '）');
      }
      if (accepted.length + opts.getCount() > WCF.LIMITS.maxFiles) {
        errors.push('超过单批 ' + WCF.LIMITS.maxFiles + ' 个上限，超出部分已忽略');
        accepted = accepted.slice(0, Math.max(0, WCF.LIMITS.maxFiles - opts.getCount()));
      }
      if (errors.length && onError) errors.forEach(onError);
      if (accepted.length && onFiles) onFiles(accepted);
    }

    if (input) input.addEventListener('change', function () { handle(this.files, 'files'); this.value = ''; });
    if (folderInput) folderInput.addEventListener('change', function () { handle(this.files, 'folder'); this.value = ''; });

    if (dropzone) {
      ['dragenter', 'dragover'].forEach(function (ev) {
        dropzone.addEventListener(ev, function (e) { e.preventDefault(); dropzone.classList.add('dragging'); });
      });
      ['dragleave', 'drop'].forEach(function (ev) {
        dropzone.addEventListener(ev, function (e) { e.preventDefault(); dropzone.classList.remove('dragging'); });
      });
      dropzone.addEventListener('drop', function (e) {
        if (e.dataTransfer && e.dataTransfer.files) handle(e.dataTransfer.files, 'files');
      });
      dropzone.addEventListener('click', function (e) {
        /* 点击内部按钮（选择文件/选择文件夹）时由其自身处理，避免冒泡再弹一次文件框 */
        var t = e.target;
        if (t && t.closest && t.closest('button,input,a,label')) return;
        if (input) input.click();
      });
    }
  }

  WCF.Importer = { attach: attach, validate: validate, ACCEPT: ACCEPT };
})(typeof window !== 'undefined' ? window : globalThis);
