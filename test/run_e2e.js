/* 浏览器端 E2E：用 playwright-core 驱动系统 Edge，打开单文件产物
 * 覆盖：页面加载、外发计数=0、导入、拼版预览、隐私面板、Ultra 本地 OCR 资源包与图片识别。
 * 依赖：.build/tools/node_modules 下的 playwright-core（npm install --prefix .build/tools @playwright/cli）。 */
const path = require('path');
const fs = require('fs');

const ROOT = path.resolve(__dirname, '..');
// 与 build.pl 一致：版本号按构建当天日期动态生成（v1.0.<年>.<月日>）
const _d = new Date();
const _p2 = (n) => String(n).padStart(2, '0');
const VER = `v1.0.${_d.getFullYear()}.${_p2(_d.getMonth() + 1)}${_p2(_d.getDate())}`;
const artifactPath = (ed) => path.join(ROOT, `dist/wangcai-fapiao-batch-print-${ed}-${VER}.html`);
const TOOLS = path.join(ROOT, '.build/tools/node_modules');
if (fs.existsSync(TOOLS)) {
  process.env.NODE_PATH = TOOLS + path.delimiter + (process.env.NODE_PATH || '');
  require('module').Module._initPaths();
}
const { chromium } = require('playwright-core');

const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
let pass = 0, fail = 0;
function ok(n, c, d) { if (c) { pass++; console.log('PASS ' + n); } else { fail++; console.log('FAIL ' + n + (d !== undefined ? ' :: ' + d : '')); } }

(async () => {
  const browser = await chromium.launch({ executablePath: EDGE, headless: true, args: ['--no-sandbox', '--disable-gpu'] });
  try {
    for (const ed of ['lite', 'standard', 'pro', 'ultra']) {
      const file = artifactPath(ed);
      const page = await browser.newPage();
      const errors = [];
      page.on('pageerror', e => errors.push(e.message));
      page.on('console', m => { if (/error|warn|tesseract|ocr/i.test(m.text())) console.log('PAGE', m.type(), m.text()); });
      page.on('worker', w => {
        w.on('console', m => console.log('WORKER', m.type(), m.text()));
        w.on('close', () => console.log('WORKER CLOSED'));
      });
      await page.goto('file:///' + file.replace(/\\/g, '/'));
      await page.waitForTimeout(600);

      ok(`${ed} page title`, (await page.title()).includes('旺财发票打印助手'));
      ok(`${ed} no page errors`, errors.length === 0, errors.join(' | '));
      const outbound = await page.locator('#wcf-outbound-count').textContent();
      ok(`${ed} outbound=0 on load`, outbound.trim() === '0', outbound);
      const emptyDisabled = await page.evaluate(() =>
        ['btn-preview', 'btn-download', 'btn-print', 'btn-csv', 'btn-excel', 'btn-reimburse', 'btn-reimburse-only']
          .every(id => { const e = document.getElementById(id); return !e || e.disabled; }));
      ok(`${ed} actions disabled when empty`, emptyDisabled);

      if (ed === 'standard') {
        // 方案 A：Standard 仅保留批内内存查重，不内联已合并记录（无跳过选项、无 MergedLog）
        ok('standard dedup in-memory only', await page.evaluate(() =>
          !document.getElementById('skipMerged') && !document.getElementById('btn-clear-merged')
          && typeof WCF.MergedLog === 'undefined' && !!WCF.Dedup && !!WCF.Dedup.fingerprint));
        // 首次点「选择文件夹」先在页内说明浏览器随后弹出的 Upload N files 安全确认
        await page.click('#btn-pick-folder');
        await page.waitForTimeout(120);
        const guideInfo = await page.evaluate(() => {
          const g = document.getElementById('folder-guide');
          return { hidden: !g || g.hidden, text: g ? g.textContent : '' };
        });
        ok('folder guide shown before native prompt',
          !guideInfo.hidden && /Upload/.test(guideInfo.text) && /不会上传/.test(guideInfo.text), guideInfo.text);
        await page.click('#folder-guide-cancel');
        await page.waitForTimeout(120);
        ok('folder guide cancel hides', await page.locator('#folder-guide').isHidden());
        await page.click('#btn-pick-folder');
        await page.waitForTimeout(120);
        ok('folder guide shows again on every click', await page.locator('#folder-guide').isVisible());
        await page.click('#folder-guide-cancel');
        await page.waitForTimeout(120);

        // 非发票 PDF：标记「疑似非发票」→ 一键移除 → 勾选自动排除后再次导入直接过滤
        const pdfB64 = await page.evaluate(async () => {
          const doc = await PDFLib.PDFDocument.create();
          const font = await doc.embedFont(PDFLib.StandardFonts.Helvetica);
          const pg = doc.addPage([595, 842]);
          pg.drawText('MEETING MINUTES', { x: 60, y: 760, size: 20, font });
          pg.drawText('Agenda: Q3 planning and budget review', { x: 60, y: 720, size: 12, font });
          pg.drawText('Attendees: Zhang San, Li Si', { x: 60, y: 700, size: 12, font });
          const bytes = await doc.save();
          let s = '';
          for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
          return btoa(s);
        });
        const meetingPdf = path.join(ROOT, '.build/meeting-minutes.pdf');
        fs.writeFileSync(meetingPdf, Buffer.from(pdfB64, 'base64'));
        await page.setInputFiles('#file-input', meetingPdf);
        await page.waitForFunction(() => /疑似非发票/.test(document.getElementById('file-list').textContent), null, { timeout: 10000 });
        ok('standard non-invoice pdf flagged', true);
        const stdClean = await page.locator('#btn-clean-suspect').textContent();
        ok('standard clean suspect button shows count', /移除疑似非发票（1）/.test(stdClean), stdClean);
        await page.click('#btn-clean-suspect');
        await page.waitForTimeout(150);
        ok('standard clean suspect removes pdf', (await page.locator('#file-count').textContent()).trim() === '0');
        ok('standard empty after clean disables actions', await page.evaluate(() =>
          ['btn-preview', 'btn-download', 'btn-print'].every(id => document.getElementById(id).disabled)));
        await page.check('#autoFilter');
        await page.setInputFiles('#file-input', meetingPdf);
        await page.waitForFunction(() => /已自动排除/.test(document.getElementById('error-list').textContent), null, { timeout: 10000 });
        ok('standard auto filter excludes pdf', (await page.locator('#file-count').textContent()).trim() === '0');

        // 选择文件夹：先按后缀过滤（txt/xlsx 不入清单，汇总一次），再对内容判断；
        // Standard 无 OCR，图片只能保留并标「图片·未校验」
        await page.click('#btn-clear');
        const folder = path.join(ROOT, '.build/folder-filter-test');
        fs.mkdirSync(folder, { recursive: true });
        for (const old of fs.readdirSync(folder)) fs.rmSync(path.join(folder, old), { recursive: true, force: true });
        fs.copyFileSync(path.join(ROOT, 'test/fixtures/invoice-1.pdf'), path.join(folder, 'invoice-1.pdf'));
        fs.writeFileSync(path.join(folder, 'invoice-total.xml'),
          '<Invoice><发票号码>26317000004296501437</发票号码><开票日期>2026-12-22</开票日期>'
          + '<销售方名称>测试餐饮有限公司</销售方名称><价税合计>73.18</价税合计><项目名称>餐饮费</项目名称></Invoice>');
        fs.writeFileSync(path.join(folder, 'note.txt'), 'todo');
        fs.writeFileSync(path.join(folder, 'sheet.xlsx'), 'x');
        const folderPngB64 = await page.evaluate(() => {
          const c = document.createElement('canvas'); c.width = 120; c.height = 80;
          const ctx = c.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
          ctx.fillStyle = '#000'; ctx.font = '14px sans-serif'; ctx.fillText('random photo', 6, 40);
          return c.toDataURL('image/png').split(',')[1];
        });
        const longPhotoName = '旺财离线水印-本地处理不上传体验版-长文件名缩略测试-2026年12月22日有效.png';
        fs.writeFileSync(path.join(folder, longPhotoName), Buffer.from(folderPngB64, 'base64'));
        await page.setInputFiles('#folder-input', folder);
        await page.waitForFunction(() => /文件已就绪/.test(document.getElementById('status').textContent), null, { timeout: 10000 });
        const folderCount = (await page.locator('#file-count').textContent()).trim();
        ok('standard folder pre-filters by extension', folderCount === '3', folderCount);
        const folderErr = await page.locator('#error-list').textContent();
        ok('standard folder skip summary once',
          /已按后缀过滤 2 个不支持的文件/.test(folderErr) && /\.txt×1/.test(folderErr) && /\.xlsx×1/.test(folderErr), folderErr);
        const folderList = await page.locator('#file-list').textContent();
        ok('standard folder image tolerated unverified',
          /长文件名缩略测试/.test(folderList) && /图片·未校验/.test(folderList) && !/疑似非发票/.test(folderList), folderList);
        ok('standard folder pdf accepted', /invoice-1\.pdf/.test(folderList), folderList);
        // 长文件名单行缩略（溢出处省略号），悬停行 title 里能看到完整文件名
        const nameView = await page.evaluate((full) => {
          const rows = Array.from(document.querySelectorAll('#file-list .file-row'));
          const row = rows.find(r => /\.png$/.test((r.querySelector('.file-name') || {}).textContent || ''));
          if (!row) return { found: false };
          const el = row.querySelector('.file-name'), cs = getComputedStyle(el);
          return {
            found: true, textOverflow: cs.textOverflow, whiteSpace: cs.whiteSpace,
            clipped: el.scrollWidth > el.clientWidth,
            title: row.title, text: el.textContent, matches: el.textContent === full
          };
        }, longPhotoName);
        ok('long filename truncated single line with ellipsis',
          nameView.found && nameView.textOverflow === 'ellipsis' && nameView.whiteSpace === 'nowrap'
          && nameView.clipped && nameView.matches, JSON.stringify(nameView));
        ok('hover title contains full filename',
          /^文件名：/.test(nameView.title || '') && (nameView.title || '').indexOf(longPhotoName) >= 0,
          nameView.title);

        // 点击列表行单文件预览：图片 → 弹层 img；PDF → 弹层 iframe；关闭按钮与 Esc 均可关闭
        await page.locator('#file-list .file-row').filter({ hasText: '长文件名缩略测试' }).click();
        await page.waitForTimeout(200);
        const imgPreview = await page.evaluate(() => {
          const lb = document.getElementById('lightbox'), img = document.getElementById('lightbox-img'),
            frame = document.getElementById('lightbox-frame'), cap = document.getElementById('lightbox-name');
          return { open: !!lb && !lb.hidden, imgVisible: !!img && !img.hidden,
            src: img ? (img.getAttribute('src') || '') : '', frameHidden: !!frame && frame.hidden,
            caption: cap ? cap.textContent : '' };
        });
        ok('image row click opens lightbox preview',
          imgPreview.open && imgPreview.imgVisible && /^blob:/.test(imgPreview.src)
          && imgPreview.frameHidden && /长文件名缩略测试/.test(imgPreview.caption), JSON.stringify(imgPreview));
        await page.click('#lightbox-close');
        await page.waitForTimeout(120);
        ok('lightbox close button hides overlay', await page.locator('#lightbox').isHidden());
        await page.locator('#file-list .file-row').filter({ hasText: 'invoice-1.pdf' }).click();
        await page.waitForTimeout(200);
        const pdfPreview = await page.evaluate(() => {
          const lb = document.getElementById('lightbox'), img = document.getElementById('lightbox-img'),
            frame = document.getElementById('lightbox-frame');
          return { open: !!lb && !lb.hidden, frameVisible: !!frame && !frame.hidden,
            src: frame ? (frame.getAttribute('src') || '') : '', imgHidden: !!img && img.hidden };
        });
        ok('pdf row click opens iframe preview',
          pdfPreview.open && pdfPreview.frameVisible && /^blob:/.test(pdfPreview.src) && pdfPreview.imgHidden,
          JSON.stringify(pdfPreview));
        await page.keyboard.press('Escape');
        await page.waitForTimeout(120);
        ok('lightbox closes on Escape', await page.locator('#lightbox').isHidden());

        // 清单底部合计金额：汇总已识别到金额的文件（图片未校验不计入）
        const totalInfo = await page.evaluate(() => {
          const el = document.getElementById('file-total');
          const amounts = Array.from(document.querySelectorAll('#file-list .file-row .meta')).map(m => {
            const mm = (m.textContent || '').match(/¥([\d,]+\.\d{2})/);
            return mm ? Number(mm[1].replace(/,/g, '')) : 0;
          });
          const sum = amounts.reduce((a, b) => a + b, 0);
          return { hidden: !el || el.hidden, text: el ? el.textContent : '', sum: sum.toFixed(2) };
        });
        ok('folder total amount summary sums recognized invoices',
          !totalInfo.hidden && totalInfo.text.indexOf('合计金额 ¥' + totalInfo.sum) >= 0
          && totalInfo.sum === '73.18'
          && /1 份含金额 \/ 共 3 个文件/.test(totalInfo.text),
          JSON.stringify(totalInfo));
        await page.click('#btn-clear');
        ok('file total hidden after clear', await page.locator('#file-total').isHidden());

        // 报销单：仅下载 PDF（仅报销单）→ 结果条就地反馈；生成并预览合并包 → 下载合并 / 仅报销单
        await page.uncheck('#autoFilter');
        await page.setInputFiles('#file-input', path.join(ROOT, 'test/fixtures/invoice-1.pdf'));
        await page.waitForFunction(() => /文件已就绪/.test(document.getElementById('status').textContent), null, { timeout: 10000 });
        /* 下载走浏览器 blob 下载；无头环境真实下载会与页面关闭产生导航竞态，
           这里拦截 createObjectURL / 锚点 click 捕获导出文件名与 PDF Blob 大小。 */
        await page.evaluate(() => {
          window.__wcfDL = [];
          var origClick = HTMLAnchorElement.prototype.click;
          var origCreate = URL.createObjectURL;
          URL.createObjectURL = function (b) {
            var url = origCreate.call(URL, b);
            window.__wcfDL.push({ kind: 'blob', size: b && b.size, type: b && b.type, url: url });
            return url;
          };
          HTMLAnchorElement.prototype.click = function () {
            if (this.download) {
              window.__wcfDL.push({ kind: 'download', name: this.download, href: this.href });
              return;
            }
            return origClick.apply(this, arguments);
          };
        });
        await page.click('#btn-reimburse-only');
        await page.waitForFunction(() => !document.getElementById('reimburse-result').hidden, null, { timeout: 5000 });
        const dlOnlyDirect = await page.evaluate(() => window.__wcfDL.splice(0));
        const dlOnlyEvt = dlOnlyDirect.find(x => x.kind === 'download');
        ok('standard reimburse-only direct download filename',
          !!dlOnlyEvt && /^费用报销单_\d{8}_\d{6}\.pdf$/.test(dlOnlyEvt.name),
          dlOnlyEvt ? dlOnlyEvt.name : JSON.stringify(dlOnlyDirect));
        ok('standard reimburse-only direct download pdf blob',
          dlOnlyDirect.some(x => x.kind === 'blob' && x.type === 'application/pdf' && x.size > 0));
        const onlySummary = await page.locator('#reimburse-summary').textContent();
        ok('standard reimburse-only inline summary',
          /已生成仅报销单/.test(onlySummary) && /不含发票/.test(onlySummary), onlySummary);
        const onlyActions = await page.evaluate(() => ({
          only: !document.getElementById('btn-reimburse-only-download').hidden,
          merged: !document.getElementById('btn-reimburse-download').hidden
        }));
        ok('standard reimburse-only shows only download',
          onlyActions.only && !onlyActions.merged, JSON.stringify(onlyActions));

        await page.click('#btn-reimburse');
        await page.waitForFunction(() => /已生成合并打印包/.test(document.getElementById('reimburse-summary').textContent), null, { timeout: 10000 });
        const mergedSummary = await page.locator('#reimburse-summary').textContent();
        ok('standard reimburse merged inline summary',
          /已生成合并打印包/.test(mergedSummary) && /1 份发票/.test(mergedSummary), mergedSummary);
        const mergedButtons = await page.evaluate(() =>
          ['btn-reimburse-download', 'btn-reimburse-only-download', 'btn-reimburse-print', 'btn-reimburse-view']
            .every(id => { const e = document.getElementById(id); return e && !e.hidden && !e.disabled; }));
        ok('standard reimburse result actions visible', mergedButtons);
        const previewInView = await page.waitForFunction(() => {
          const box = document.getElementById('preview-box');
          if (!box || box.hidden) return false;
          const b = box.getBoundingClientRect();
          return b.top < window.innerHeight && b.bottom > 0;
        }, null, { timeout: 3000 }).then(() => true).catch(() => false);
        ok('standard reimburse preview shown and scrolled into view',
          await page.locator('#preview-box').isVisible() && previewInView);
        ok('standard reimburse preview highlighted',
          await page.evaluate(() => document.getElementById('preview-box').classList.contains('flash')));

        await page.evaluate(() => { window.__wcfDL.length = 0; });
        await page.click('#btn-reimburse-download');
        const dlMerged = await page.evaluate(() => window.__wcfDL.splice(0));
        const dlMergedEvt = dlMerged.find(x => x.kind === 'download');
        ok('standard reimburse merged download filename',
          !!dlMergedEvt && /^报销单合并打印_\d{8}_\d{6}\.pdf$/.test(dlMergedEvt.name),
          dlMergedEvt ? dlMergedEvt.name : JSON.stringify(dlMerged));
        ok('standard reimburse merged download pdf blob',
          dlMerged.some(x => x.kind === 'blob' && x.type === 'application/pdf' && x.size > 0));
        await page.evaluate(() => { window.__wcfDL.length = 0; });
        await page.click('#btn-reimburse-only-download');
        const dlOnlyBar = await page.evaluate(() => window.__wcfDL.splice(0));
        const dlOnlyBarEvt = dlOnlyBar.find(x => x.kind === 'download');
        ok('standard reimburse-only bar download filename',
          !!dlOnlyBarEvt && /^费用报销单_\d{8}_\d{6}\.pdf$/.test(dlOnlyBarEvt.name),
          dlOnlyBarEvt ? dlOnlyBarEvt.name : JSON.stringify(dlOnlyBar));
      }

      if (ed === 'pro') {
        // 文件列表最大高度提升 + 醒目的绿色滚动条
        const listMetrics = await page.evaluate(() => {
          const list = document.getElementById('file-list');
          const rows = [];
          for (let i = 0; i < 80; i++) rows.push('<div class="file-row"><span>ticket-' + i + '.pdf</span><span class="meta">1 KB</span></div>');
          list.innerHTML = rows.join('');
          const cs = getComputedStyle(list);
          return {
            clientH: list.clientHeight, scrollH: list.scrollHeight,
            innerH: window.innerHeight, scrollbarColor: cs.scrollbarColor || ''
          };
        });
        ok('pro file list taller max height',
          listMetrics.clientH > 520 && listMetrics.clientH >= Math.round(listMetrics.innerH * 0.78)
          && listMetrics.scrollH > listMetrics.clientH, JSON.stringify(listMetrics));
        ok('pro file list scrollbar highlighted',
          /rgb\(7,\s*193,\s*96\)|#07c160/i.test(listMetrics.scrollbarColor), listMetrics.scrollbarColor);

        // Pro：已合并过的发票下次导入自动跳过；仅本机保存不可逆指纹，可一键清除
        ok('pro skip merged option present', await page.locator('#skipMerged').isChecked());
        ok('pro merged count initially 0', (await page.locator('#merged-count').textContent()).trim() === '0');
        await page.setInputFiles('#file-input', path.join(ROOT, 'test/fixtures/invoice-1.pdf'));
        await page.waitForFunction(() => /文件已就绪/.test(document.getElementById('status').textContent), null, { timeout: 10000 });
        await page.click('#btn-preview');
        await page.waitForFunction(() => /拼版完成/.test(document.getElementById('status').textContent), null, { timeout: 10000 });
        ok('pro merge records merged invoice', (await page.locator('#merged-count').textContent()).trim() === '1');
        const storedKeys = await page.evaluate(() => ({
          raw: localStorage.getItem('wcf.merged.v1') || '',
          writes: document.getElementById('wcf-storage-writes').textContent.trim()
        }));
        ok('pro merged store is hashed only',
          /^\["(?:f|s):[0-9a-f]{16}"\]$/.test(storedKeys.raw)
          && storedKeys.raw.indexOf('invoice-1.pdf') < 0 && storedKeys.raw.indexOf('12345671') < 0,
          storedKeys.raw);
        ok('pro invoice content writes stay 0', storedKeys.writes === '0', storedKeys.writes);
        // 刚拼版完清单里还留着这张发票：再次选择同一张时应连清单里的旧副本一起移除，避免出现「已跳过」却仍可打印
        await page.setInputFiles('#file-input', path.join(ROOT, 'test/fixtures/invoice-1.pdf'));
        await page.waitForFunction(() => /已跳过/.test(document.getElementById('status').textContent), null, { timeout: 10000 });
        const reselectStatus = (await page.locator('#status').textContent()).trim();
        const reselectRows = await page.locator('#file-list .file-row').count();
        ok('pro reselect after preview clears list too',
          reselectRows === 0 && (await page.locator('#file-count').textContent()).trim() === '0'
          && /已跳过 1 张已合并过的发票，无需重复打印/.test(reselectStatus)
          && !/已就绪/.test(reselectStatus), reselectRows + ' | ' + reselectStatus);
        ok('pro reselect after preview keeps merged count',
          (await page.locator('#merged-count').textContent()).trim() === '1');
        // 版本更新后 HTML 文件名不同：同浏览器 file:// 同源仍共享 localStorage，已合并记录不丢
        await page.goto('file:///' + path.join(ROOT, 'dist/wangcai-fapiao-batch-print-pro.html').replace(/\\/g, '/'));
        await page.waitForTimeout(400);
        const carried = await page.evaluate(() => ({
          count: WCF.MergedLog.count(),
          raw: localStorage.getItem('wcf.merged.v1') || ''
        }));
        ok('pro merged records carry across renamed html file',
          carried.count === 1 && carried.raw === storedKeys.raw, JSON.stringify(carried));
        await page.goto('file:///' + file.replace(/\\/g, '/'));
        await page.waitForTimeout(400);
        await page.click('#btn-clear');
        await page.setInputFiles('#file-input', [
          path.join(ROOT, 'test/fixtures/invoice-1.pdf'),
          path.join(ROOT, 'test/fixtures/invoice-2.pdf')
        ]);
        await page.waitForFunction(() => /文件已就绪/.test(document.getElementById('status').textContent), null, { timeout: 10000 });
        const skipCount = (await page.locator('#file-count').textContent()).trim();
        const skipErr = await page.locator('#error-list').textContent();
        const skipList = await page.locator('#file-list').textContent();
        ok('pro re-import skips merged invoice', skipCount === '1' && !/invoice-1\.pdf/.test(skipList)
          && /invoice-2\.pdf/.test(skipList), skipCount + ' | ' + skipList);
        ok('pro skip reports skipped count & name', /已跳过 1 张已合并过的发票/.test(skipErr)
          && /invoice-1\.pdf/.test(skipErr) && /无需重复打印/.test(skipErr), skipErr);
        const skipNoticeInfo = await page.evaluate(() => {
          const els = Array.from(document.querySelectorAll('#error-list > div'));
          return els.map(d => ({ text: d.textContent, cls: d.className }));
        });
        ok('pro skip notice styled as info not error',
          skipNoticeInfo.length === 1 && /info/.test(skipNoticeInfo[0].cls)
          && /merged-skip/.test(skipNoticeInfo[0].cls)
          && !/⚠/.test(skipNoticeInfo[0].text), JSON.stringify(skipNoticeInfo));
        const skipStatus = await page.locator('#status').textContent();
        ok('pro skip status mentions skipped', /已跳过 1 张已合并发票/.test(skipStatus), skipStatus);
        // 只选一张已合并过的发票（全部被跳过）：状态为中性说明而非「未找到可拼版」报错
        await page.click('#btn-clear');
        await page.setInputFiles('#file-input', path.join(ROOT, 'test/fixtures/invoice-1.pdf'));
        await page.waitForFunction(() => /已跳过/.test(document.getElementById('status').textContent), null, { timeout: 10000 });
        const allSkipStatus = (await page.locator('#status').textContent()).trim();
        const allSkipCount = (await page.locator('#file-count').textContent()).trim();
        const allSkipInfo = await page.evaluate(() => {
          const els = Array.from(document.querySelectorAll('#error-list > div'));
          return els.map(d => ({ text: d.textContent, cls: d.className }));
        });
        ok('pro all skipped status friendly', allSkipCount === '0'
          && /已跳过 1 张已合并过的发票，无需重复打印/.test(allSkipStatus)
          && !/未找到可拼版/.test(allSkipStatus), allSkipStatus);
        ok('pro all skipped notice info only', allSkipInfo.length === 1 && /info/.test(allSkipInfo[0].cls)
          && /merged-skip/.test(allSkipInfo[0].cls)
          && !/⚠/.test(allSkipInfo[0].text), JSON.stringify(allSkipInfo));
        // 清空已合并记录后，残留的「已跳过」提示也应一并清除；再次选择时不出现旧提示
        await page.click('#btn-clear-merged');
        const afterClearErr = await page.locator('#error-list').textContent();
        ok('pro clear merged removes stale skip notice',
          afterClearErr.trim() === '' && !/已跳过/.test(await page.locator('#status').textContent()),
          afterClearErr);
        await page.setInputFiles('#file-input', path.join(ROOT, 'test/fixtures/invoice-1.pdf'));
        await page.waitForFunction(() => /文件已就绪/.test(document.getElementById('status').textContent), null, { timeout: 10000 });
        ok('pro re-import after clear has no stale skip notice',
          (await page.locator('#file-count').textContent()).trim() === '1'
          && !/已跳过/.test(await page.locator('#error-list').textContent())
          && !/已跳过/.test(await page.locator('#status').textContent()));
        await page.click('#btn-preview');
        await page.waitForFunction(() => /拼版完成/.test(document.getElementById('status').textContent), null, { timeout: 10000 });
        // 取消勾选「跳过已合并过的发票」：不跳过但保留并在列表标「已合并过」
        await page.uncheck('#skipMerged');
        await page.click('#btn-clear');
        await page.setInputFiles('#file-input', path.join(ROOT, 'test/fixtures/invoice-1.pdf'));
        await page.waitForFunction(() => /文件已就绪/.test(document.getElementById('status').textContent), null, { timeout: 10000 });
        const keepCount = (await page.locator('#file-count').textContent()).trim();
        const keepRow = await page.evaluate(() => {
          const row = document.querySelector('#file-list .file-row');
          return row ? { text: row.textContent, title: row.title, mergedPill: !!row.querySelector('.pill.merged') } : null;
        });
        ok('pro uncheck skip keeps merged invoice with tag',
          keepCount === '1' && keepRow && keepRow.mergedPill && /已合并过/.test(keepRow.text)
          && /历史记录/.test(keepRow.title) && /已合并打印过/.test(keepRow.title),
          keepCount + ' | ' + JSON.stringify(keepRow));
        ok('pro uncheck skip no skipped notice',
          !/已跳过/.test(await page.locator('#status').textContent())
          && !/已跳过/.test(await page.locator('#error-list').textContent()));
        // CSV 与 Excel 查重口径一致：含「查重」列
        const csvEl = await page.evaluate(() => {
          const orig = WCF.CSV.download;
          let out = '';
          WCF.CSV.download = function (r, f) { out = WCF.CSV.build(r, f); };
          document.getElementById('btn-csv').click();
          WCF.CSV.download = orig;
          return out;
        });
        ok('pro csv includes duplicate check column', /查重/.test(csvEl) && /,正常\s*$/m.test(csvEl), csvEl.slice(0, 160));
        await page.check('#skipMerged');
        await page.click('#btn-clear');
        await page.click('#btn-clear-merged');
        ok('pro clear merged resets count', (await page.locator('#merged-count').textContent()).trim() === '0');
        await page.click('#btn-clear');
        await page.setInputFiles('#file-input', path.join(ROOT, 'test/fixtures/invoice-1.pdf'));
        await page.waitForFunction(() => /文件已就绪/.test(document.getElementById('status').textContent), null, { timeout: 10000 });
        ok('pro after clear merged re-import allowed',
          (await page.locator('#file-count').textContent()).trim() === '1'
          && !/已跳过/.test(await page.locator('#status').textContent()));
      }

      if (ed === 'lite') {
        const files = [1, 2, 3, 4].map(i => path.join(ROOT, `test/fixtures/invoice-${i}.pdf`));
        await page.setInputFiles('#file-input', files);
        await page.waitForTimeout(800);
        const count = await page.locator('#file-count').textContent();
        ok('lite import 4 files', count.trim() === '4', count);
        const enabledAfterImport = await page.evaluate(() =>
          ['btn-preview', 'btn-download', 'btn-print'].every(id => !document.getElementById(id).disabled));
        ok('lite actions enabled after import', enabledAfterImport);
        await page.click('#btn-preview');
        await page.waitForTimeout(1500);
        const hidden = await page.locator('#preview-box').getAttribute('hidden');
        ok('lite preview generated', hidden === null, 'hidden=' + hidden);
        const status = await page.locator('#status').textContent();
        ok('lite merge status ok', /拼版完成/.test(status), status);
        await page.click('#btn-selfcheck');
        await page.waitForTimeout(200);
        const selfcheckHidden = await page.locator('#panel-selfcheck').getAttribute('hidden');
        ok('lite selfcheck panel opens', selfcheckHidden === null);
        const outbound2 = await page.locator('#wcf-outbound-count').textContent();
        ok('lite outbound still 0 after merge', outbound2.trim() === '0', outbound2);
      }

      if (ed === 'ultra') {
        ok('ultra finance panel present',
          (await page.locator('#btn-csv').count()) === 1 && (await page.locator('#btn-excel').count()) === 1);

        const pack = path.join(ROOT, `dist/wcf-ocr-pack-${VER}.wcfpack`);
        await page.setInputFiles('#ocr-pack-input', pack);
        await page.waitForFunction(() => /已加载/.test(document.getElementById('ocr-pack-status').textContent), null, { timeout: 30000 });
        ok('ultra ocr pack loaded', true);
        const outboundAfterPack = await page.locator('#wcf-outbound-count').textContent();
        ok('ultra outbound=0 after pack', outboundAfterPack.trim() === '0', outboundAfterPack);
        const pdfReady = await page.evaluate(async () => {
          await WCF.OCR.ensurePdfJs();
          return !!window.pdfjsLib;
        });
        ok('ultra pdf.js injected from pack', pdfReady === true, String(pdfReady));

        const pngBase64 = await page.evaluate(() => {
          const canvas = document.createElement('canvas');
          canvas.width = 900; canvas.height = 220;
          const ctx = canvas.getContext('2d');
          ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
          ctx.fillStyle = '#000000'; ctx.font = 'bold 56px sans-serif';
          ctx.fillText('INVOICE 123.45', 40, 130);
          return canvas.toDataURL('image/png').split(',')[1];
        });
        const img = path.join(ROOT, '.build/ocr-e2e-invoice.png');
        fs.writeFileSync(img, Buffer.from(pngBase64, 'base64'));
        const directText = await page.evaluate(async (b64) => {
          const bin = atob(b64);
          const arr = new Uint8Array(bin.length);
          for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
          return await Promise.race([
            WCF.OCR.recognizeImageBytes(arr, 'image/png'),
            new Promise(resolve => setTimeout(() => resolve('__TIMEOUT__'), 45000))
          ]);
        }, pngBase64);
        console.log('DIRECT OCR TEXT:', JSON.stringify(directText));
        await page.setInputFiles('#file-input', img);
        await page.waitForTimeout(15000);
        const errText = await page.locator('#error-list').textContent();
        ok('ultra image OCR no error', !/OCR/.test(errText), errText);
        const listText = await page.locator('#file-list').textContent();
        ok('ultra image OCR record tagged', /OCR/.test(listText), listText);

        // 扫描 PDF（无文本层）：用本地 pdf.js 渲染后 OCR，验证 getDocument().promise 路径
        const pdfBase64 = await page.evaluate(async (b64) => {
          const bin = atob(b64);
          const arr = new Uint8Array(bin.length);
          for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
          const doc = await PDFLib.PDFDocument.create();
          const img = await doc.embedPng(arr);
          const pg = doc.addPage([img.width, img.height]);
          pg.drawImage(img, { x: 0, y: 0, width: img.width, height: img.height });
          const bytes = await doc.save();
          let s = '';
          for (let i = 0; i < bytes.length; i += 0x8000) {
            s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
          }
          return btoa(s);
        }, pngBase64);
        const scannedText = await page.evaluate(async (b64) => {
          const bin = atob(b64);
          const arr = new Uint8Array(bin.length);
          for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
          return await Promise.race([
            WCF.OCR.recognizePdf(arr, 1),
            new Promise(resolve => setTimeout(() => resolve('__TIMEOUT__'), 45000))
          ]);
        }, pdfBase64);
        console.log('SCANNED PDF OCR TEXT:', JSON.stringify(scannedText));
        ok('ultra scanned pdf OCR text', /123\.45/.test(scannedText), scannedText);

        // 非发票图片：提示「疑似非发票」但不阻断，文件仍保留可拼版
        const nonInvoiceB64 = await page.evaluate(() => {
          const canvas = document.createElement('canvas');
          canvas.width = 900; canvas.height = 260;
          const ctx = canvas.getContext('2d');
          ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
          ctx.fillStyle = '#000000'; ctx.font = 'bold 42px sans-serif';
          ctx.fillText('MEETING MINUTES', 40, 80);
          ctx.font = '28px sans-serif';
          ctx.fillText('Agenda: Q3 planning and budget review', 40, 150);
          ctx.fillText('Attendees: Zhang San, Li Si', 40, 210);
          return canvas.toDataURL('image/png').split(',')[1];
        });
        const nonInvoiceImg = path.join(ROOT, '.build/meeting-minutes.png');
        fs.writeFileSync(nonInvoiceImg, Buffer.from(nonInvoiceB64, 'base64'));
        const countBefore = await page.locator('#file-count').textContent();
        await page.setInputFiles('#file-input', nonInvoiceImg);
        await page.waitForTimeout(15000);
        const countAfter = await page.locator('#file-count').textContent();
        ok('ultra non-invoice retained', Number(countAfter) === Number(countBefore) + 1,
          countBefore + ' -> ' + countAfter);
        const listAfter = await page.locator('#file-list').textContent();
        ok('ultra non-invoice flagged', /疑似非发票/.test(listAfter), listAfter);
        const errAfter = await page.locator('#error-list').textContent();
        ok('ultra non-invoice warning shown', /疑似非发票/.test(errAfter), errAfter);
        const suspectRow = await page.evaluate(() => {
          const row = Array.from(document.querySelectorAll('#file-list .file-row'))
            .find(r => /疑似非发票/.test(r.textContent));
          return row ? { text: row.textContent, title: row.title } : null;
        });
        ok('ultra suspect row hides guessed item/category',
          suspectRow && /疑似非发票/.test(suspectRow.text) && !/其他/.test(suspectRow.text)
          && /文件名：/.test(suspectRow.title) && !/项目名称|报销类别/.test(suspectRow.title),
          JSON.stringify(suspectRow));

        // 一键移除全部疑似非发票，避免文件夹导入时逐个点击删除
        const cleanLabel = await page.locator('#btn-clean-suspect').textContent();
        ok('ultra clean suspect button visible', await page.locator('#btn-clean-suspect').isVisible());
        ok('ultra clean suspect shows count', /移除疑似非发票（1）/.test(cleanLabel), cleanLabel);
        await page.click('#btn-clean-suspect');
        await page.waitForTimeout(150);
        const countAfterClean = await page.locator('#file-count').textContent();
        ok('ultra clean suspect removes files', Number(countAfterClean) === Number(countAfter) - 1,
          countAfter + ' -> ' + countAfterClean);
        const listAfterClean = await page.locator('#file-list').textContent();
        const errAfterClean = await page.locator('#error-list').textContent();
        ok('ultra clean suspect clears rows & warning',
          !/疑似非发票/.test(listAfterClean) && !/疑似非发票（已保留/.test(errAfterClean),
          listAfterClean + ' | ' + errAfterClean);
        ok('ultra clean suspect button hidden', await page.locator('#btn-clean-suspect').isHidden());

        // 勾选「导入后自动排除疑似非发票」：识别完成后直接过滤，不入列表且在提示区列出文件名
        await page.check('#autoFilter');
        const countBeforeAuto = await page.locator('#file-count').textContent();
        await page.setInputFiles('#file-input', nonInvoiceImg);
        await page.waitForFunction(() => /已自动排除/.test(document.getElementById('error-list').textContent), null, { timeout: 45000 });
        const countAfterAuto = await page.locator('#file-count').textContent();
        ok('ultra auto filter excludes non-invoice', countAfterAuto === countBeforeAuto,
          countBeforeAuto + ' -> ' + countAfterAuto);
        const autoMsg = await page.locator('#error-list').textContent();
        ok('ultra auto filter reports excluded name',
          /已自动排除 1 个疑似非发票文件/.test(autoMsg) && /meeting-minutes\.png/.test(autoMsg), autoMsg);

        // 含「发票」字样的界面截图（无发票号码/金额）：OCR 虽识别出标题词，仍判疑似并自动排除
        const uiShotB64 = await page.evaluate(() => {
          const canvas = document.createElement('canvas');
          canvas.width = 720; canvas.height = 220;
          const ctx = canvas.getContext('2d');
          ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
          ctx.fillStyle = '#000000'; ctx.font = 'bold 40px "Microsoft YaHei", sans-serif';
          ctx.fillText('发票管理 打印助手 菜单', 30, 90);
          ctx.font = '30px "Microsoft YaHei", sans-serif';
          ctx.fillText('文件 编辑 查看 帮助', 30, 160);
          return canvas.toDataURL('image/png').split(',')[1];
        });
        const uiShot = path.join(ROOT, '.build/menu-e2e.png');
        fs.writeFileSync(uiShot, Buffer.from(uiShotB64, 'base64'));
        const countBeforeUi = await page.locator('#file-count').textContent();
        await page.setInputFiles('#file-input', uiShot);
        await page.waitForFunction(() => /menu-e2e\.png/.test(document.getElementById('error-list').textContent), null, { timeout: 45000 });
        const countAfterUi = await page.locator('#file-count').textContent();
        const autoMsgUi = await page.locator('#error-list').textContent();
        ok('ultra OCR title-only screenshot auto excluded',
          countAfterUi === countBeforeUi && /已自动排除 1 个疑似非发票文件：menu-e2e\.png/.test(autoMsgUi), autoMsgUi);

        // 批量 OCR：进行中显示当前文件与 x / N，完成后保留 100% 进度与用时
        const batchImgs = [0, 1, 2].map(i => {
          const p = path.join(ROOT, `.build/ocr-batch-${i}.png`);
          fs.writeFileSync(p, Buffer.from(pngBase64, 'base64'));
          return p;
        });
        await page.setInputFiles('#file-input', batchImgs);
        await page.waitForFunction(() => {
          const box = document.getElementById('extract-progress');
          return box && !box.hidden && !box.classList.contains('done')
            && /正在识别/.test((document.getElementById('extract-progress-label') || {}).textContent || '');
        }, null, { timeout: 5000 });
        const midProgress = await page.evaluate(() => ({
          label: document.getElementById('extract-progress-label').textContent,
          count: document.getElementById('extract-progress-count').textContent,
          name: document.getElementById('extract-progress-name').textContent
        }));
        ok('ultra batch OCR shows live progress',
          /正在识别/.test(midProgress.label) && /\/ 3/.test(midProgress.count) && /当前：/.test(midProgress.name),
          JSON.stringify(midProgress));
        await page.waitForFunction(() => {
          const box = document.getElementById('extract-progress');
          return box && box.classList.contains('done');
        }, null, { timeout: 60000 });
        const doneProgress = await page.evaluate(() => ({
          label: document.getElementById('extract-progress-label').textContent,
          count: document.getElementById('extract-progress-count').textContent,
          name: document.getElementById('extract-progress-name').textContent,
          status: document.getElementById('status').textContent
        }));
        ok('ultra batch OCR shows done state with elapsed time',
          /识别完成/.test(doneProgress.label) && /3 \/ 3/.test(doneProgress.count)
          && /用时/.test(doneProgress.name) && /识别完成（用时/.test(doneProgress.status),
          JSON.stringify(doneProgress));

        const outboundAfterOcr = await page.locator('#wcf-outbound-count').textContent();
        ok('ultra outbound=0 after OCR', outboundAfterOcr.trim() === '0', outboundAfterOcr);
      }
      await page.close();
    }
  } finally {
    await browser.close();
  }
  console.log(`\nTOTAL pass=${pass} fail=${fail}`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error('E2E ERROR', e.message); process.exit(1); });
