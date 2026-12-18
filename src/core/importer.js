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

  function validate(file) {
    var name = (file.name || '').toLowerCase();
    var ext = name.slice(name.lastIndexOf('.') + 1);
    var ok = name.lastIndexOf('.') >= 0 && allowedExts().indexOf(ext) >= 0;
    if (!ok) return '不支持的格式：.' + ext;
    var lim = WCF.LIMITS;
    if (file.size > lim.maxFileBytes) return '单个文件超过 ' + lim.maxFileMB + 'MB 上限';
    return null;
  }

  function attach(opts) {
    var dropzone = opts.dropzone, input = opts.input, folderInput = opts.folderInput;
    var onFiles = opts.onFiles, onError = opts.onError;

    function handle(fileList) {
      var arr = Array.prototype.slice.call(fileList || []);
      var accepted = [], errors = [];
      arr.forEach(function (f) {
        var err = validate(f);
        if (err) errors.push(f.name + '：' + err);
        else accepted.push(f);
      });
      if (accepted.length + opts.getCount() > WCF.LIMITS.maxFiles) {
        errors.push('超过单批 ' + WCF.LIMITS.maxFiles + ' 个上限，超出部分已忽略');
        accepted = accepted.slice(0, Math.max(0, WCF.LIMITS.maxFiles - opts.getCount()));
      }
      if (errors.length && onError) errors.forEach(onError);
      if (accepted.length && onFiles) onFiles(accepted);
    }

    if (input) input.addEventListener('change', function () { handle(this.files); this.value = ''; });
    if (folderInput) folderInput.addEventListener('change', function () { handle(this.files); this.value = ''; });

    if (dropzone) {
      ['dragenter', 'dragover'].forEach(function (ev) {
        dropzone.addEventListener(ev, function (e) { e.preventDefault(); dropzone.classList.add('dragging'); });
      });
      ['dragleave', 'drop'].forEach(function (ev) {
        dropzone.addEventListener(ev, function (e) { e.preventDefault(); dropzone.classList.remove('dragging'); });
      });
      dropzone.addEventListener('drop', function (e) {
        if (e.dataTransfer && e.dataTransfer.files) handle(e.dataTransfer.files);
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
