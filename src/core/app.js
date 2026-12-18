/* 主程序：串联导入 → 提取 → 查重 → 拼版 → 预览/导出/打印
 * 全部在浏览器内存中完成，零外发。 */
(function (global) {
  'use strict';
  var WCF = global.WCF || (global.WCF = {});

  var files = [];        /* [{uid,name,bytes:Uint8Array,size,record,flag}] */
  var mergedBytes = null; /* 最近一次拼版结果 */
  var previewUrl = null;

  function $(id) { return document.getElementById(id); }

  function setStatus(msg, isError) {
    var el = $('status');
    if (el) { el.textContent = msg; el.style.color = isError ? 'var(--red)' : 'var(--muted)'; }
  }

  function addError(msg) {
    var box = $('error-list');
    if (!box) return;
    var d = document.createElement('div');
    d.textContent = '⚠ ' + msg;
    box.appendChild(d);
  }

  function renderList() {
    var list = $('file-list');
    if (!list) return;
    list.innerHTML = '';
    var pages = 0;
    files.forEach(function (f) {
      pages += (f.record && f.record.pageCount) || 1;
      var row = document.createElement('div');
      row.className = 'file-row' + (f.flag && f.flag.duplicate ? ' dup' : '');
      var pills = '';
      if (f.record && f.record.isTrain) pills += '<span class="pill train">火车票</span>';
      else if (f.record && f.record.isRide) pills += '<span class="pill ride">打车</span>';
      if (f.flag && f.flag.duplicate) pills += '<span class="pill dup">重复</span>';
      var amt = f.record && f.record.amount != null ? ' · ¥' + f.record.amount.toFixed(2) : '';
      row.innerHTML = '<span>' + WCF.escapeHtml(f.name) + pills + '</span>' +
        '<span class="meta">' + WCF.fmtSize(f.size) + amt +
        '<button type="button" class="row-del" data-uid="' + f.uid + '" title="删除这份发票">✕</button></span>';
      list.appendChild(row);
    });
    $('file-count').textContent = String(files.length);
    $('file-pages').textContent = String(pages);
    updateEstimate();
  }

  /* 生成预览前实时估算将产生的 A4/A5 张数（FR-02）：
     PDF 按提取到的页数（Lite 无识别则按每文件 1 页）、图片每张 1 页、OFD/XML 不参与拼版；一式两份翻倍 */
  function updateEstimate() {
    var el = $('sheet-estimate');
    if (!el) return;
    if (!files.length) { el.innerHTML = ''; return; }
    var pages = 0;
    files.forEach(function (f) {
      var name = (f.name || '').toLowerCase();
      if (/\.pdf$/.test(name)) pages += (f.record && f.record.pageCount) || 1;
      else if (/\.(png|jpe?g|webp|heic)$/i.test(name) && WCF.FEATURES.formats) pages += 1;
    });
    var o = collectOpts();
    var sheets = WCF.Layout.estimateSheets({ totalPages: pages, rows: o.rows, cols: o.cols, dup: o.dup });
    el.innerHTML = '预计 <b>' + sheets + '</b> 张 ' + (o.paper || 'A4');
  }

  async function onFiles(incoming) {
    for (var i = 0; i < incoming.length; i++) {
      var f = incoming[i];
      try {
        var buf = await f.arrayBuffer();
        var bytes = new Uint8Array(buf);
        var rec = { name: f.name, size: f.size, pageCount: 1 };
        files.push({ uid: WCF.uid(), name: f.name, bytes: bytes, size: f.size, record: rec, file: f });
      } catch (e) {
        addError(f.name + '：读取失败 ' + e.message);
      }
    }
    await extractAll();
    recomputeDuplicates();
    renderList();
    setStatus(files.length + ' 个文件已就绪');
  }

  async function extractAll() {
    if (!WCF.FEATURES.extract || !WCF.Extract) return;   /* Lite 不做识别 */
    var pdfjs = global.pdfjsLib;
    for (var i = 0; i < files.length; i++) {
      var f = files[i];
      var lower = f.name.toLowerCase();
      if (/\.ofd$/.test(lower)) {
        addError(f.name + '：OFD 为版式文件，暂仅支持识别入账；请从税务系统另存为 PDF 打印件后再拼版。');
        f.record.ofdOnly = true;
      } else if (/\.xml$/.test(lower) && WCF.Formats) {
        try {
          var text = new TextDecoder().decode(f.bytes);
          var rec = WCF.Formats.xmlToRecord(text);
          rec.name = f.name; rec.size = f.size; rec.pageCount = 1;
          f.record = rec;
        } catch (e) {}
      } else if (pdfjs) {
        try {
          var doc = await pdfjs.getDocument({ data: f.bytes.slice(0) }).promise;
          f.record.pageCount = doc.numPages;
          var page = await doc.getPage(1);
          var tc = await page.getTextContent();
          var text = tc.items.map(function (it) { return it.str; }).join(' ');
          var rec2 = WCF.Extract.parseText(text);
          rec2.name = f.name; rec2.size = f.size; rec2.pageCount = doc.numPages;
          f.record = rec2;
        } catch (e) {
          /* 无文本层 / 加密 / 损坏：保留基础信息，清单不阻断拼版 */
          f.record.noText = true;
        }
      }
    }
  }

  /* 单行删除：移除一份发票，作废旧拼版结果，重算查重并刷新列表/估算 */
  function removeFile(uid) {
    var removed = null;
    for (var i = 0; i < files.length; i++) {
      if (files[i].uid === uid) { removed = files.splice(i, 1)[0]; break; }
    }
    if (!removed) return;
    mergedBytes = null;
    recomputeDuplicates();
    renderList();
    setStatus('已删除 ' + removed.name + '，剩余 ' + files.length + ' 个文件');
  }

  function recomputeDuplicates() {
    if (!WCF.FEATURES.extract || !WCF.Dedup) return;
    var flags = WCF.Dedup.markDuplicates(files.map(function (f) { return f.record; }));
    files.forEach(function (f, i) { f.flag = flags[i]; });
  }

  function collectOpts() {
    var preset = $('preset').value;
    var rows, cols;
    if (preset === 'custom') {
      rows = parseInt($('rows').value, 10) || 1;
      cols = parseInt($('cols').value, 10) || 1;
    } else {
      var p = WCF.PRESETS[preset] || WCF.PRESETS['2'];
      rows = p.rows; cols = p.cols;
    }
    return {
      rows: rows, cols: cols,
      paper: $('paper').value, orientation: $('orientation').value,
      marginMm: parseFloat($('marginMm').value),
      gapMm: parseFloat($('gapMm').value),
      topOffsetPt: parseFloat($('topOffsetPt').value),
      cropLines: $('cropLines').checked, numbering: $('numbering').checked,
      duplex: $('dup').checked, gray: $('gray').checked,
      dup: WCF.FEATURES.pro && $('dup').checked,
      autoCrop: $('autoCrop') ? $('autoCrop').checked : false,
      fitMode: $('fitMode') ? $('fitMode').value : 'contain'
    };
  }

  function pdfDocs() {
    /* 只对 PDF 做矢量拼版；OFD/XML 仅用于识别入账，需从税务系统另存 PDF 打印件后再拼版 */
    return files.filter(function (f) { return /\.pdf$/i.test(f.name); })
      .map(function (f) { return { bytes: f.bytes, name: f.name, boxes: f.boxes }; });
  }

  /* 确保需要裁边的 PDF 都有内容框（幂等，检测一次后缓存）。
     纯 pdf-lib 检测，Lite/Standard/Pro 均可用，不依赖 pdf.js/worker/canvas。 */
  async function ensureBoxes() {
    if (!$('autoCrop') || !$('autoCrop').checked || !WCF.ContentBox) return;
    var need = files.filter(function (f) { return /\.pdf$/i.test(f.name) && !f.boxes; });
    if (!need.length) return;
    setStatus('正在识别发票内容边界…');
    for (var i = 0; i < need.length; i++) {
      var f = need[i];
      try { f.boxes = await WCF.ContentBox.detectAll(f.bytes); }
      catch (e) { f.boxes = []; }
    }
  }

  async function build() {
    if (!files.length) { setStatus('请先导入发票文件', true); return null; }
    setStatus('正在拼版…');
    var opts = collectOpts();
    await ensureBoxes();
    var docs = pdfDocs();
    /* 图片先转成 PDF 再进入拼版（放在空 PDF 检查之前，纯图片批次也能拼版） */
    var imgDocs = files.filter(function (f) { return /\.(png|jpe?g|webp|heic)$/i.test(f.name); });
    if (WCF.FEATURES.formats && imgDocs.length && WCF.Formats && global.PDFLib) {
      try {
        var imgPdf = await WCF.Formats.imagesToPdf(imgDocs.map(function (f) { return f.file; }));
        docs.push({ bytes: imgPdf, name: '图片' });
      } catch (e) {
        addError('图片转 PDF 失败：' + e.message);
      }
    }
    if (!docs.length) {
      setStatus('没有可拼版的 PDF：OFD/XML 仅识别入账，请从税务系统另存 PDF 打印件后再拼版', true);
      return null;
    }
    try {
      mergedBytes = await WCF.PdfEngine.merge(docs, opts);
      setStatus('拼版完成 · ' + WCF.fmtSize(mergedBytes.length));
      return mergedBytes;
    } catch (e) {
      setStatus('拼版失败：' + e.message, true);
      return null;
    }
  }

  function showPreview(bytes) {
    var box = $('preview-box'), frame = $('preview-frame');
    if (!box || !frame) return;
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    previewUrl = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
    frame.src = previewUrl;
    box.hidden = false;
    $('preview-meta').textContent = '（打印请用右侧按钮，设置见「打印设置」）';
  }

  function bindPreset() {
    var sel = $('preset'), rows = $('rows'), cols = $('cols');
    if (!sel) return;
    sel.addEventListener('change', function () {
      if (sel.value === 'custom') { updateEstimate(); return; }
      var p = WCF.PRESETS[sel.value];
      if (p) { rows.value = p.rows; cols.value = p.cols; }
      updateEstimate();
    });
    rows.addEventListener('input', updateEstimate);
    cols.addEventListener('input', updateEstimate);
    $('paper') && $('paper').addEventListener('change', updateEstimate);
    $('dup') && $('dup').addEventListener('change', updateEstimate);
  }

  function bindFinancial() {
    if (!WCF.FEATURES.extract) return;
    $('btn-csv') && $('btn-csv').addEventListener('click', function () {
      WCF.CSV.download(files.map(function (f) { return f.record; }));
    });
    $('btn-excel') && $('btn-excel').addEventListener('click', function () {
      WCF.Excel.download(files.map(function (f) { return f.record; }),
        files.map(function (f) { return f.flag; }));
    });
    /* 排序：下拉选择即触发，无需单独按钮 */
    $('sort-key') && $('sort-key').addEventListener('change', function () {
      files = WCF.SortRename.sort(files, this.value || 'date');
      recomputeDuplicates(); renderList();
    });
    $('btn-reimburse') && $('btn-reimburse').addEventListener('click', async function () {
      var key = $('reimburse-tpl') ? $('reimburse-tpl').value : 'expense';
      var data = WCF.Reimburse.buildRows(files.map(function (f) { return f.record; }), key);
      var pdf = await WCF.Reimburse.toPdf(data);
      var docs = pdfDocs().concat([{ bytes: pdf, name: '报销单' }]);
      mergedBytes = await WCF.PdfEngine.merge(docs, collectOpts());
      showPreview(mergedBytes);
    });
  }

  function init() {
    WCF.Privacy.install();
    /* 自动裁边三版均可用（纯 pdf-lib 检测），不再隐藏开关 */
    WCF.Importer.attach({
      dropzone: $('dropzone'), input: $('file-input'), folderInput: $('folder-input'),
      onFiles: onFiles, onError: addError,
      getCount: function () { return files.length; }
    });
    $('btn-pick').addEventListener('click', function () { $('file-input').click(); });
    $('btn-pick-folder').addEventListener('click', function () { $('folder-input').click(); });
    /* 单行删除（事件委托：列表行由 renderList 重建） */
    $('file-list') && $('file-list').addEventListener('click', function (e) {
      var btn = e.target && e.target.closest ? e.target.closest('.row-del') : null;
      if (btn) removeFile(btn.getAttribute('data-uid'));
    });
    $('btn-clear').addEventListener('click', function () {
      files = []; mergedBytes = null; renderList(); setStatus('已清空');
      WCF.Privacy.reset();
    });
    $('btn-preview').addEventListener('click', async function () {
      var b = await build(); if (b) showPreview(b);
    });
    $('btn-download').addEventListener('click', async function () {
      var b = mergedBytes || await build();
      if (b) WCF.Exporter.download(b);
    });
    $('btn-print').addEventListener('click', async function () {
      var b = mergedBytes || await build();
      if (b) WCF.Exporter.print(b);
    });
    /* 预览区工具条：打印（复用最近一次拼版结果）与打印设置提示开关 */
    $('btn-preview-print') && $('btn-preview-print').addEventListener('click', async function () {
      var b = mergedBytes || await build();
      if (b) WCF.Exporter.print(b);
    });
    $('btn-preview-settings') && $('btn-preview-settings').addEventListener('click', function () {
      var p = $('print-settings'); if (p) p.hidden = !p.hidden;
    });
    $('btn-selfcheck').addEventListener('click', function () {
      var p = $('panel-selfcheck'); p.hidden = !p.hidden;
      WCF.Privacy.renderPanel();
    });
    bindPreset();
    bindFinancial();
    renderList();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})(typeof window !== 'undefined' ? window : globalThis);
