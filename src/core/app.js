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
  var epoch = 0;          /* 清空后作废仍在进行的导入/拼版任务 */
  var reimburseOnlyBytes = null;   /* 仅报销单 PDF（不含发票） */
  var reimburseMergedBytes = null; /* 报销单 + 发票合并 PDF 快照 */
  var reimburseMeta = null;        /* { templateName, invoiceCount } */
  var lightboxUrl = null;          /* 单文件预览 blob URL（关闭时释放） */

  function $(id) { return document.getElementById(id); }

  function setStatus(msg, isError) {    var el = $('status');
    if (el) { el.textContent = msg; el.style.color = isError ? 'var(--red)' : 'var(--muted)'; }
  }

  /* 批量识别进度条：开始显示 0/N，每完成一个文件推进，结束后保留「识别完成 + 用时」 */
  function progressStart(total) {
    var box = $('extract-progress');
    if (!box) return;
    box.hidden = false;
    box.classList.remove('done');
    var label = $('extract-progress-label');
    if (label) label.textContent = '正在识别（本地 OCR 较慢，请稍候）…';
    var cnt = $('extract-progress-count');
    if (cnt) cnt.textContent = '0 / ' + total;
    var nm = $('extract-progress-name');
    if (nm) nm.textContent = '';
    var fill = $('extract-progress-fill');
    if (fill) fill.style.width = '0%';
  }

  function progressWorking(done, total, name) {
    var box = $('extract-progress');
    if (!box || box.hidden) return;
    box.classList.remove('done');
    var label = $('extract-progress-label');
    if (label) label.textContent = '正在识别（本地 OCR 较慢，请稍候）…';
    var cnt = $('extract-progress-count');
    if (cnt) cnt.textContent = Math.min(done + 1, total) + ' / ' + total;
    var nm = $('extract-progress-name');
    if (nm) nm.textContent = name ? '当前：' + name : '';
    var fill = $('extract-progress-fill');
    if (fill) fill.style.width = (total ? Math.round(done / total * 100) : 0) + '%';
  }

  function progressStep(done, total) {
    var box = $('extract-progress');
    if (!box || box.hidden) return;
    var cnt = $('extract-progress-count');
    if (cnt) cnt.textContent = done + ' / ' + total;
    var fill = $('extract-progress-fill');
    if (fill) fill.style.width = (total ? Math.round(done / total * 100) : 100) + '%';
  }

  function progressDone(total, elapsedMs) {
    var box = $('extract-progress');
    if (!box) return;
    box.hidden = false;
    box.classList.add('done');
    var label = $('extract-progress-label');
    if (label) label.textContent = '识别完成';
    var cnt = $('extract-progress-count');
    if (cnt) cnt.textContent = total + ' / ' + total;
    var nm = $('extract-progress-name');
    if (nm) nm.textContent = '共 ' + total + ' 个文件，用时 ' + (elapsedMs / 1000).toFixed(1) + ' 秒';
    var fill = $('extract-progress-fill');
    if (fill) fill.style.width = '100%';
  }

  function hideProgress() {
    var box = $('extract-progress');
    if (box) box.hidden = true;
  }

  function clearMergedSkipNotices() {
    var box = $('error-list');
    if (!box) return;
    Array.prototype.slice.call(box.children).forEach(function (d) {
      if (d.className && /(^|\s)merged-skip(\s|$)/.test(d.className)) box.removeChild(d);
    });
  }
  function addError(msg, info) {
    var box = $('error-list');
    if (!box) return null;
    var d = document.createElement('div');
    if (info) {
      d.className = 'info';
      d.textContent = msg;
    } else {
      d.textContent = '⚠ ' + msg;
    }
    box.appendChild(d);
    return d;
  }

  /* 无文件时禁用所有依赖发票的操作按钮，避免空列表仍能下载/导出/打印 */
  function syncActionButtons() {
    var has = files.length > 0;
    ['btn-preview', 'btn-download', 'btn-print', 'btn-preview-print',
      'btn-csv', 'btn-excel', 'btn-reimburse', 'btn-reimburse-only'].forEach(function (id) {
      var el = $(id);
      if (!el) return;
      el.disabled = !has;
      if (!has) el.title = '请先导入发票文件';
      else el.removeAttribute('title');
    });
  }

  /* 分版本步骤引导完成态：数字由 data-step 提供，完成后变绿勾 */
  function updateStep(id, done) {
    var el = $(id);
    if (!el) return;
    el.classList.toggle('done', !!done);
    var no = el.querySelector('.step-no');
    if (no) no.textContent = done ? '✓' : (el.getAttribute('data-step') || '');
  }

  /* 作废最近拼版结果与预览（文件/选项/排序/清空变化后调用，避免下载/打印旧 PDF） */
  function invalidateMerged() {
    mergedBytes = null;
    clearReimburseResult();
    updateStep('step-preview', false);
    if (previewUrl) {
      try { URL.revokeObjectURL(previewUrl); } catch (e) {}
      previewUrl = null;
    }
    var box = $('preview-box'), frame = $('preview-frame');
    if (box) box.hidden = true;
    if (frame) frame.removeAttribute('src');
  }

  /* 单文件点击预览：图片走 blob 图片，PDF 走浏览器内置查看器（blob iframe） */
  function closeLightbox() {
    var lb = $('lightbox');
    if (lb) lb.hidden = true;
    var img = $('lightbox-img'), frame = $('lightbox-frame'), tip = $('lightbox-tip');
    if (img) { img.hidden = true; img.removeAttribute('src'); }
    if (frame) { frame.hidden = true; frame.removeAttribute('src'); }
    if (tip) { tip.hidden = true; tip.textContent = ''; }
    if (lightboxUrl) {
      try { URL.revokeObjectURL(lightboxUrl); } catch (e) {}
      lightboxUrl = null;
    }
  }

  function previewFile(f) {
    if (!f || !f.bytes) return;
    var lb = $('lightbox');
    if (!lb) return;
    var lower = (f.name || '').toLowerCase();
    var isPdf = /\.pdf$/.test(lower);
    var isImg = /\.(png|jpe?g|webp|heic)$/.test(lower);
    closeLightbox();
    if (!isPdf && !isImg) {
      setStatus('该格式暂不支持在线预览：' + f.name + '（可拼版后查看）', true);
      return;
    }
    var nameEl = $('lightbox-name');
    if (nameEl) nameEl.textContent = f.name + ' · ' + WCF.fmtSize(f.size);
    lb.hidden = false;
    var img = $('lightbox-img'), frame = $('lightbox-frame'), tip = $('lightbox-tip');
    if (isImg) {
      if (/\.heic$/.test(lower)) {
        if (tip) { tip.textContent = 'HEIC 图片浏览器暂不支持直接预览，可拼版后在 PDF 中查看。'; tip.hidden = false; }
        return;
      }
      var mime = /\.png$/.test(lower) ? 'image/png' : /\.webp$/.test(lower) ? 'image/webp' : 'image/jpeg';
      lightboxUrl = URL.createObjectURL(new Blob([f.bytes], { type: mime }));
      if (img) { img.src = lightboxUrl; img.hidden = false; }
    } else {
      lightboxUrl = URL.createObjectURL(new Blob([f.bytes], { type: 'application/pdf' }));
      if (frame) { frame.src = lightboxUrl; frame.hidden = false; }
    }
  }

  function renderList() {
    var list = $('file-list');
    if (!list) return;
    list.innerHTML = '';
    var pages = 0, suspects = 0, totalAmount = 0, amountCount = 0;
    files.forEach(function (f) {
      pages += (f.record && f.record.pageCount) || 1;
      if (f.suspect) suspects++;
      var rowAmt = f.record && typeof f.record.amount === 'number' && isFinite(f.record.amount) ? f.record.amount : null;
      if (rowAmt != null) { totalAmount += rowAmt; amountCount++; }
      var row = document.createElement('div');
      row.className = 'file-row' + (f.flag && f.flag.duplicate ? ' dup' : '');
      row.setAttribute('data-uid', f.uid);
      var rec0 = f.record || {};
      var assess0 = f.assessment;
      var assessSuspect = !!(f.suspect || (assess0 && assess0.status === 'suspect'));
      var assessUnknown = !assessSuspect && !!(assess0 && assess0.status === 'unknown');
      var ocrUnclear = assessUnknown && rec0.source === 'ocr';
      /* 疑似非发票 / OCR 未确认项不展示猜测出的项目与分类，避免误导；悬停给出完整文件名 */
      var hideFields = assessSuspect || ocrUnclear;
      if (assessSuspect) {
        row.title = ['文件名：' + f.name,
          '识别结果：疑似非发票（未检测到发票标题/号码/金额）',
          '点击可预览原文件'].join('\n');
      } else if (ocrUnclear) {
        row.title = ['文件名：' + f.name,
          '识别状态：未确认（OCR 未识别到足够发票特征）',
          '点击可预览原文件'].join('\n');
      } else {
        row.title = ['文件名：' + f.name,
          '发票类型：' + (WCF.Extract && WCF.Extract.invoiceTypeLabel ? WCF.Extract.invoiceTypeLabel(rec0) : (rec0.invoiceType || '未识别')),
          '项目名称：' + (rec0.item || '—'),
          '税收分类：' + (rec0.taxCategory || '—'),
          '报销类别：' + (rec0.category || '—')]
          .concat(assessUnknown ? ['识别状态：未确认（未检测到足够发票特征）'] : [])
          .concat(['点击可预览原文件']).join('\n');
      }
      if (f.mergedBefore) row.title += '\n历史记录：本机已合并打印过（取消勾选「跳过已合并过的发票」时保留并提示）';
      var pills = '';
      if (f.record && f.record.isTrain) pills += '<span class="pill train">火车票</span>';
      else if (f.record && f.record.isRide) pills += '<span class="pill ride">打车</span>';
      if (f.record && f.record.source === 'ocr') pills += '<span class="pill cat">OCR</span>';
      if (f.record && f.record.imageOnly) pills += '<span class="pill cat" title="该版本无 OCR，图片仅转 PDF 拼版，未校验票面内容">图片·未校验</span>';
      var cat = WCF.Extract && WCF.Extract.categoryOf ? WCF.Extract.categoryOf(f.record) : null;
      /* 只有评估确认为发票才展示分类；识别中/未确认/疑似项不展示「其他」这类猜测分类 */
      if (!(f.record && f.record.imageOnly) && !hideFields && assess0 && assess0.status === 'invoice'
          && cat && cat !== '交通-铁路' && cat !== '交通-打车')
        pills += '<span class="pill cat">' + WCF.escapeHtml(cat) + '</span>';
      if (f.flag && f.flag.duplicate) pills += '<span class="pill dup">重复</span>';
      if (f.mergedBefore) pills += '<span class="pill merged" title="本机历史记录：这张发票之前已合并打印过">已合并过</span>';
      if (f.suspect) pills += '<span class="pill suspect">疑似非发票</span>';
      var amt = f.record && f.record.amount != null ? ' · ¥' + f.record.amount.toFixed(2) : '';
      row.innerHTML = '<span class="file-main"><span class="file-name">' + WCF.escapeHtml(f.name) + '</span>' + pills + '</span>' +
        '<span class="meta">' + WCF.fmtSize(f.size) + amt +
        '<button type="button" class="row-del" data-uid="' + f.uid + '" title="删除这份发票">✕</button></span>';
      list.appendChild(row);
    });
    $('file-count').textContent = String(files.length);
    $('file-pages').textContent = String(pages);
    var totalEl = $('file-total');
    if (totalEl) {
      if (WCF.FEATURES.extract && files.length && amountCount > 0) {
        totalEl.hidden = false;
        totalEl.innerHTML = '合计金额 <b>¥' + totalAmount.toFixed(2) + '</b>' +
          '<span>· ' + amountCount + ' 份含金额 / 共 ' + files.length + ' 个文件</span>';
      } else {
        totalEl.hidden = true;
        totalEl.textContent = '';
      }
    }
    var cleanBtn = $('btn-clean-suspect');
    if (cleanBtn) {
      cleanBtn.hidden = suspects === 0;
      cleanBtn.disabled = suspects === 0;
      cleanBtn.textContent = '移除疑似非发票（' + suspects + '）';
    }
    updateStep('step-import', files.length > 0);
    syncActionButtons();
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
    var e = epoch;
    importQueue = importQueue.then(function () { return handleFiles(incoming, e); })
      .catch(function (err) { if (e === epoch) addError('导入失败：' + ((err && err.message) || err)); });
    return importQueue;
  }

  /* Pro/Ultra：已合并发票跳过（本机仅存不可逆指纹） */
  function updateMergedCount() {
    if (!WCF.FEATURES || !WCF.FEATURES.pro || !WCF.MergedLog) return;
    var el = $('merged-count'), btn = $('btn-clear-merged');
    if (!el) return;
    var n = WCF.MergedLog.count();
    el.textContent = String(n);
    if (btn) {
      btn.disabled = n === 0;
      btn.title = n ? '清除本机保存的 ' + n + ' 条已合并发票指纹记录' : '本机暂无已合并发票记录';
    }
  }
  function skipMergedFiles(list) {
    var cb = $('skipMerged');
    if (!WCF.FEATURES || !WCF.FEATURES.pro || !WCF.MergedLog || !cb || !cb.checked) return 0;
    var skipped = list.filter(function (f) { return WCF.MergedLog.has(f.record, f.name, f.size); });
    if (!skipped.length) return 0;
    var keys = skipped.map(function (f) { return WCF.MergedLog.keyOf(f.record, f.name, f.size); });
    /* 清单中可能还留着同一张发票（如刚拼版完又选了一次）：按同一指纹一并移除，避免「已跳过」后仍能再打印 */
    files = files.filter(function (f) {
      return keys.indexOf(WCF.MergedLog.keyOf(f.record, f.name, f.size)) < 0;
    });
    for (var i = list.length - 1; i >= 0; i--) if (skipped.indexOf(list[i]) >= 0) list.splice(i, 1);
    var names = skipped.map(function (f) { return f.name; });
    var notice = addError('已跳过 ' + skipped.length + ' 张已合并过的发票：'
      + names.slice(0, 5).join('、') + (names.length > 5 ? ' 等' : '')
      + '（无需重复打印；取消勾选「跳过已合并过的发票」可重新导入）', true);
    if (notice) notice.className += ' merged-skip';
    return skipped.length;
  }
  function recordMergedFiles() {
    if (!WCF.FEATURES || !WCF.FEATURES.pro || !WCF.MergedLog) return;
    var items = files.filter(function (f) {
      return /\.(pdf|png|jpe?g|webp|heic)$/i.test(f.name || '');
    }).map(function (f) { return { record: f.record, name: f.name, size: f.size }; });
    if (items.length && WCF.MergedLog.add(items)) updateMergedCount();
  }

  async function handleFiles(incoming, e) {
    if (e !== epoch) return;
    clearMergedSkipNotices();
    var added = [];
    for (var i = 0; i < incoming.length; i++) {
      if (e !== epoch) return;
      /* importer 的批量上限在入队时检查；队列串行执行期间文件数可能已变化，这里再兜一次 */
      if (files.length >= WCF.LIMITS.maxFiles) {
        addError('超过单批 ' + WCF.LIMITS.maxFiles + ' 个上限，超出部分已忽略');
        break;
      }
      var f = incoming[i];
      try {
        var buf = await f.arrayBuffer();
        if (e !== epoch) return;
        var bytes = new Uint8Array(buf);
        var rec = { name: f.name, size: f.size, pageCount: 1 };
        var item = { uid: WCF.uid(), name: f.name, bytes: bytes, size: f.size, record: rec, file: f };
        files.push(item);
        added.push(item);
      } catch (err) {
        if (e === epoch) addError(f.name + '：读取失败 ' + err.message);
      }
    }
    if (!added.length || e !== epoch) return;
    invalidateMerged();
    renderList();
    setStatus('正在识别 ' + added.length + ' 个文件…');
    var stats = await extractFiles(added, e);
    if (e !== epoch) return;
    var skippedMerged = skipMergedFiles(added);
    /* Pro/Ultra：未跳过的已合并发票保留在清单中并标记「已合并过」，导入时按历史指纹快照判定 */
    added.forEach(function (f) {
      f.mergedBefore = !!(WCF.FEATURES && WCF.FEATURES.pro && WCF.MergedLog && WCF.MergedLog.has(f.record, f.name, f.size));
    });
    var autoFiltered = assessBatch(added);
    recomputeDuplicates();
    renderList();
    var previewStep = $('step-preview');
    var stepNo = previewStep ? (previewStep.getAttribute('data-step') || '3') : '3';
    var prefix = WCF.FEATURES.extract && stats
      ? '识别完成（用时 ' + (stats.elapsedMs / 1000).toFixed(1) + ' 秒）：'
      : '';
    if (!files.length && (autoFiltered || skippedMerged)) {
      var bits = [];
      if (skippedMerged) bits.push('已跳过 ' + skippedMerged + ' 张已合并过的发票，无需重复打印');
      if (autoFiltered) bits.push('已自动排除 ' + autoFiltered + ' 个疑似非发票文件');
      setStatus(prefix + bits.join('，') + (autoFiltered ? '，未找到可拼版的发票' : ''));
    } else {
      setStatus(prefix + files.length + ' 个文件已就绪'
        + (skippedMerged ? '（已跳过 ' + skippedMerged + ' 张已合并发票）' : '')
        + (autoFiltered ? '（已自动排除 ' + autoFiltered + ' 个疑似非发票）' : '')
        + ' · 下一步点「' + stepNo + ' 生成预览」');
    }
  }

  /* 提示不阻断：标记「疑似非发票」，文件仍保留在清单中，可手动删除或继续拼版/导出。
     勾选「导入后自动排除疑似非发票」时，识别完成后直接移除并汇总提示被排除的文件。 */
  function assessBatch(list) {
    if (!WCF.FEATURES.extract || !WCF.Extract || !WCF.Extract.assess) return 0;
    var autoEl = $('autoFilter');
    var autoFilter = !!(autoEl && autoEl.checked);
    var autoRemoved = [];
    list.forEach(function (f) {
      if (f.skipAssess) return; /* OCR 未就绪/无文本：不能据此判定非发票 */
      var a = WCF.Extract.assess(f.record, f.text, f.name);
      f.assessment = a;
      f.suspect = a.status === 'suspect';
      if (f.suspect) {
        if (autoFilter) autoRemoved.push(f);
        else f.suspectNotice = addError(f.name + '：未检测到发票特征，疑似非发票（已保留，可手动删除或继续拼版）');
      }
    });
    if (!autoRemoved.length) return 0;
    files = files.filter(function (f) { return autoRemoved.indexOf(f) < 0; });
    var names = autoRemoved.map(function (f) { return f.name; });
    var shown = names.slice(0, 5).join('、') + (names.length > 5 ? ' 等' : '');
    addError('已自动排除 ' + autoRemoved.length + ' 个疑似非发票文件：' + shown
      + '（取消勾选「导入后自动排除疑似非发票」可保留后手动筛选）');
    return autoRemoved.length;
  }

  /* 读取图片像素尺寸：极小图标/分隔线不可能是发票，跳过 OCR 减少误报与批量耗时 */
  async function imageSize(bytes, mime) {
    if (typeof createImageBitmap !== 'function') return null;
    try {
      var bmp = await createImageBitmap(new Blob([bytes], { type: mime }));
      var d = { w: bmp.width || 0, h: bmp.height || 0 };
      if (bmp.close) { try { bmp.close(); } catch (e) {} }
      return d;
    } catch (e) { return null; }
  }

  /* Ultra：把 OCR/OFD 文本复用现有字段解析与分类逻辑 */
  async function recordFromOcrText(text, f, pageCount) {    var rec = WCF.Extract && WCF.Extract.parseText ? WCF.Extract.parseText(text) : { amount: null, number: null, date: null };
    if (WCF.Extract && WCF.Extract.applyFilenameHints) WCF.Extract.applyFilenameHints(rec, f.name);
    rec.name = f.name;
    rec.size = f.size;
    rec.pageCount = pageCount || 1;
    rec.source = 'ocr';
    return rec;
  }

  /* 仅处理本批新增文件，避免每次导入都全量重跑识别/重复报错 */
  async function extractOne(f, e) {
      var lower = (f.name || '').toLowerCase();
      f.text = '';
      if (/\.ofd$/.test(lower)) {
        if (WCF.FEATURES.ofd && WCF.OFD) {
          try {
            var ofd = await WCF.OFD.inspect(f.bytes, f.name);
            f.record.pageCount = ofd.pageCount || 1;
            var ofdText = ofd.text || '';
            if (!ofdText && ofd.imageBytes && ofd.imageBytes.length) {
              if (!WCF.OCR || !WCF.OCR.isReady()) throw new Error('图片型 OFD 需要先加载本地 OCR 资源包');
              ofdText = await WCF.OCR.recognizeImages(ofd.imageBytes);
            }
            f.text = ofdText;
            if (ofdText) f.record = await recordFromOcrText(ofdText, f, ofd.pageCount);
            else {
              f.record.ofdOnly = true;
              addError(f.name + '：OFD 无可识别文字层与内嵌图片；请从税务系统另存 PDF 打印件。');
            }
          } catch (e) {
            f.record.ofdOnly = true;
            addError(f.name + '：OFD 识别失败 ' + ((e && e.message) || e));
          }
        } else {
          addError(f.name + '：OFD 字段识别仅 Ultra OCR 版支持；请从税务系统另存为 PDF 打印件后再拼版。');
          f.record.ofdOnly = true;
        }
      } else if (/\.xml$/.test(lower) && WCF.Formats) {
        try {
          var text = new TextDecoder().decode(f.bytes);
          var rec = WCF.Formats.xmlToRecord(text);
          rec.name = f.name; rec.size = f.size; rec.pageCount = 1;
          f.record = rec;
          f.text = text;
        } catch (e) {
          addError(f.name + '：XML 解析失败 ' + ((e && e.message) || e));
        }
      } else if (/\.(png|jpe?g|webp|heic)$/.test(lower)) {
        if (WCF.FEATURES.ocr && WCF.OCR) {
          if (!WCF.OCR.isReady()) {
            f.record.noText = true;
            f.skipAssess = true; /* 未识别不能推断「非发票」 */
            addError(f.name + '：图片 OCR 需要先加载本地 OCR 资源包');
          }
          else {
            try {
              var mime = /\.png$/.test(lower) ? 'image/png' : /\.jpe?g$/.test(lower) ? 'image/jpeg' : /\.webp$/.test(lower) ? 'image/webp' : 'image/heic';
              var dims = await imageSize(f.bytes, mime);
              if (dims && (dims.w < 32 || dims.h < 32)) {
                /* 极小图标/线条：跳过 OCR，按无有效文字记录（疑似非发票，可自动排除） */
                f.text = '';
                f.record = { name: f.name, size: f.size, pageCount: 1, source: 'ocr', tinyImage: true };
              } else {
                var imgText = await WCF.OCR.recognizeImageBytes(f.bytes, mime);
                f.text = imgText;
                f.record = await recordFromOcrText(imgText, f, 1);
              }
            } catch (e) {
              addError(f.name + '：图片 OCR 失败 ' + ((e && e.message) || e));
              /* OCR 失败仍保留文件可拼版；标记 ocr 来源，评估时按无有效文字判疑似（可自动排除） */
              f.record = { name: f.name, size: f.size, pageCount: 1, source: 'ocr', ocrFailed: true };
            }
          }
        } else {
          /* Standard/Pro 无 OCR：图片只按原图转 PDF 拼版，不检测票面内容，保留并标注未校验 */
          f.record.imageOnly = true;
          f.skipAssess = true;
        }
      } else if (/\.pdf$/.test(lower) && WCF.PdfText) {
        /* 每份 PDF 只解析一次：文本提取、裁边检测、拼版共用同一 PDFDocument */
        try { f.pdfDoc = await WCF.PdfText.load(f.bytes); }
        catch (err) { f.record.noText = true; return; }
        if (WCF.FEATURES.extract && WCF.Extract) {
          try {
            var info = WCF.PdfText.inspectDoc(f.pdfDoc);
            var pdfText = info.text;
            if (!pdfText && WCF.FEATURES.ocr && WCF.OCR && WCF.OCR.isReady()) {
              try { pdfText = await WCF.OCR.recognizePdf(f.bytes); }
              catch (err) { addError(f.name + '：扫描 PDF OCR 失败 ' + ((err && err.message) || err)); }
            }
            f.text = pdfText || '';
            if (pdfText) {
              var rec2 = WCF.Extract.parseText(pdfText);
              if (WCF.Extract.applyFilenameHints) WCF.Extract.applyFilenameHints(rec2, f.name);
              rec2.name = f.name; rec2.size = f.size; rec2.pageCount = info.pageCount || 1;
              if (!info.text) rec2.source = 'ocr';
              f.record = rec2;
            } else {
              /* 无文本层 / 加密 / 损坏：保留基础信息，清单不阻断拼版 */
              f.record.noText = true;
            }
          } catch (e) {
            /* 无文本层 / 加密 / 损坏：保留基础信息，清单不阻断拼版 */
            f.record.noText = true;
          }
        } else {
          /* Lite 不做识别，但仍统计页数供列表与预计张数使用 */
          try { f.record.pageCount = WCF.PdfText.countPagesDoc(f.pdfDoc) || 1; }
          catch (e) { f.record.noText = true; }
        }
      }
  }

  /* PDF 解析互不依赖可并发；OCR/图片/OFD 共用单个 worker，保持串行避免交错。
     每完成一个文件推进进度条与状态，单个文件异常不中断整批识别。 */
  async function extractFiles(list, e) {
    var pdfs = [], others = [], total = list.length;
    list.forEach(function (f) {
      (/\.pdf$/i.test(f.name || '') ? pdfs : others).push(f);
    });
    var showProgress = !!(WCF.FEATURES.extract && $('extract-progress'));
    var done = 0, startedAt = Date.now();
    if (showProgress) progressStart(total);
    function begin(f) {
      if (!showProgress) return;
      progressWorking(done, total, f.name);
      setStatus('正在识别第 ' + Math.min(done + 1, total) + ' / ' + total + ' 个文件…');
    }
    async function runOne(f) {
      if (e !== epoch) return;
      begin(f);
      try { await extractOne(f, e); }
      catch (err) { if (e === epoch) addError(f.name + '：识别失败 ' + ((err && err.message) || err)); }
      if (e === epoch) {
        done++;
        if (showProgress) progressStep(done, total);
      }
    }
    await Promise.all(pdfs.map(runOne));
    for (var i = 0; i < others.length; i++) {
      if (e !== epoch) return null;
      await runOne(others[i]);
    }
    if (e !== epoch) return null;
    var elapsedMs = Date.now() - startedAt;
    if (showProgress) progressDone(total, elapsedMs);
    return { total: total, elapsedMs: elapsedMs };
  }

  /* 删除文件时同步移除它对应的「疑似非发票」提示，避免残留过期文案 */
  function dropNotice(f) {
    if (f && f.suspectNotice && f.suspectNotice.parentNode)
      f.suspectNotice.parentNode.removeChild(f.suspectNotice);
  }

  /* 单行删除：移除一份发票，作废旧拼版结果，重算查重并刷新列表/估算 */
  function removeFile(uid) {
    closeLightbox();
    var removed = null;
    for (var i = 0; i < files.length; i++) {
      if (files[i].uid === uid) { removed = files.splice(i, 1)[0]; break; }
    }
    if (!removed) return;
    dropNotice(removed);
    invalidateMerged();
    recomputeDuplicates();
    renderList();
    setStatus('已删除 ' + removed.name + '，剩余 ' + files.length + ' 个文件');
  }

  /* 一键移除全部疑似非发票文件：选择文件夹时混入的非发票图片/PDF 无需逐个删除 */
  function removeSuspects() {
    closeLightbox();
    var removed = files.filter(function (f) { return !!f.suspect; });
    if (!removed.length) { setStatus('当前没有疑似非发票文件'); return; }
    removed.forEach(dropNotice);
    files = files.filter(function (f) { return !f.suspect; });
    invalidateMerged();
    recomputeDuplicates();
    renderList();
    setStatus('已移除 ' + removed.length + ' 个疑似非发票文件，剩余 ' + files.length + ' 个文件');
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
        docs.push({ bytes: f.bytes, name: f.name, boxes: f.boxes, doc: f.pdfDoc });
      } else if (/\.(png|jpe?g|webp|heic)$/.test(lower) && WCF.FEATURES.formats && WCF.Formats && global.PDFLib) {
        try {
          /* 图片转 PDF 只做一次：预览/下载/打印复用同一份字节，避免重复解码与编码 */
          if (!f.imgPdfBytes) f.imgPdfBytes = await WCF.Formats.imagesToPdf([f.file || f]);
          docs.push({ bytes: f.imgPdfBytes, name: f.name });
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
    await Promise.all(need.map(async function (f) {
      try {
        if (!f.pdfDoc) f.pdfDoc = await WCF.PdfText.load(f.bytes);
        f.boxes = await WCF.ContentBox.detectAllFromDoc(f.pdfDoc, f.bytes);
      } catch (e) { f.boxes = []; }
    }));
  }

  function build() {
    if (buildPromise) return buildPromise;
    buildPromise = doBuild().then(function (v) { buildPromise = null; return v; },
      function (e) { buildPromise = null; throw e; });
    return buildPromise;
  }

  async function doBuild() {
    var e = epoch;
    if (!files.length) { setStatus('请先导入发票文件', true); return null; }
    var opts = collectOpts();
    await ensureBoxes();
    if (e !== epoch) return null;
    setStatus('正在拼版…');
    var docs = await collectInputDocs();
    if (e !== epoch) return null;
    if (!docs.length) {
      setStatus('没有可拼版的 PDF：XML/OFD 不参与拼版，请从税务系统另存 PDF 打印件后再拼版', true);
      return null;
    }
    try {
      var bytes = await WCF.PdfEngine.merge(docs, opts);
      if (e !== epoch) return null;
      clearReimburseResult();
      mergedBytes = bytes;
      recordMergedFiles();
      setStatus('拼版完成 · ' + WCF.fmtSize(mergedBytes.length) + ' · 可下载 PDF / 直接打印');
      return mergedBytes;
    } catch (err) {
      if (e === epoch) setStatus('拼版失败：' + err.message, true);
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
    updateStep('step-preview', true);
  }

  /* 报销单结果条：生成后在财务交付区就地显示摘要与下载/打印/预览按钮，避免用户找不到生成结果 */
  function clearReimburseResult() {
    reimburseOnlyBytes = null;
    reimburseMergedBytes = null;
    reimburseMeta = null;
    var box = $('reimburse-result');
    if (box) box.hidden = true;
    var sum = $('reimburse-summary');
    if (sum) sum.textContent = '';
  }

  function showReimburseResult() {
    var box = $('reimburse-result'), sum = $('reimburse-summary');
    if (!box || !sum || !reimburseMeta) return;
    var m = reimburseMeta;
    var merged = !!reimburseMergedBytes, only = !!reimburseOnlyBytes;
    var bits = [];
    if (merged) {
      bits.push('已生成合并打印包（' + m.templateName + ' + ' + m.invoiceCount + ' 份发票）· ' + WCF.fmtSize(reimburseMergedBytes.length));
      if (only) bits.push('仅报销单 ' + WCF.fmtSize(reimburseOnlyBytes.length));
    } else if (only) {
      bits.push('已生成仅报销单：' + m.templateName + ' · ' + WCF.fmtSize(reimburseOnlyBytes.length) + '（不含发票）');
    }
    sum.textContent = '✓ ' + bits.join(' · ');
    var vis = {
      'btn-reimburse-download': merged,
      'btn-reimburse-print': merged,
      'btn-reimburse-view': merged,
      'btn-reimburse-only-download': only
    };
    Object.keys(vis).forEach(function (id) {
      var el = $(id);
      if (!el) return;
      el.hidden = !vis[id];
      el.disabled = !vis[id];
    });
    box.hidden = false;
  }

  /* 滚动到预览区并短暂高亮，解决「点生成报销单后看不到屏幕变化」；
     预览 iframe 加载可能引起重排，因此先立即定位，再在后续帧校正一次，避免停在半路 */
  function scrollToPreviewBox() {
    var box = $('preview-box');
    if (!box || box.hidden) return;
    if (box.scrollIntoView) box.scrollIntoView({ behavior: 'auto', block: 'center' });
  }

  function focusPreview() {
    var box = $('preview-box');
    if (!box || box.hidden) return;
    scrollToPreviewBox();
    if (typeof window !== 'undefined' && window.requestAnimationFrame) {
      window.requestAnimationFrame(function () {
        scrollToPreviewBox();
        setTimeout(scrollToPreviewBox, 260);
      });
    }
    box.classList.remove('flash');
    void box.offsetWidth; /* 强制重排：连续生成时也能重新触发高亮 */
    box.classList.add('flash');
    setTimeout(function () { box.classList.remove('flash'); }, 1800);
  }

  async function makeReimburseSheet() {
    var key = $('reimburse-tpl') ? $('reimburse-tpl').value : 'expense';
    var tpls = WCF.Reimburse.TEMPLATES || {};
    var tpl = tpls[key] || { name: '报销单' };
    var data = WCF.Reimburse.buildRows(files.map(function (f) { return f.record; }), key);
    var bytes = await WCF.Reimburse.toPdf(data);
    return { key: key, templateName: tpl.name, bytes: bytes };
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
      if (!files.length) { setStatus('请先导入发票文件', true); return; }
      WCF.CSV.download(files.map(function (f) { return f.record; }),
        files.map(function (f) { return f.flag; }));
      updateStep('step-finance', true);
    });
    $('btn-excel') && $('btn-excel').addEventListener('click', function () {
      if (!files.length) { setStatus('请先导入发票文件', true); return; }
      WCF.Excel.download(files.map(function (f) { return f.record; }),
        files.map(function (f) { return f.flag; }));
      updateStep('step-finance', true);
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
      var e = epoch;
      try {
        setStatus('正在生成报销单…');
        var sheet = await makeReimburseSheet();
        if (e !== epoch) return;
        await ensureBoxes();
        if (e !== epoch) return;
        var docs = await collectInputDocs();
        if (e !== epoch) return;
        var bytes = await WCF.PdfEngine.merge(
          [{ bytes: sheet.bytes, name: sheet.templateName }].concat(docs), collectOpts());
        if (e !== epoch) return;
        mergedBytes = bytes;
        reimburseOnlyBytes = sheet.bytes;
        reimburseMergedBytes = bytes;
        reimburseMeta = { templateName: sheet.templateName, invoiceCount: docs.length };
        recordMergedFiles();
        showPreview(mergedBytes);
        showReimburseResult();
        focusPreview();
        updateStep('step-finance', true);
        setStatus('报销单已生成并定位到预览 · 合并包 ' + WCF.fmtSize(mergedBytes.length)
          + ' · 可下载合并 PDF 或仅下载报销单');
      } catch (err) {
        if (e === epoch) setStatus('生成报销单失败：' + err.message, true);
      }
    });
    /* 仅下载报销单：不拼版发票，直接生成并下载单页报销单 PDF */
    $('btn-reimburse-only') && $('btn-reimburse-only').addEventListener('click', async function () {
      if (!files.length) { setStatus('请先导入发票文件', true); return; }
      var e = epoch;
      try {
        setStatus('正在生成报销单…');
        var sheet = await makeReimburseSheet();
        if (e !== epoch) return;
        reimburseOnlyBytes = sheet.bytes;
        if (!reimburseMeta || reimburseMeta.templateName !== sheet.templateName) {
          reimburseMergedBytes = null;
          reimburseMeta = { templateName: sheet.templateName, invoiceCount: 0 };
        }
        showReimburseResult();
        WCF.Exporter.download(reimburseOnlyBytes, sheet.templateName + '_' + WCF.stamp() + '.pdf');
        updateStep('step-finance', true);
        setStatus('已直接下载 ' + sheet.templateName + ' PDF（仅报销单，不含发票）· ' + WCF.fmtSize(reimburseOnlyBytes.length));
      } catch (err) {
        if (e === epoch) setStatus('生成报销单失败：' + err.message, true);
      }
    });
    /* 财务交付区结果条：下载合并 PDF / 仅下载报销单 / 打印合并包 / 回到预览 */
    $('btn-reimburse-download') && $('btn-reimburse-download').addEventListener('click', function () {
      if (!reimburseMergedBytes) { setStatus('请先点击「生成报销单并预览」', true); return; }
      WCF.Exporter.download(reimburseMergedBytes, '报销单合并打印_' + WCF.stamp() + '.pdf');
      setStatus('已下载合并打印 PDF · ' + WCF.fmtSize(reimburseMergedBytes.length));
    });
    $('btn-reimburse-only-download') && $('btn-reimburse-only-download').addEventListener('click', function () {
      if (!reimburseOnlyBytes) { setStatus('请先生成报销单', true); return; }
      var name = (reimburseMeta && reimburseMeta.templateName) || '报销单';
      WCF.Exporter.download(reimburseOnlyBytes, name + '_' + WCF.stamp() + '.pdf');
      setStatus('已下载 ' + name + ' PDF（仅报销单，不含发票）· ' + WCF.fmtSize(reimburseOnlyBytes.length));
    });
    $('btn-reimburse-print') && $('btn-reimburse-print').addEventListener('click', function () {
      if (!reimburseMergedBytes) { setStatus('请先点击「生成报销单并预览」', true); return; }
      WCF.Exporter.print(reimburseMergedBytes);
    });
    $('btn-reimburse-view') && $('btn-reimburse-view').addEventListener('click', function () {
      if (!reimburseMergedBytes) { setStatus('请先点击「生成报销单并预览」', true); return; }
      focusPreview();
    });
    $('reimburse-tpl') && $('reimburse-tpl').addEventListener('change', function () {
      if (reimburseMergedBytes) invalidateMerged();
      else clearReimburseResult();
    });
  }

  function bindOcr() {
    if (!WCF.FEATURES.ocr || !WCF.OCR) return;
    var btn = $('btn-load-ocr-pack'), input = $('ocr-pack-input'), status = $('ocr-pack-status');
    if (!btn || !input) return;
    btn.addEventListener('click', function () { input.click(); });
    input.addEventListener('change', async function () {
      var f = input.files && input.files[0];
      if (!f) return;
      try {
        setStatus('正在加载本地 OCR 资源包…');
        await WCF.OCR.loadPack(await f.arrayBuffer());
        if (status) status.textContent = '已加载：' + f.name;
        updateStep('step-ocr', true);
        setStatus('OCR 资源包已加载（零外发）');
      } catch (e) {
        if (status) status.textContent = '加载失败';
        setStatus('OCR 资源包加载失败：' + ((e && e.message) || e), true);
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
    /* 每次点击「选择文件夹」都先在页内说明浏览器随后弹出的 Upload N files 安全确认，
       避免用户误以为文件要上传；确认后直接打开文件夹选择器 */
    $('btn-pick-folder').addEventListener('click', function () {
      var guide = $('folder-guide');
      if (guide) { guide.hidden = false; return; }
      $('folder-input').click();
    });
    $('folder-guide-continue') && $('folder-guide-continue').addEventListener('click', function () {
      var guide = $('folder-guide');
      if (guide) guide.hidden = true;
      $('folder-input').click();
    });
    $('folder-guide-cancel') && $('folder-guide-cancel').addEventListener('click', function () {
      var guide = $('folder-guide');
      if (guide) guide.hidden = true;
    });
    $('folder-guide') && $('folder-guide').addEventListener('click', function (e) {
      if (e.target === this) this.hidden = true;
    });
    /* 单行操作：删除按钮删除文件；点击行其他区域弹出单文件预览（图片 / PDF） */
    $('file-list') && $('file-list').addEventListener('click', function (e) {
      var btn = e.target && e.target.closest ? e.target.closest('.row-del') : null;
      if (btn) { removeFile(btn.getAttribute('data-uid')); return; }
      var rowEl = e.target && e.target.closest ? e.target.closest('.file-row') : null;
      if (!rowEl) return;
      var uid = rowEl.getAttribute('data-uid');
      for (var i = 0; i < files.length; i++) {
        if (files[i].uid === uid) { previewFile(files[i]); break; }
      }
    });
    $('lightbox-close') && $('lightbox-close').addEventListener('click', closeLightbox);
    $('lightbox') && $('lightbox').addEventListener('click', function (e) {
      if (e.target === this) closeLightbox();
    });
    document.addEventListener('keydown', function (e) {
      if (e.key !== 'Escape' && e.keyCode !== 27) return;
      var lb = $('lightbox');
      if (lb && !lb.hidden) closeLightbox();
      var guide = $('folder-guide');
      if (guide && !guide.hidden) guide.hidden = true;
    });
    $('btn-clean-suspect') && $('btn-clean-suspect').addEventListener('click', removeSuspects);
    $('btn-clear').addEventListener('click', function () {
      /* 作废进行中的导入/拼版：异步完成后不得把旧文件写回或覆盖新预览 */
      epoch++;
      importQueue = Promise.resolve();
      files = [];
      closeLightbox();
      hideProgress();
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
      if (!p.hidden && p.scrollIntoView) p.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
    $('btn-selfcheck-close') && $('btn-selfcheck-close').addEventListener('click', function () {
      $('panel-selfcheck').hidden = true;
    });
    $('btn-clear-merged') && $('btn-clear-merged').addEventListener('click', function () {
      if (!WCF.MergedLog) return;
      WCF.MergedLog.clear();
      clearMergedSkipNotices();
      files.forEach(function (f) { f.mergedBefore = false; });
      updateMergedCount();
      renderList();
      setStatus('已清除本机保存的已合并发票记录');
    });
    bindPreset();
    bindFinancial();
    bindOcr();
    renderList();
    updateMergedCount();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})(typeof window !== 'undefined' ? window : globalThis);
