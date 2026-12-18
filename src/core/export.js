/* 打印 / 导出（FR-03）*/
(function (global) {
  'use strict';
  var WCF = global.WCF || (global.WCF = {});

  function toBlob(bytes) {
    return new Blob([bytes], { type: 'application/pdf' });
  }

  function download(bytes, name) {
    var url = URL.createObjectURL(toBlob(bytes));
    var a = document.createElement('a');
    a.href = url;
    a.download = name || ('旺财发票拼版_' + WCF.stamp() + '.pdf');
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 30000);
  }

  /* 打印：把拼版结果放进隐藏 iframe 触发浏览器打印（打印前由 UI 预览确认） */
  function print(bytes) {
    var url = URL.createObjectURL(toBlob(bytes));
    var iframe = document.getElementById('wcf-print-frame');
    if (!iframe) {
      iframe = document.createElement('iframe');
      iframe.id = 'wcf-print-frame';
      iframe.style.display = 'none';
      document.body.appendChild(iframe);
    }
    iframe.onload = function () {
      try {
        iframe.contentWindow.focus();
        iframe.contentWindow.print();
      } catch (e) {
        window.open(url, '_blank');
      }
    };
    iframe.src = url;
    setTimeout(function () { URL.revokeObjectURL(url); }, 60000);
  }

  WCF.Exporter = { download: download, print: print, toBlob: toBlob };
})(typeof window !== 'undefined' ? window : globalThis);
