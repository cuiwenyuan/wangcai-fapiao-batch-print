/* 集成测试：真实 pdf-lib 拼版 + 隐私层拦截 + 构建产物结构
 * 关键：被测代码与测试驱动在同一 realm（vm context）内运行，避免跨 realm 类型假象。 */
const fs = require('fs');
const vm = require('vm');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
// 与 build.pl 一致：版本号按构建当天日期动态生成（v1.0.<年>.<月日>）
const _d = new Date();
const _p2 = (n) => String(n).padStart(2, '0');
const VER = `v1.0.${_d.getFullYear()}.${_p2(_d.getMonth() + 1)}${_p2(_d.getDate())}`;
let pass = 0, fail = 0;
function ok(n, c, d) { if (c) { pass++; console.log('PASS ' + n); } else { fail++; console.log('FAIL ' + n + (d !== undefined ? ' :: ' + d : '')); } }

const sandbox = { console, Uint8Array, ArrayBuffer, TextDecoder, TextEncoder, Date, Math, JSON, Promise,
  parseFloat, parseInt, isNaN, setTimeout, clearTimeout, document: undefined };
sandbox.window = sandbox; sandbox.globalThis = sandbox;
sandbox.__report = (name, cond, detail) => ok(name, cond, detail);
vm.createContext(sandbox);

vm.runInContext(fs.readFileSync(path.join(ROOT, '.build/vendor/pdf-lib.min.js'), 'utf8'), sandbox);
for (const m of ['src/core/util.js', 'src/core/layout.js', 'src/core/crop.js', 'src/core/pdfbox.js', 'src/core/pdftext.js', 'src/core/contentbox.js', 'src/core/pdfengine.js', 'src/p1/extract.js', 'src/p1/reimburse.js']) {
  vm.runInContext(fs.readFileSync(path.join(ROOT, m), 'utf8'), sandbox, { filename: m });
}

const driver = `
(async () => {
  const PL = PDFLib;
  __report('pdf-lib loaded', !!PL && !!PL.PDFDocument);

  async function makeSource(nPages, size, contentOnly) {
    const doc = await PL.PDFDocument.create();
    const sz = size || [300, 150];
    for (let i = 0; i < nPages; i++) {
      const p = doc.addPage(sz);
      const f = await doc.embedFont(PL.StandardFonts.Helvetica);
      if (contentOnly) {
        // 内容只画在页面中间小块（模拟真实数电发票：整页 A4，发票在中间）
        p.drawText('INVOICE ' + (i+1), { x: sz[0]*0.25, y: sz[1]*0.6, size: 16, font: f });
      } else {
        p.drawText('INVOICE ' + (i+1), { x: 20, y: 60, size: 20, font: f });
      }
    }
    return await doc.save();
  }

  // patch drawPage 记录每次绘制尺寸
  const drawCalls = [];
  const proto = PL.PDFPage.prototype;
  const origDraw = proto.drawPage;
  proto.drawPage = function (embedded, opts) {
    drawCalls.push({ x: opts.x, y: opts.y, w: opts.width, h: opts.height });
    return origDraw.apply(this, arguments);
  };

  try {
    // --- 真实内容框检测：pdf-lib 解析 fixture，得到小于整页的框 ---
    if (typeof FIXTURE_BYTES !== 'undefined' && FIXTURE_BYTES) {
      const detected = await WCF.ContentBox.detectAll(FIXTURE_BYTES);
      const db = detected && detected[0];
      __report('detectAll returns box', !!db, JSON.stringify(db));
      __report('detected box smaller than page', !!db && (db.w * db.h) < 0.9,
        db ? (db.w * db.h).toFixed(3) : 'null');
    }
    // --- 真实滴滴发票：整页 clip 路径不得污染，检测框高度应明显小于整页 ---
    if (typeof REAL_FIXTURES !== 'undefined') {
      for (const rf of REAL_FIXTURES) {
        const bs = await WCF.ContentBox.detectAll(rf.bytes);
        const b = bs && bs[0];
        __report('real ' + rf.name + ' box detected', !!b, JSON.stringify(b));
        __report('real ' + rf.name + ' not full page', !!b && b.h < 0.9,
          b ? ('h=' + b.h.toFixed(3)) : 'null');
      }
    }

    const src = await makeSource(4);
    __report('source pdf bytes', src.length > 100, '' + src.length);
    const merged = await WCF.PdfEngine.merge([{ bytes: src, name: 'test.pdf' }],
      { rows: 2, cols: 2, paper: 'A4', cropLines: true, numbering: true });
    __report('merged bytes', merged.length > 100, '' + merged.length);
    const outDoc = await PL.PDFDocument.load(merged);
    __report('4 pages -> 1 sheet', outDoc.getPageCount() === 1, '' + outDoc.getPageCount());
    const pg = outDoc.getPage(0);
    __report('sheet is A4', Math.abs(pg.getWidth()-595.28) < 1 && Math.abs(pg.getHeight()-841.89) < 1,
      pg.getWidth().toFixed(1)+'x'+pg.getHeight().toFixed(1));

    const src6 = await makeSource(6);
    drawCalls.length = 0;
    const merged6 = await WCF.PdfEngine.merge([{ bytes: src6, name: 't6.pdf' }], { rows: 2, cols: 2 });
    const doc6 = await PL.PDFDocument.load(merged6);
    __report('6 pages -> 2 sheets', doc6.getPageCount() === 2, '' + doc6.getPageCount());
    // 多 PDF / 多页回归：第二张 A4 的格位必须落在页面内，且与第一张同位置复用
    __report('6 pages all draws within A4', drawCalls.length === 6 &&
      drawCalls.every(d => d.x >= 0 && d.y >= 0 && d.x + d.w <= 595.28 + 0.5 && d.y + d.h <= 841.89 + 0.5),
      JSON.stringify(drawCalls));
    __report('6 pages second sheet reuses first sheet coords', drawCalls.length === 6 &&
      Math.abs(drawCalls[4].x - drawCalls[0].x) < 0.01 && Math.abs(drawCalls[4].y - drawCalls[0].y) < 0.01 &&
      Math.abs(drawCalls[5].x - drawCalls[1].x) < 0.01 && Math.abs(drawCalls[5].y - drawCalls[1].y) < 0.01,
      JSON.stringify(drawCalls));

    const mergedDup = await WCF.PdfEngine.merge([{ bytes: src, name: 't.pdf' }], { rows: 2, cols: 2, dup: true });
    const docDup = await PL.PDFDocument.load(mergedDup);
    __report('dup -> 2 sheets', docDup.getPageCount() === 2, '' + docDup.getPageCount());

    // --- 自动裁边：内容在 A4 页中间小块，有 box 时应显著放大 ---
    const a4src = await makeSource(1, [595.28, 841.89], true);
    drawCalls.length = 0;
    await WCF.PdfEngine.merge([{ bytes: a4src, name: 'a4.pdf', boxes: [null] }], { rows: 2, cols: 1, paper: 'A4' });
    const wNoCrop = drawCalls[0].w;
    drawCalls.length = 0;
    const contentBox = { x: 0.22, y: 0.55, w: 0.56, h: 0.12 };
    await WCF.PdfEngine.merge([{ bytes: a4src, name: 'a4.pdf', boxes: [contentBox] }], { rows: 2, cols: 1, paper: 'A4' });
    const wCrop = drawCalls[0].w;
    __report('crop enlarges draw width', wCrop > wNoCrop * 1.5,
      'noCrop=' + wNoCrop.toFixed(0) + ' crop=' + wCrop.toFixed(0));

    // --- 报销单：交通费含火车+打车；无 canvas 环境走 ASCII 兜底，不得抛 WinAnsi 编码异常 ---
    const rdata = WCF.Reimburse.buildRows(
      [{ amount: 20.7, isRide: true }, { amount: 553, isTrain: true }, { amount: 9.9 }], 'travel');
    const tf = rdata.rows.find(x => x[0] === '交通费');
    __report('reimburse 交通费含火车+打车', tf && tf[1] === 573.7, JSON.stringify(rdata.rows));
    const rpdf = await WCF.Reimburse.toPdf(rdata);
    __report('reimburse pdf bytes', rpdf && rpdf.length > 100, rpdf ? '' + rpdf.length : 'null');
    const rdoc = await PL.PDFDocument.load(rpdf);
    __report('reimburse pdf 1 page', rdoc.getPageCount() === 1, '' + rdoc.getPageCount());

    // 新分类进入差旅报销单：加油/机票计入交通费，住宿单列，通讯不计交通
    const rdata2 = WCF.Reimburse.buildRows([
      { amount: 100, category: '交通-加油' },
      { amount: 300, category: '交通-飞机' },
      { amount: 200, category: '住宿费' },
      { amount: 50, category: '通讯费' }
    ], 'travel');
    const traffic2 = rdata2.rows.find(x => x[0] === '交通费');
    const lodging2 = rdata2.rows.find(x => x[0] === '住宿费');
    __report('reimburse 交通费含加油和机票', traffic2 && traffic2[1] === 400, JSON.stringify(rdata2.rows));
    __report('reimburse 住宿费单列', lodging2 && lodging2[1] === 200, JSON.stringify(rdata2.rows));

    // 文档复用：一份 PDF 只解析一次，文本提取/裁边/拼版共用同一 PDFDocument
    const cached = await WCF.PdfText.load(FIXTURE_BYTES);
    const info = WCF.PdfText.inspectDoc(cached);
    const cachedBoxes = await WCF.ContentBox.detectAllFromDoc(cached, FIXTURE_BYTES);
    __report('cached doc inspect', info.pageCount >= 1 && typeof info.text === 'string', JSON.stringify(info.pageCount));
    __report('cached doc boxes', Array.isArray(cachedBoxes) && cachedBoxes.length === info.pageCount, JSON.stringify(cachedBoxes.length));
    const cachedMerged = await WCF.PdfEngine.merge([{ bytes: FIXTURE_BYTES, doc: cached, boxes: cachedBoxes, name: 'cached.pdf' }], { rows: 2, cols: 2, cropLines: true, numbering: true });
    const cachedOutDoc = await PL.PDFDocument.load(cachedMerged);
    __report('cached doc merge', cachedOutDoc.getPageCount() === 1, '' + cachedOutDoc.getPageCount());
  } catch (e) {
    __report('pdf merge flow', false, e.message);
  }
})();
`;

(async () => {
  // 注入真实发票样本字节，供 vm 内做内容框检测
  sandbox.FIXTURE_BYTES = new Uint8Array(fs.readFileSync(path.join(ROOT, 'test/fixtures/invoice-1.pdf')));
  // 真实滴滴发票夹具为隐私敏感文件、不入库：缺失时优雅跳过相关断言
  let realFixtures = [];
  try {
    realFixtures = ['didi-invoice-A.pdf', 'didi-invoice-B.pdf'].map(function (n) {
      return { name: n, bytes: new Uint8Array(fs.readFileSync(path.join(ROOT, 'test/fixtures', n))) };
    });
  } catch (e) {
    console.log('[integration] 真实发票夹具缺失（不入库的隐私文件），跳过 real fixture 断言');
  }
  sandbox.REAL_FIXTURES = realFixtures;
  vm.runInContext(driver, sandbox);
  // 等待 vm 内异步完成：轮询 microtask
  await new Promise(r => setTimeout(r, 1500));

  // 隐私层测试（单独 context，宿主 realm）
  const ps = { console, Date, Object, Array, String, Error, Promise };
  ps.window = ps; ps.globalThis = ps; ps.navigator = {};
  vm.createContext(ps);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'src/core/util.js'), 'utf8'), ps);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'src/core/privacy.js'), 'utf8'), ps);
  ps.fetch = () => Promise.resolve({ ok: true });
  ps.WCF.Privacy.install();
  ok('privacy installed', ps.WCF.Privacy.state.installed === true);
  ok('outbound starts 0', ps.WCF.Privacy.getOutboundCount() === 0);
  let rejected = false;
  try { await ps.fetch('https://evil.example'); } catch (e) { rejected = true; }
  ok('fetch intercepted+rejected', rejected === true);
  ok('outbound counter = 1', ps.WCF.Privacy.getOutboundCount() === 1, '' + ps.WCF.Privacy.getOutboundCount());
  ok('intercept logged', ps.WCF.Privacy.state.intercepts.length === 1);

  for (const ed of ['lite', 'standard', 'pro', 'ultra']) {
    const html = fs.readFileSync(path.join(ROOT, `dist/wangcai-fapiao-batch-print-${ed}-${VER}.html`), 'utf8');
    ok(`${ed} has CSP`, html.includes("connect-src 'none'"));
    ok(`${ed} has app marker`, html.includes('__WCF_APP_CODE_START__'));
    ok(`${ed} has pdf-lib`, html.includes('PDFDocument') || html.includes('PDFLib'));
  }

  console.log(`\nTOTAL pass=${pass} fail=${fail}`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error('INTEGRATION ERROR', e); process.exit(1); });
