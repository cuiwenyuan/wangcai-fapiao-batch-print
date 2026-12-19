/* 主程序：串联导入 → 提取 → 查重 → 拼版 → 预览/导出/打印
 * 全部在浏览器内存中完成，零外发。 */
(function (global) {
  'use strict';
  var WCF = global.WCF || (global.WCF = {});

  var files = [];        /* [{uid,name,bytes:Uint8Array,size,record,flag}] */
  var mergedBytes = null; /* 最近一次拼版结果 */
  var previewUrl = null;
  var importQueue = Promise.resolve();
  var buildPromise = null;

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

  /* 作废最近拼版结果与预览（文件/选项/排序/清空变化后调用，避免下载/打印旧 PDF） */
  function invalidateMerged() {
    mergedBytes = null;
    if (previewUrl) {
      try { URL.revokeObjectURL(previewUrl); } catch (e) {}
      previewUrl = null;
    }
    var box = $('preview-box'), frame = $('preview-frame');
    if (box) box.hidden = true;
    if (frame) frame.removeAttribute('src');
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
      var cat = WCF.Extract && WCF.Extract.categoryOf ? WCF.Extract.categoryOf(f.record) : null;
      if (cat && cat !== '交通-铁路' && cat !== '交通-打车')
        pills += '<span class="pill cat">' + WCF.escapeHtml(cat) + '</span>';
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
      else if (/\.(png|jpe?g|webp|heic)$/.test(name) && WCF.FEATURES.formats) pages += 1;
    });
    var o = collectOpts();
    var sheets = WCF.Layout.estimateSheets({ totalPages: pages, rows: o.rows, cols: o.cols, dup: o.dup });
    el.innerHTML = '预计 <b>' + sheets + '</b> 张 ' + (o.paper || 'A4');
  }

  function onFiles(incoming) {
    importQueue = importQueue.then(function () { return handleFiles(incoming); })
      .catch(function (e) { addError('导入失败：' + ((e && e.message) || e)); });
    return importQueue;
  }

  async function handleFiles(incoming) {
    var added = [];
    for (var i = 0; i < incoming.length; i++) {
      var f = incoming[i];
      try {
        var buf = await f.arrayBuffer();
        var bytes = new Uint8Array(buf);
        var rec = { name: f.name, size: f.size, pageCount: 1 };
        var item = { uid: WCF.uid(), name: f.name, bytes: bytes, size: f.size, record: rec, file: f };
        files.push(item);
        added.push(item);
      } catch (e) {
        addError(f.name + '：读取失败 ' + e.message);
      }
    }
    if (!added.length) return;
    invalidateMerged();
    renderList();
    setStatus('正在识别 ' + added.length + ' 个文件…');
    await extractFiles(added);
    recomputeDuplicates();
    renderList();
    setStatus(files.length + ' 个文件已就绪');
  }

  /* 仅处理本批新增文件，避免每次导入都全量重跑识别/重复报错 */
  async function extractFiles(list) {
    for (var i = 0; i < list.length; i++) {
      var f = list[i];
      var lower = (f.name || '').toLowerCase();
      if (/\.ofd$/.test(lower)) {
        addError(f.name + '：OFD 为版式文件，暂仅支持识别入账；请从税务系统另存为 PDF 打印件后再拼版。');
        f.record.ofdOnly = true;
      } else if (/\.xml$/.test(lower) && WCF.Formats) {
        try {
          var text = new TextDecoder().decode(f.bytes);
          var rec = WCF.Formats.xmlToRecord(text);
          rec.name = f.name; rec.size = f.size; rec.pageCount = 1;
          f.record = rec;
        } catch (e) {
          addError(f.name + '：XML 解析失败 ' + ((e && e.message) || e));
        }
      } else if (/\.pdf$/.test(lower) && WCF.PdfText) {
        if (WCF.FEATURES.extract && WCF.Extract) {
          try {
            var info = await WCF.PdfText.inspect(f.bytes);
            var rec2 = WCF.Extract.parseText(info.text);
            if (WCF.Extract.applyFilenameHints) WCF.Extract.applyFilenameHints(rec2, f.name);
            rec2.name = f.name; rec2.size = f.size; rec2.pageCount = info.pageCount || 1;
            f.record = rec2;
          } catch (e) {
            /* 无文本层 / 加密 / 损坏：保留基础信息，清单不阻断拼版 */
            f.record.noText = true;
          }
        } else {
          /* Lite 不做识别，但仍统计页数供列表与预计张数使用 */
          try { f.record.pageCount = (await WCF.PdfText.countPages(f.bytes)) || 1; }
          catch (e) { f.record.noText = true; }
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
    invalidateMerged();
    recomputeDuplicates();
    renderList();
    setStatus('已删除 ' + removed.name + '，剩余 ' + files.length + ' 个文件');
  }

  function recomputeDuplicates() {
    if (!WCF.FEATURES.extract || !WCF.Dedup) return;
    var flags = WCF.Dedup.markDuplicates(files.map(function (f) { return f.record; }));
    files.forEach(function (f, i) { f.flag = flags[i]; });
  }

  function numberFrom(id, fallback) {
    var el = $(id);
    if (!el) return fallback;
    var v = parseFloat(el.value);
    return isFinite(v) ? v : fallback;
  }

  function intFrom(id, fallback) {
    var el = $(id);
    if (!el) return fallback;
    var v = parseInt(el.value, 10);
    return isFinite(v) ? v : fallback;
  }

  function collectOpts() {
    var presetEl = $('preset');
    var preset = presetEl ? presetEl.value : '2';
    var rows, cols;
    if (preset === 'custom') {
      rows = Math.max(1, intFrom('rows', 1));
      cols = Math.max(1, intFrom('cols', 1));
    } else {
      var p = WCF.PRESETS[preset] || WCF.PRESETS['2'];
      rows = p.rows; cols = p.cols;
    }
    var dupEl = $('dup');
    return {
      rows: rows, cols: cols,
      paper: $('paper') ? $('paper').value : 'A4',
      orientation: $('orientation') ? $('orientation').value : 'portrait',
      marginMm: numberFrom('marginMm', 5),
      gapMm: numberFrom('gapMm', 2),
      topOffsetPt: numberFrom('topOffsetPt', 20),
      cropLines: !!($('cropLines') && $('cropLines').checked),
      numbering: !!($('numbering') && $('numbering').checked),
      dup: !!(WCF.FEATURES.pro && dupEl && dupEl.checked),
      autoCrop: !!($('autoCrop') && $('autoCrop').checked),
      fitMode: $('fitMode') ? $('fitMode').value : 'contain'
    };
  }

  /* 按文件当前顺序生成拼版输入：PDF 与图片都保留顺序，避免排序后图片总被排到末尾 */
  async function collectInputDocs() {
    var docs = [];
    for (var i = 0; i < files.length; i++) {
      var f = files[i], lower = (f.name || '').toLowerCase();
      if (/\.pdf$/.test(lower)) {
        docs.push({ bytes: f.bytes, name: f.name, boxes: f.boxes });
      } else if (/\.(png|jpe?g|webp|heic)$/.test(lower) && WCF.FEATURES.formats && WCF.Formats && global.PDFLib) {
        try {
          var imgPdf = await WCF.Formats.imagesToPdf([f.file || f]);
          docs.push({ bytes: imgPdf, name: f.name });
        } catch (e) {
          addError(f.name + '：图片转 PDF 失败 ' + ((e && e.message) || e));
        }
      }
    }
    return docs;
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

  function build() {
    if (buildPromise) return buildPromise;
    buildPromise = doBuild().then(function (v) { buildPromise = null; return v; },
      function (e) { buildPromise = null; throw e; });
    return buildPromise;
  }

  async function doBuild() {
    if (!files.length) { setStatus('请先导入发票文件', true); return null; }
    var opts = collectOpts();
    await ensureBoxes();
    setStatus('正在拼版…');
    var docs = await collectInputDocs();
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
    if (!sel || !rows || !cols) return;
    function layoutChanged() { invalidateMerged(); updateEstimate(); }
    sel.addEventListener('change', function () {
      if (sel.value === 'custom') { layoutChanged(); return; }
      var p = WCF.PRESETS[sel.value];
      if (p) { rows.value = p.rows; cols.value = p.cols; }
      layoutChanged();
    });
    rows.addEventListener('input', layoutChanged);
    cols.addEventListener('input', layoutChanged);
    ['paper', 'orientation', 'marginMm', 'gapMm', 'topOffsetPt', 'fitMode', 'dup',
      'autoCrop', 'cropLines', 'numbering'].forEach(function (id) {
      var el = $(id);
      if (el) el.addEventListener('change', layoutChanged);
    });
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
    /* 排序：下拉选择即触发；按记录字段排序（文件对象本身只有 name，date/amount 在 record 内） */
    $('sort-key') && $('sort-key').addEventListener('change', function () {
      var key = this.value || 'date';
      var wrapped = files.map(function (f) {
        var r = f.record || {};
        return { __file: f, date: r.date, amount: r.amount, name: f.name };
      });
      files = WCF.SortRename.sort(wrapped, key).map(function (x) { return x.__file; });
      invalidateMerged();
      recomputeDuplicates();
      renderList();
    });
    $('btn-reimburse') && $('btn-reimburse').addEventListener('click', async function () {
      if (!files.length) { setStatus('请先导入发票文件', true); return; }
      try {
        setStatus('正在生成报销单…');
        var key = $('reimburse-tpl') ? $('reimburse-tpl').value : 'expense';
        var data = WCF.Reimburse.buildRows(files.map(function (f) { return f.record; }), key);
        var pdf = await WCF.Reimburse.toPdf(data);
        await ensureBoxes();
        var docs = (await collectInputDocs()).concat([{ bytes: pdf, name: '报销单' }]);
        mergedBytes = await WCF.PdfEngine.merge(docs, collectOpts());
        showPreview(mergedBytes);
        setStatus('报销单已生成 · ' + WCF.fmtSize(mergedBytes.length));
      } catch (e) {
        setStatus('生成报销单失败：' + e.message, true);
      }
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
      files = [];
      invalidateMerged();
      var errBox = $('error-list');
      if (errBox) errBox.textContent = '';
      renderList();
      setStatus('已清空');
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
