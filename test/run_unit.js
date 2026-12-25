/* 核心逻辑单元测试（Node.js 执行真实 JS 模块） */
const fs = require('fs');
const vm = require('vm');
const path = require('path');
const zlib = require('zlib');

const ROOT = path.resolve(__dirname, '..');
const MODULES = [
  'src/core/util.js', 'src/core/layout.js', 'src/core/crop.js', 'src/core/pdfbox.js',
  'src/core/importer.js',
  'src/p1/extract.js', 'src/p1/dedup.js', 'src/p1/mergedlog.js', 'src/p1/sortrename.js',
  'src/p1/formats.js', 'src/p1/csv.js', 'src/p1/excel.js',
  'src/p1/ofd.js', 'src/p1/ocr.js'
];

/* Node 无 DOMParser：用最小实现覆盖 xmlToRecord 的标签名/textContent 读取 */
class FakeDOMParser {
  parseFromString(xml) {
    const nodes = [];
    const re = /<([^\s/>]+)[^>]*>([^<]*)<\/\1>/g;
    let m;
    while ((m = re.exec(xml))) {
      nodes.push({ nodeName: m[1], localName: m[1].split(':').pop(), textContent: m[2].trim() });
    }
    return {
      getElementsByTagName(name) {
        return name === '*' ? nodes : nodes.filter(n => n.nodeName === name || n.localName === name);
      }
    };
  }
}

const ocrCalls = [];
const pdfCalls = [];
const canvasStub = {
  width: 0, height: 0,
  getContext: () => ({ fillStyle: '', fillRect() {}, drawImage() {} }),
  toBlob(cb) { cb({ arrayBuffer: async () => new Uint8Array([1, 2, 3]).buffer }); }
};
const sandbox = {
  console, TextDecoder, TextEncoder, DOMParser: FakeDOMParser, WebAssembly,
  Response, DecompressionStream, Blob,
  URL: { createObjectURL: () => 'blob:wcf-test', revokeObjectURL: () => {} },
  document: {
    createElement: (tag) => tag === 'canvas' ? Object.assign({}, canvasStub) : { style: {} },
    head: { appendChild() {} },
    documentElement: { appendChild() {} }
  },
  pdfjsLib: {
    GlobalWorkerOptions: {},
    getDocument(opts) {
      pdfCalls.push(opts);
      return { promise: Promise.resolve({
        numPages: 1,
        getPage: async () => ({
          getViewport: () => ({ width: 100, height: 100 }),
          render: () => ({ promise: Promise.resolve() }),
          cleanup() {}
        }),
        destroy() {}
      }) };
    }
  },
  Tesseract: {
    createWorker: async (langs, oem, opts) => {
      ocrCalls.push({ langs, oem, opts });
      return { recognize: async () => ({ data: { text: 'OCR TEST' } }), terminate: async () => {} };
    }
  }
};
sandbox.window = sandbox;
sandbox.globalThis = sandbox;
vm.createContext(sandbox);

for (const m of MODULES) {
  const code = fs.readFileSync(path.join(ROOT, m), 'utf8');
  try { vm.runInContext(code, sandbox, { filename: m }); }
  catch (e) { console.error('LOAD FAIL', m, e.message); process.exit(1); }
}
const WCF = sandbox.WCF;
if (!WCF) { console.error('WCF namespace missing'); process.exit(1); }

let pass = 0, fail = 0;
const out = [];
function ok(name, cond, detail) {
  if (cond) { pass++; out.push('PASS ' + name); }
  else { fail++; out.push('FAIL ' + name + (detail !== undefined ? ' :: ' + detail : '')); }
}
const approx = (a, b, t) => Math.abs(a - b) <= (t || 0.001);

// ---------- Layout ----------
const L = WCF.Layout.compute({ pageCount: 6, rows: 2, cols: 3 });
ok('layout cells=6', L.cells.length === 6, '' + L.cells.length);
ok('layout A4 size', approx(L.pageW, 595.28) && approx(L.pageH, 841.89), L.pageW + ',' + L.pageH);
ok('layout 4in1 scale=0.90', WCF.Layout.compute({ pageCount: 4, rows: 2, cols: 2 }).scale === 0.90);
ok('layout 6in1 scale=0.95', L.scale === 0.95);
const L2 = WCF.Layout.compute({ pageCount: 4, rows: 2, cols: 2 });
ok('layout cells in bounds', L2.cells.every(c => c.x >= 0 && c.y >= 0 && c.x + c.w <= L2.pageW + 0.01 && c.y + c.h <= L2.pageH + 0.01));
// 多张 A4：第二张起必须复用同一套格位，不能让行号继续增大把 y 推成负值（多 PDF 空白页回归）
const LMulti = WCF.Layout.compute({ pageCount: 6, rows: 2, cols: 2 });
ok('layout multi-sheet cells in bounds', LMulti.cells.every(c => c.x >= 0 && c.y >= 0 && c.x + c.w <= LMulti.pageW + 0.01 && c.y + c.h <= LMulti.pageH + 0.01));
const sameCell = (a, b) => approx(a.x, b.x) && approx(a.y, b.y) && approx(a.w, b.w) && approx(a.h, b.h);
ok('layout second sheet repeats first sheet coords',
  sameCell(LMulti.cells[4], LMulti.cells[0]) && sameCell(LMulti.cells[5], LMulti.cells[1]));
const L3 = WCF.Layout.compute({ pageCount: 2, rows: 2, cols: 1, paper: 'A5', orientation: 'landscape' });
ok('layout A5 landscape', approx(L3.pageW, 595.28) && approx(L3.pageH, 419.53), L3.pageW + ',' + L3.pageH);
const f = WCF.Layout.fit(100, 100, { x: 0, y: 0, w: 100, h: 200 }, 1);
ok('fit aspect ratio', approx(f.w, f.h) && f.w <= 100 && f.h <= 200, f.w + ',' + f.h);
// 预计张数估算（生成预览前显示）
ok('estimate 9 pages 2in1 = 5', WCF.Layout.estimateSheets({ totalPages: 9, rows: 2, cols: 1 }) === 5);
ok('estimate 9 pages 4in1 = 3', WCF.Layout.estimateSheets({ totalPages: 9, rows: 2, cols: 2 }) === 3);
ok('estimate dup doubles', WCF.Layout.estimateSheets({ totalPages: 9, rows: 2, cols: 1, dup: true }) === 9);
ok('estimate 6 pages 6in1 = 1', WCF.Layout.estimateSheets({ totalPages: 6, rows: 3, cols: 2 }) === 1);
ok('estimate empty = 0', WCF.Layout.estimateSheets({ totalPages: 0, rows: 2, cols: 1 }) === 0);

// ---------- Crop 动态填充 ----------
// 源页 A4，内容框只占中间 60%×40%，单元格 300×200
const cell = { x: 0, y: 0, w: 300, h: 200 };
const box = { x: 0.2, y: 0.3, w: 0.6, h: 0.4 };
const pl = WCF.Crop.placement(595.28, 841.89, box, cell, 1);
// 内容框等比放入单元格：不得溢出，且至少填满一个方向（保持宽高比时两向不可能同时填满）
ok('crop content fits cell', pl.contentW <= cell.w + 0.01 && pl.contentH <= cell.h + 0.01,
  pl.contentW.toFixed(2) + 'x' + pl.contentH.toFixed(2));
ok('crop fills limiting dimension', approx(Math.max(pl.contentW / cell.w, pl.contentH / cell.h), 1, 0.01),
  (pl.contentW / cell.w).toFixed(3) + ',' + (pl.contentH / cell.h).toFixed(3));
// 用户核心诉求：相比把整页等比缩放居中，裁边后内容必须明显放大
const fullK = Math.min(cell.w / 595.28, cell.h / 841.89);
const noCropW = (box.w * 595.28) * fullK, noCropH = (box.h * 841.89) * fullK;
ok('crop enlarges vs no crop', pl.contentW > noCropW * 1.5 && pl.contentH > noCropH * 1.5,
  pl.contentW.toFixed(1) + '/' + noCropW.toFixed(1) + ' ' + pl.contentH.toFixed(1) + '/' + noCropH.toFixed(1));
ok('crop marked cropped', pl.cropped === true);
// 整页（无裁边）不应放大到超过单元格
const plFull = WCF.Crop.placement(595.28, 841.89, null, cell, 1);
ok('crop full page contained', plFull.contentW <= 300.01 && plFull.contentH <= 200.01,
  plFull.contentW.toFixed(1) + 'x' + plFull.contentH.toFixed(1));
ok('crop full not marked', plFull.cropped === false);
// 内容居中：整页绘制后内容框中心应落在单元格中心
const cbx = pl.x + (box.x + box.w / 2) * pl.width;
const cby = pl.y + (box.y + box.h / 2) * pl.height;
ok('crop content centered x', approx(cbx, cell.x + cell.w / 2, 0.01), '' + cbx.toFixed(2));
ok('crop content centered y', approx(cby, cell.y + cell.h / 2, 0.01), '' + cby.toFixed(2));
ok('worthCropping small box', WCF.Crop.worthCropping({ w: 0.6, h: 0.4 }) === true);
ok('worthCropping full box', WCF.Crop.worthCropping({ w: 0.95, h: 0.95 }) === false);

// ---------- 三种填充方式 fitMode ----------
const pContain = WCF.Crop.placement(595.28, 841.89, box, cell, 0.95, 'contain');
const pCover   = WCF.Crop.placement(595.28, 841.89, box, cell, 0.95, 'cover');
const pShrink  = WCF.Crop.placement(595.28, 841.89, box, cell, 0.95, 'shrink');
ok('fitMode cover >= contain', pCover.k > pContain.k, pContain.k.toFixed(3) + ' -> ' + pCover.k.toFixed(3));
ok('fitMode cover no overflow', pCover.contentW <= cell.w + 0.01 && pCover.contentH <= cell.h + 0.01,
  pCover.contentW.toFixed(1) + 'x' + pCover.contentH.toFixed(1));
ok('fitMode shrink <= contain', pShrink.k <= pContain.k + 1e-9, pShrink.k.toFixed(3) + ' vs ' + pContain.k.toFixed(3));
// 小内容框：shrink 保持 1:1 不放大，contain 会放大
const smallBox = { x: 0.4, y: 0.4, w: 0.1, h: 0.1 };
const sShrink = WCF.Crop.placement(595.28, 841.89, smallBox, cell, 0.95, 'shrink');
const sContain = WCF.Crop.placement(595.28, 841.89, smallBox, cell, 0.95, 'contain');
ok('fitMode shrink never enlarges', sShrink.k <= 1 + 1e-9, '' + sShrink.k.toFixed(3));
ok('fitMode contain enlarges small box', sContain.k > 1, '' + sContain.k.toFixed(3));
ok('fitMode defaults contain', WCF.Crop.placement(595.28, 841.89, box, cell, 1).fitMode === 'contain');

// ---------- PdfBox 内容流坐标解析（纯 pdf-lib，无 pdf.js） ----------
const PB = WCF.PdfBox;
ok('pdfbox tokenize numbers', PB.tokenize('1 0 0 1 20 260 Tm').filter(t => t.t === 'num').length === 6);
const spStream = 'q 1 0 0 1 20 260 Tm (HELLO) Tj ET Q q 50 40 100 20 re f Q';
const sp = PB.scanPoints(spStream);
ok('pdfbox scan text point', sp.points.some(p => approx(p[0], 20, 0.01) && approx(p[1], 260, 0.01)));
ok('pdfbox scan vector rect', sp.hasVector === true && sp.points.some(p => approx(p[0], 150, 0.01) && approx(p[1], 60, 0.01)));
const nb = PB.normalize([[0, 0], [100, 0], [100, 50], [0, 50]], 400, 200);
ok('pdfbox normalize bbox', nb && approx(nb.x, 0, 0.05) && approx(nb.w, 0.25, 0.02), nb ? JSON.stringify(nb) : 'null');
// 整页 clip 路径 (m l h W n) 不得计入内容——真实发票开头有此模式
const clipStream = '0 800 m 595 800 l 595 0 l 0 0 l h W n ' +
  'BT 1 0 0 1 100 500 Tm (INV) Tj ET ' +
  'q 1 0 0 1 50 400 cm 10 10 100 20 re f Q';
const clipped = PB.scanPoints(clipStream);
const clippedBox = PB.normalize(clipped.points, 595, 800);
ok('pdfbox ignores clip path', clippedBox && clippedBox.y > 0.3 && clippedBox.h < 0.65,
  clippedBox ? JSON.stringify(clippedBox) : 'null');

// ---------- Extract ----------
const r = WCF.Extract.parseText('增值税电子普通发票 价税合计 ¥1,234.56 发票号码 12345678 开票日期 2026-01-15 销售方名称：某某科技');
ok('extract amount', r.amount === 1234.56, '' + r.amount);
ok('extract number', r.number === '12345678', r.number);
ok('extract date', r.date === '2026-01-15', r.date);
ok('extract seller', /某某科技/.test(r.seller || ''), r.seller);
const t = WCF.Extract.parseText('铁路电子客票 乘车人 张三 车次 G101 行程 北京南-上海虹桥 票价 ¥553.00');
ok('train detected', t.isTrain === true);
ok('train passenger', t.passenger === '张三', t.passenger);
ok('train no', t.train === 'G101', t.train);
ok('train route', /北京南-上海虹桥/.test(t.route || ''), t.route);
ok('train fare as amount', t.amount === 553, '' + t.amount);
/* 滴滴打车数电普票（真实文本结构，来自用户滴滴发票）：标题「旅客运输服务」+ 行程「出租车」，不是火车票 */
const ride = WCF.Extract.parseText('电子发票（普通发票） 旅客运输服务 开票日期: 2026年12月15日 名称： 北京滴滴出行科技有限公司 *交通运输服务*客运服 务费 出行人 有效身份证件号 出行日期 交通工具类型 出租车 价税合计 （ 小 写 ） 20.70');
ok('didi not train', ride.isTrain === false);
ok('didi is ride', ride.isRide === true, 'isRide=' + ride.isRide);
ok('didi amount', ride.amount === 20.7, '' + ride.amount);
/* 逐字加空格的旅客运输服务发票（用户反馈曹操出行 PDF）：数字与小数点同样逐字空格，
   标签集中在前、值集中在后，且 20 位发票号与 2026 年日期紧连 */
const glyphText = '电 子 发 票 （ 普 通 发 票 ） 旅 客 运 输 服 务 发 票 号 码 ： 开 票 日 期 ： '
  + '购 买 方 信 息 销 售 方 信 息 名 称 ： 统 一 社 会 信 用 代 码 / 纳 税 人 识 别 号 ： '
  + '出 行 人 价 税 合 计 （ 大 写 ） （ 小 写 ） 开 票 人 ： '
  + '2 6 5 1 7 0 0 0 0 0 0 0 0 0 0 0 0 0 0 1 2 0 2 6 年 1 2 月 2 5 日 '
  + '北 京 测 试 商 贸 有 限 公 司 9 1 1 1 0 4 0 0 M A 0 0 0 0 0 0 0 X '
  + '成 都 出 行 科 技 有 限 公 司 9 1 5 1 0 1 0 0 M A 0 0 0 0 0 0 0 Y '
  + '* 交 通 运 输 服 务 * 客 运 服 务 费 ¥ 1 4 . 3 4 ¥ 0 . 4 3 壹 拾 肆 圆 柒 角 柒 分 ¥ 1 4 . 7 7 张 三';
const glyph = WCF.Extract.parseText(glyphText);
ok('glyph spaced number', glyph.number === '26517000000000000001', glyph.number);
ok('glyph spaced amount', glyph.amount === 14.77, '' + glyph.amount);
ok('glyph spaced date', glyph.date === '2026-12-25', glyph.date);
ok('glyph spaced seller & buyer',
  glyph.seller === '成都出行科技有限公司' && glyph.buyer === '北京测试商贸有限公司',
  glyph.seller + ' | ' + glyph.buyer);
ok('glyph spaced invoice type', glyph.invoiceType === '增值税普通发票', glyph.invoiceType);
ok('car-only train text', WCF.Extract.parseText('车次 G5 北京南 上海虹桥').isTrain === true);

// 费用分类扩展：加油 / 通讯 / 购物 / 住宿 / 餐饮，购买方不得误导分类
const fuel = WCF.Extract.parseText('增值税电子普通发票 销售方名称：中国石化加油站 价税合计 ¥200.00');
ok('fuel category', fuel.category === '交通-加油', fuel.category);
const telecom = WCF.Extract.parseText('销售方名称：中国移动通信集团北京有限公司 *通信服务*话费 ¥100.00');
ok('telecom category', telecom.category === '通讯费', telecom.category);
const shopping = WCF.Extract.parseText('购买方名称：中国移动通信集团 销售方名称：北京京东世纪贸易有限公司 办公用品 ¥300.00');
ok('shopping category', shopping.category === '办公/采购', shopping.category);
ok('shopping seller', shopping.seller === '北京京东世纪贸易有限公司', shopping.seller);
ok('shopping buyer', shopping.buyer === '中国移动通信集团', shopping.buyer);
ok('buyer does not drive category', shopping.seller && /京东/.test(shopping.seller), shopping.seller);
ok('lodging category', WCF.Extract.parseText('销售方名称：北京某某酒店有限公司 住宿费 ¥400.00').category === '住宿费');
ok('dining category', WCF.Extract.parseText('销售方名称：某某餐饮管理有限公司 餐饮服务 ¥80.00').category === '餐饮费');
ok('service classified as IT', WCF.Extract.parseText('销售方名称：某某科技有限公司 技术服务费 ¥500.00').category === '技术服务/软件');
ok('ride keeps its category', WCF.Extract.categoryOf({ isRide: true }) === '交通-打车');
ok('train keeps its category', WCF.Extract.categoryOf({ isTrain: true, train: 'G101' }) === '交通-铁路');
ok('category label train', WCF.Extract.categoryLabel({ isTrain: true, train: 'G101' }) === '铁路电子客票/G101');
ok('category label fuel', WCF.Extract.categoryLabel({ category: '交通-加油' }) === '加油发票');
ok('flight category from text', WCF.Extract.parseText('电子发票 机票 航空运输 ¥100.00').category === '交通-飞机');
ok('flight label', WCF.Extract.categoryLabel({ category: '交通-飞机' }) === '航空运输发票');

// 扫描件/乱码文本层：金额取合计、松散日期、文件名兜底代码与号码
const scanText = '2022  02  21 587/0+--<02/2+4>4*2>21+--/7 7*1462*4/>24682485060-87/>6 ' +
  '913101146810184161 ¥185.84 ¥24.16 ¥210.00 91310000834486035U';
const scanRec = WCF.Extract.parseText(scanText);
ok('scan amount uses total', scanRec.amount === 210, '' + scanRec.amount);
ok('scan loose date', scanRec.date === '2022-02-21', scanRec.date);
const scanHint = WCF.Extract.applyFilenameHints(Object.assign({}, scanRec), '加油.031002100711_59931840.pdf');
ok('filename invoice number', scanHint.number === '59931840', scanHint.number);
ok('filename invoice code', scanHint.code === '031002100711', scanHint.code);
ok('filename category', scanHint.category === '交通-加油', scanHint.category);

// 标签集中、值集中的数电票版式：公司名顺序为购买方在前、销售方在后（旧实现反了）
const groupedText = '电子发票（普通发票） 发票号码： 开票日期： 销 售 方 信 息 ' +
  '统一社会信用代码/纳税人识别号： 名称： 购 买 方 信 息 统一社会信用代码/纳税人识别号： 名称： ' +
  '26317000004296501437 2026年11月27日畅博电子（上海）有限公司 913101156073629215 ' +
  '上海华程西南国际旅行社有限公司 91310105134638405A *生产生活服务*旅游服务 ¥1217.00';
const grouped = WCF.Extract.parseText(groupedText);
ok('grouped number', grouped.number === '26317000004296501437', grouped.number);
ok('grouped date', grouped.date === '2026-11-27', grouped.date);
ok('grouped seller', /上海华程西南国际旅行社/.test(grouped.seller || ''), grouped.seller);
ok('grouped buyer', /畅博电子/.test(grouped.buyer || ''), grouped.buyer);
ok('grouped amount', grouped.amount === 1217, '' + grouped.amount);
// 标签相邻 / 分块 / 内联标签：销方与购买方均不得颠倒或吞入对方/项目名
const didiGrouped = WCF.Extract.parseText('电子发票（普通发票） 旅客运输服务 销售方信息 购买方信息 名称： 上海行远信息技术有限公司 统一社会信用代码/纳税人识别号： 913101146810184161 名称： 北京滴滴出行科技有限公司 统一社会信用代码/纳税人识别号： 91110108MA01G0FB09 *交通运输服务*客运服务费 ¥20.70');
ok('didi grouped buyer', didiGrouped.buyer === '上海行远信息技术有限公司', didiGrouped.buyer);
ok('didi grouped seller', didiGrouped.seller === '北京滴滴出行科技有限公司', didiGrouped.seller);
const adjacentHeads = WCF.Extract.parseText('电子发票 购买方信息 销售方信息 名称： 上海行远信息技术有限公司 统一社会信用代码/纳税人识别号： 913101146810184161 名称： 北京滴滴出行科技有限公司 统一社会信用代码/纳税人识别号： 91110108MA01G0FB09 ¥20.70');
ok('adjacent headings buyer', adjacentHeads.buyer === '上海行远信息技术有限公司', adjacentHeads.buyer);
ok('adjacent headings seller', adjacentHeads.seller === '北京滴滴出行科技有限公司', adjacentHeads.seller);
const perRoleBlock = WCF.Extract.parseText('电子发票 购买方信息 名称： 上海行远信息技术有限公司 销售方信息 名称： 北京滴滴出行科技有限公司 价税合计 ¥20.70');
ok('per-role block buyer', perRoleBlock.buyer === '上海行远信息技术有限公司', perRoleBlock.buyer);
ok('per-role block seller', perRoleBlock.seller === '北京滴滴出行科技有限公司', perRoleBlock.seller);
const inlineSellerFirst = WCF.Extract.parseText('销售方名称：北京京东世纪贸易有限公司 购买方名称：中国移动通信集团 办公用品 ¥300.00');
ok('inline seller exact', inlineSellerFirst.seller === '北京京东世纪贸易有限公司', inlineSellerFirst.seller);
ok('inline buyer exact', inlineSellerFirst.buyer === '中国移动通信集团', inlineSellerFirst.buyer);
const flightHint = WCF.Extract.applyFilenameHints(Object.assign({}, grouped), '机票-电子普通发票.pdf');
ok('flight category from filename', flightHint.category === '交通-飞机', flightHint.category);

// 数电票常见特定业务分类（官方 19 类标签中的高频项）
ok('toll category', WCF.Extract.parseText('销售方名称：某某高速有限公司 通行费 ¥30.00').category === '交通-通行费');
ok('freight category', WCF.Extract.parseText('销售方名称：某某物流有限公司 货物运输服务 ¥300.00').category === '交通-货运');
ok('medical category', WCF.Extract.parseText('销售方名称：某某医院 门诊诊疗费 ¥100.00').category === '医疗');
ok('motor category', WCF.Extract.parseText('销售方名称：某某汽车销售有限公司 机动车 ¥100000.00').category === '车辆-机动车');
ok('used car category', WCF.Extract.parseText('销售方名称：某某二手车经销有限公司 二手车 ¥50000.00').category === '车辆-二手车');
ok('construction category', WCF.Extract.parseText('销售方名称：某某建筑有限公司 建筑服务 ¥1000.00').category === '建筑服务');
ok('property category', WCF.Extract.parseText('销售方名称：某某物业有限公司 不动产经营租赁 ¥2000.00').category === '不动产');
ok('agri category', WCF.Extract.parseText('销售方名称：某某农业合作社 自产农产品 ¥500.00').category === '农产品');

// ---------- 双分类：项目名称优先 / 报税 + 报销双口径 ----------
function tagged(taxShort, item, seller, amount) {
  return '电子发票（普通发票） 销售方名称：' + seller + ' *' + taxShort + '*' + item + ' 价税合计 ¥' + amount + '.00';
}
const dineSeller = '北京某某餐饮管理有限公司';
const deptSeller = '北京某某百货有限公司';
const hotelSeller = '北京某某酒店有限公司';
const drinkFromDiner = WCF.Extract.parseText(tagged('酒', '五粮液白酒', dineSeller, 680));
ok('diner selling liquor => 酒水饮料', drinkFromDiner.category === '酒水饮料',
  drinkFromDiner.category + ' item=' + drinkFromDiner.item);
ok('diner selling liquor => tax 货物', /^货物-/.test(drinkFromDiner.taxCategory), drinkFromDiner.taxCategory);
ok('seller does not swallow item', drinkFromDiner.seller === dineSeller, drinkFromDiner.seller);
const officeFromDept = WCF.Extract.parseText(tagged('办公用品', '打印纸', deptSeller, 300));
ok('dept store selling office => 办公/采购', officeFromDept.category === '办公/采购', officeFromDept.category);
ok('dept store selling office => tax 货物', /^货物-/.test(officeFromDept.taxCategory), officeFromDept.taxCategory);
const drinkFromDept = WCF.Extract.parseText(tagged('饮料', '果汁', deptSeller, 520));
ok('dept store selling drinks => 酒水饮料', drinkFromDept.category === '酒水饮料', drinkFromDept.category);
const diningFromHotel = WCF.Extract.parseText(tagged('生产生活服务', '餐饮费', hotelSeller, 260));
ok('hotel selling dining => 餐饮费', diningFromHotel.category === '餐饮费', diningFromHotel.category);
ok('hotel dining => tax 生产生活服务/餐饮住宿', diningFromHotel.taxCategory === '销售服务-生产生活服务-餐饮住宿服务', diningFromHotel.taxCategory);
const lodgingFromHotel = WCF.Extract.parseText(tagged('生产生活服务', '住宿费', hotelSeller, 400));
ok('hotel selling lodging => 住宿费', lodgingFromHotel.category === '住宿费', lodgingFromHotel.category);
const parsedItem = WCF.Extract.parseItem('*生产生活服务*餐饮费 *生产生活服务*住宿费');
ok('parseItem keeps multiple names', /餐饮费/.test(parsedItem.item) && /住宿费/.test(parsedItem.item), parsedItem.item);
ok('reimburse categories 34', Object.keys(WCF.Extract.REIMBURSE_CATEGORIES).length === 34,
  String(Object.keys(WCF.Extract.REIMBURSE_CATEGORIES).length));
ok('tax categories 6 majors', Object.keys(WCF.Extract.TAX_CATEGORIES).length === 6,
  String(Object.keys(WCF.Extract.TAX_CATEGORIES).length));

// 航空运输电子客票行程单专属字段
const flightRec = WCF.Extract.parseText('电子发票（航空运输电子客票行程单） 旅客 张三 航班 9C8929 ' +
  '行程 上海虹桥-北京大兴 票价 ¥1000.00 燃油附加费 ¥60.00 民航发展基金 ¥50.00 ' +
  '增值税税额 ¥60.00 价税合计 ¥1170.00');
ok('flight detected', flightRec.isFlight === true);
ok('flight passenger', flightRec.passenger === '张三', flightRec.passenger);
ok('flight number', flightRec.flight === '9C8929', flightRec.flight);
ok('flight route', /上海虹桥-北京大兴/.test(flightRec.route || ''), flightRec.route);
ok('flight fuel fee', flightRec.fuelFee === 60, '' + flightRec.fuelFee);
ok('flight civil fund', flightRec.civilFund === 50, '' + flightRec.civilFund);
ok('flight tax', flightRec.tax === 60, '' + flightRec.tax);
ok('flight amount total', flightRec.amount === 1170, '' + flightRec.amount);

// 数电票 XML：命名空间前缀 + 中文标签 + 航空专属字段
const xmlSample = '<Invoice xmlns:d="urn:test">' +
  '<d:发票号码>26317000004296501437</d:发票号码>' +
  '<开票日期>2026-11-27</开票日期>' +
  '<销售方名称>上海华程西南国际旅行社有限公司</销售方名称>' +
  '<购买方名称>畅博电子（上海）有限公司</购买方名称>' +
  '<价税合计>¥1217.00</价税合计>' +
  '<税额>¥68.89</税额>' +
  '<航班号>9C8929</航班号>' +
  '<航空运输电子客票行程单/>' +
  '</Invoice>';
const xr = WCF.Formats.xmlToRecord(xmlSample);
ok('xml namespaced number', xr.number === '26317000004296501437', xr.number);
ok('xml seller', /上海华程西南国际旅行社/.test(xr.seller || ''), xr.seller);
ok('xml buyer', /畅博电子/.test(xr.buyer || ''), xr.buyer);
ok('xml amount', xr.amount === 1217, '' + xr.amount);
ok('xml tax', xr.tax === 68.89, '' + xr.tax);
ok('xml flight number', xr.flight === '9C8929', xr.flight);
ok('xml category flight', xr.category === '交通-飞机', xr.category);
const xrTax = WCF.Formats.xmlToRecord(xmlSample + '<项目名称>*生产生活服务*餐饮费</项目名称><税收分类编码>30704</税收分类编码>');
ok('xml item extracted', xrTax.item === '餐饮费', xrTax.item);
ok('xml tax code extracted', xrTax.taxCode === '30704', xrTax.taxCode);
ok('xml tax category from item', xrTax.taxCategory === '销售服务-生产生活服务-餐饮住宿服务', xrTax.taxCategory);
// 票种（专票/普票）：PDF 文本、XML 与文件名兜底
const invTypeSpecial = WCF.Extract.parseText('电子发票（增值税专用发票） 发票号码 12345678 价税合计 ¥100.00 项目名称 *生产生活服务*技术服务费');
ok('invoice type special pdf', invTypeSpecial.invoiceType === '增值税专用发票', invTypeSpecial.invoiceType);
const invTypeGeneral = WCF.Extract.parseText('电子发票（普通发票） 发票号码 12345678 价税合计 ¥100.00');
ok('invoice type general pdf', invTypeGeneral.invoiceType === '增值税普通发票', invTypeGeneral.invoiceType);
const invTypeOldGeneral = WCF.Extract.parseText('增值税电子普通发票 发票号码 12345678 价税合计 ¥100.00');
ok('invoice type old general pdf', invTypeOldGeneral.invoiceType === '增值税普通发票', invTypeOldGeneral.invoiceType);
const invTypeTrain = WCF.Extract.parseText('电子发票（铁路电子客票） 发票号码 12345678 价税合计 ¥100.00 车次 G101');
ok('invoice type train', invTypeTrain.invoiceType === '铁路电子客票', invTypeTrain.invoiceType);
const invTypeSpaced = WCF.Extract.parseText('电 子 发 票 （ 增 值 税 专 用 发 票 ） 发 票 号 码 12345678 价 税 合 计 ¥100.00');
ok('invoice type spaced cjk', invTypeSpaced.invoiceType === '增值税专用发票', invTypeSpaced.invoiceType);
const invTypeRemark = WCF.Extract.parseText('电子发票（普通发票） 发票号码 12345678 价税合计 ¥100.00 备注 对应增值税专用发票入账');
ok('invoice type prefers earliest title', invTypeRemark.invoiceType === '增值税普通发票', invTypeRemark.invoiceType);
const invTypeHint = WCF.Extract.applyFilenameHints({}, '某公司_专票_2026.pdf');
ok('invoice type filename hint special', invTypeHint.invoiceType === '增值税专用发票', invTypeHint.invoiceType);
const xrSpecial = WCF.Formats.xmlToRecord('<Invoice><发票类型>增值税专用发票</发票类型><发票号码>12345678</发票号码><价税合计>100.00</价税合计></Invoice>');
ok('invoice type xml special', xrSpecial.invoiceType === '增值税专用发票', xrSpecial.invoiceType);
const xrGeneral = WCF.Formats.xmlToRecord('<Invoice><发票类型>普通发票</发票类型><发票号码>12345678</发票号码><价税合计>100.00</价税合计></Invoice>');
ok('invoice type xml general', xrGeneral.invoiceType === '增值税普通发票', xrGeneral.invoiceType);
const xrShort = WCF.Formats.xmlToRecord('<Invoice><票种>专票</票种><发票号码>12345678</发票号码><价税合计>100.00</价税合计></Invoice>');
ok('invoice type xml short special', xrShort.invoiceType === '增值税专用发票', xrShort.invoiceType);
const xrShortG = WCF.Formats.xmlToRecord('<Invoice><票种>普票</票种><发票号码>12345678</发票号码><价税合计>100.00</价税合计></Invoice>');
ok('invoice type xml short general', xrShortG.invoiceType === '增值税普通发票', xrShortG.invoiceType);
ok('invoice type xml flight sample', xr.invoiceType === '航空运输电子客票行程单', xr.invoiceType);
ok('invoice type label fallback', WCF.Extract.invoiceTypeLabel({}) === '未识别');

// ---------- 发票特征评估（提示不阻断） ----------
function assessText(text, name) {
  return WCF.Extract.assess(WCF.Extract.parseText(text), text, name);
}
const invText = '增值税电子普通发票 价税合计 ¥1,234.56 发票号码 12345678 开票日期 2026-01-15 销售方名称：某某科技';
const invAssess = assessText(invText, 'a.pdf');
ok('assess real invoice', invAssess.status === 'invoice' && invAssess.isInvoice === true, JSON.stringify(invAssess));
const trainAssess = assessText('铁路电子客票 乘车人 张三 车次 G101 行程 北京南-上海虹桥 票价 ¥553.00', 'train.pdf');
ok('assess train ticket', trainAssess.status === 'invoice', JSON.stringify(trainAssess));
const rideAssess = assessText('电子发票（普通发票） 旅客运输服务 开票日期: 2026年12月15日 名称： 北京滴滴出行科技有限公司 价税合计 （ 小 写 ） 20.70', 'didi.pdf');
ok('assess ride invoice', rideAssess.status === 'invoice', JSON.stringify(rideAssess));
const minutes = '会议纪要：讨论下一季度计划，参会人员张三、李四，预算 ¥1000.00，日期 2026-12-21';
const minutesAssess = assessText(minutes, 'minutes.pdf');
ok('assess non-invoice minutes as suspect', minutesAssess.status === 'suspect' && minutesAssess.isInvoice === false, JSON.stringify(minutesAssess));
const idCard = '居民身份证 张三 1990年1月1日 住址 北京市朝阳区建国路88号 公民身份号码 110101199001011234';
ok('assess non-invoice ID card as suspect', assessText(idCard, 'id.png').status === 'suspect');
ok('assess empty text unknown', assessText('', 'photo.png').status === 'unknown');
const garbled = '2022  02  21 587/0+--<02/2+4>4*2>21+--/7 7*1462*4/>24682485060-87/>6 913101146810184161 ¥185.84 ¥24.16 ¥210.00 91310000834486035U';
const garbledRec = WCF.Extract.applyFilenameHints(WCF.Extract.parseText(garbled), '加油.031002100711_59931840.pdf');
const garbledAssess = WCF.Extract.assess(garbledRec, garbled, '加油.031002100711_59931840.pdf');
ok('assess garbled scan not falsely suspect', garbledAssess.status !== 'suspect', JSON.stringify(garbledAssess));
ok('assess filename-only hint not falsely invoice', assessText(minutes, '发票-会议纪要.pdf').status === 'unknown');
/* OCR 图片/扫描件：只识别出信用代码/日期等泛化信息、没有发票标题/号码/金额 → 疑似非发票 */
const ocrLicenseText = '营业执照 统一社会信用代码 913101146810184161 名称 某某科技有限公司 类型 有限责任公司 成立日期 2020年5月1日';
const ocrLicenseRec = WCF.Extract.parseText(ocrLicenseText);
ocrLicenseRec.source = 'ocr';
const ocrLicenseAssess = WCF.Extract.assess(ocrLicenseRec, ocrLicenseText, '证件A4_1 (15).png');
ok('assess OCR business license as suspect', ocrLicenseAssess.status === 'suspect' && ocrLicenseAssess.isInvoice === false, JSON.stringify(ocrLicenseAssess));
const ocrMenuText = '发票管理 打印助手 菜单 文件 编辑 视图 帮助';
const ocrMenuRec = WCF.Extract.parseText(ocrMenuText);
ocrMenuRec.source = 'ocr';
ok('assess OCR title-only screenshot as suspect', WCF.Extract.assess(ocrMenuRec, ocrMenuText, 'menu_e.png').status === 'suspect');
const ocrTinyText = 'hi';
const ocrTinyRec = WCF.Extract.parseText(ocrTinyText);
ocrTinyRec.source = 'ocr';
ok('assess OCR tiny/empty text as suspect', WCF.Extract.assess(ocrTinyRec, ocrTinyText, 'menu_c.png').status === 'suspect');
const ocrInvoiceText = '电子发票（普通发票） 发票号码 12345678 价税合计 ¥20.70 开票日期 2026年12月15日';
const ocrInvoiceRec = WCF.Extract.parseText(ocrInvoiceText);
ocrInvoiceRec.source = 'ocr';
ok('assess OCR invoice still invoice', WCF.Extract.assess(ocrInvoiceRec, ocrInvoiceText, 'scan.pdf').status === 'invoice');
const ocrWeakNameText = '统一社会信用代码 913101146810184161 名称 某某科技有限公司';
const ocrWeakNameRec = WCF.Extract.parseText(ocrWeakNameText);
ocrWeakNameRec.source = 'ocr';
ok('assess OCR weak filename stays unknown', WCF.Extract.assess(ocrWeakNameRec, ocrWeakNameText, '发票扫描件.png').status === 'unknown');
const xmlRec = WCF.Formats.xmlToRecord(xmlSample);
xmlRec.source = 'xml';
ok('assess structured XML invoice', WCF.Extract.assess(xmlRec, xmlSample, 'a.xml').status === 'invoice');

// ---------- Dedup ----------
const recs = [{ number: 'A1', amount: 10 }, { number: 'A2', amount: 20 }, { number: 'A1', amount: 10 }];
const fl = WCF.Dedup.markDuplicates(recs);
ok('dedup first normal', fl[0].duplicate === false);
ok('dedup third dup', fl[2].duplicate === true && fl[2].firstIndex === 0, JSON.stringify(fl[2]));
ok('fingerprint stable', WCF.Dedup.fingerprint({ number: 'A1', amount: 10 }) === 'A1|10.00');

// ---------- 已合并指纹（Pro / Ultra）：localStorage 只存不可逆哈希，不含明文票号/金额 ----------
const memStorage = {};
sandbox.localStorage = {
  getItem: function (k) { return Object.prototype.hasOwnProperty.call(memStorage, k) ? memStorage[k] : null; },
  setItem: function (k, v) { memStorage[k] = String(v); },
  removeItem: function (k) { delete memStorage[k]; }
};
ok('merged log key not invoice content namespace', WCF.MergedLog.key === 'wcf.merged.v1' && WCF.MergedLog.key.indexOf('wcf.invoice') !== 0);
const mergedRec = { number: '26317000004296501437', amount: 88.5 };
ok('merged add batch', WCF.MergedLog.add([{ record: mergedRec, name: 'a.pdf', size: 100 }]) === true);
ok('merged count 1', WCF.MergedLog.count() === 1, String(WCF.MergedLog.count()));
ok('merged has same record', WCF.MergedLog.has(mergedRec, 'renamed.pdf', 999) === true);
ok('merged not has other record', WCF.MergedLog.has({ number: '26317000004296501438', amount: 88.5 }, 'b.pdf', 100) === false);
const storedMerged = memStorage[WCF.MergedLog.key] || '';
ok('merged stores hash only', storedMerged.length > 0 && storedMerged.indexOf('26317000004296501437') < 0
  && storedMerged.indexOf('88.5') < 0 && /"f:[0-9a-f]{16}"/.test(storedMerged), storedMerged);
ok('merged dedup repeated add no growth', WCF.MergedLog.add([{ record: mergedRec, name: 'a.pdf', size: 100 }]) === true && WCF.MergedLog.count() === 1);
ok('merged image fallback by file signature',
  WCF.MergedLog.add([{ record: { imageOnly: true }, name: 'photo.png', size: 2048 }]) === true
  && WCF.MergedLog.has({ imageOnly: true }, 'photo.png', 2048) === true
  && WCF.MergedLog.has({ imageOnly: true }, 'other.png', 2048) === false);
WCF.MergedLog.clear();
ok('merged clear empties store', WCF.MergedLog.count() === 0 && WCF.MergedLog.has(mergedRec, 'a.pdf', 100) === false && memStorage[WCF.MergedLog.key] == null);

// ---------- Sort / Rename ----------
const s = WCF.SortRename.sort([{ date: '2026-03-01' }, { date: '2026-01-01' }], 'date');
ok('sort by date', s[0].date === '2026-01-01');
ok('rename pattern', WCF.SortRename.rename({ date: '2026-01-01', number: '123', amount: 5 }, '{date}_{number}') === '2026-01-01_123');
ok('rename clean illegal', WCF.SortRename.rename({ name: 'a/b:c' }, '{name}') === 'a_b_c');

// ---------- Excel ----------
const x = WCF.Excel.buildWorkbook([{ date: '2026-01-01', number: 'N1', amount: 10 }], [{ duplicate: false, firstIndex: -1 }]);
ok('excel 4 sheets', (x.match(/<Worksheet /g) || []).length === 4, '' + (x.match(/<Worksheet /g) || []).length);
ok('excel sheet names', /明细台账/.test(x) && /报销分类汇总/.test(x) && /报税分类汇总/.test(x) && /查重核查表/.test(x));
ok('excel dual columns', /项目名称/.test(x) && /税收分类（报税口径）/.test(x) && /报销类别/.test(x));
const xRole = WCF.Excel.buildWorkbook([{ date: '2026-01-01', number: 'N1', seller: '销方甲公司', buyer: '购方乙公司', amount: 10, invoiceType: '增值税专用发票' }], []);
ok('excel detail seller & buyer headers', /<Data ss:Type="String">销方<\/Data><\/Cell><Cell><Data ss:Type="String">购买方<\/Data><\/Cell><Cell><Data ss:Type="String">发票类型<\/Data><\/Cell><Cell><Data ss:Type="String">金额<\/Data>/.test(xRole));
ok('excel detail seller & buyer values', /销方甲公司/.test(xRole) && /购方乙公司/.test(xRole));
ok('excel invoice type column special', /购买方<\/Data><\/Cell><Cell><Data ss:Type="String">发票类型<\/Data><\/Cell><Cell><Data ss:Type="String">金额<\/Data>/.test(xRole)
  && /购方乙公司<\/Data><\/Cell><Cell><Data ss:Type="String">增值税专用发票<\/Data>/.test(xRole));
const xGeneralRow = WCF.Excel.buildWorkbook([{ buyer: '购方乙公司', amount: 10, invoiceType: '增值税普通发票' }], []);
ok('excel invoice type column general', /购方乙公司<\/Data><\/Cell><Cell><Data ss:Type="String">增值税普通发票<\/Data>/.test(xGeneralRow));
ok('excel amount numeric after invoice type', /销方甲公司<\/Data><\/Cell><Cell><Data ss:Type="String">购方乙公司<\/Data><\/Cell><Cell><Data ss:Type="String">增值税专用发票<\/Data><\/Cell><Cell><Data ss:Type="Number">10<\/Data>/.test(xRole));
ok('excel escape &', /&amp;/.test(WCF.Excel.buildWorkbook([{ seller: 'A&B' }], [])));
const xc = WCF.Excel.buildWorkbook([{ amount: 10, isRide: true }, { amount: 20, isTrain: true }, { amount: 30 }], []);
ok('excel ride category 交通-打车', /交通-打车/.test(xc), '');
ok('excel train category 交通-铁路', /交通-铁路/.test(xc), '');
ok('excel other category 其他', /其他/.test(xc), '');
ok('excel ride type 打车发票', /打车发票/.test(xc), '');
const xcat = WCF.Excel.buildWorkbook([
  { category: '交通-加油', amount: 10 },
  { category: '通讯费', amount: 20 },
  { category: '办公/采购', amount: 30 }
], []);
ok('excel fuel category', /交通-加油/.test(xcat));
ok('excel telecom category', /通讯费/.test(xcat));
ok('excel shopping category', /办公\/采购/.test(xcat));
ok('excel fuel type', /加油发票/.test(xcat));

// ---------- CSV ----------
const c = WCF.CSV.build([{ date: '2026-01-01', number: 'N1', amount: 10 }]);
ok('csv header', /发票号码/.test(c));
ok('csv dual taxonomy columns', /项目名称/.test(c) && /税收分类/.test(c) && /报销类别/.test(c));
const cBoth = WCF.CSV.build([{ seller: '销方甲公司', buyer: '购方乙公司', amount: 10 }]);
const cBothLines = cBoth.split('\n');
const cBothHead = cBothLines[0].split(','), cBothRow = cBothLines[1].split(',');
ok('csv seller & buyer headers', cBothHead.indexOf('销方') >= 0 && cBothHead.indexOf('购买方') >= 0 && cBothHead.indexOf('发票类型') >= 0, cBothLines[0]);
ok('csv row outputs seller & buyer', cBothRow[cBothHead.indexOf('销方')] === '销方甲公司' &&
  cBothRow[cBothHead.indexOf('购买方')] === '购方乙公司', cBothLines[1]);
ok('csv invoice type fallback unknown', cBothRow[cBothHead.indexOf('发票类型')] === '未识别', cBothLines[1]);
const cType = WCF.CSV.build([
  { number: 'N1', amount: 10, invoiceType: '增值税专用发票' },
  { number: 'N2', amount: 20, invoiceType: '增值税普通发票' }
]);
const cTypeLines = cType.split('\n'), cTypeHead = cTypeLines[0].split(',');
ok('csv invoice type column special', cTypeLines[1].split(',')[cTypeHead.indexOf('发票类型')] === '增值税专用发票', cTypeLines[1]);
ok('csv invoice type column general', cTypeLines[2].split(',')[cTypeHead.indexOf('发票类型')] === '增值税普通发票', cTypeLines[2]);
ok('csv BOM', c.charCodeAt(0) === 0xFEFF);
const cr = WCF.CSV.build([{ amount: 1, isRide: true }, { amount: 2, isTrain: true }, { amount: 3 }]);
ok('csv ride category', /打车发票/.test(cr), '');
ok('csv train category', /铁路电子客票/.test(cr), '');
const ccat = WCF.CSV.build([
  { category: '交通-加油', amount: 1 },
  { category: '通讯费', amount: 2 },
  { category: '办公/采购', amount: 3 }
]);
ok('csv fuel category', /加油发票/.test(ccat));
ok('csv telecom category', /通讯费发票/.test(ccat));
ok('csv shopping category', /办公采购发票/.test(ccat));
const cDupRecs = [{ number: 'N1', amount: 10 }, { number: 'N1', amount: 10 }, { number: 'N2', amount: 20 }];
const cDup = WCF.CSV.build(cDupRecs, WCF.Dedup.markDuplicates(cDupRecs));
const cDupLines = cDup.split('\n'), cDupHead = cDupLines[0].split(',');
ok('csv duplicate check column header', cDupHead.indexOf('查重') >= 0, cDupLines[0]);
ok('csv duplicate rows flagged like excel', cDupLines[1].split(',')[cDupHead.indexOf('查重')] === '正常'
  && cDupLines[2].split(',')[cDupHead.indexOf('查重')] === '重复'
  && cDupLines[3].split(',')[cDupHead.indexOf('查重')] === '正常', cDupLines.slice(1).join(' | '));
ok('csv duplicate column falls back normal without flags', WCF.CSV.build([{ amount: 1 }]).split('\n')[1].split(',')[14] === '正常');
ok('dedup module has no merged log', WCF.Dedup && WCF.Dedup.fingerprint && !WCF.Dedup.add && !WCF.Dedup.has);

// ---------- Importer 版本限制（单文件按档 1/3/5/10MB / 单批份数按档注入） ----------
WCF.LIMITS = { maxFileBytes: 1 * 1024 * 1024, maxFileMB: 1, maxFiles: 20 };
ok('importer lite 1MB ok', WCF.Importer.validate({ name: 'a.pdf', size: 1 * 1024 * 1024 }) === null);
ok('importer lite 1MB+1 rejected', /1MB/.test(WCF.Importer.validate({ name: 'a.pdf', size: 1 * 1024 * 1024 + 1 }) || ''));
WCF.LIMITS = { maxFileBytes: 5 * 1024 * 1024, maxFileMB: 5, maxFiles: 300 };
ok('importer pro 5MB ok', WCF.Importer.validate({ name: 'a.pdf', size: 5 * 1024 * 1024 }) === null);
ok('importer pro 5MB+1 rejected', /5MB/.test(WCF.Importer.validate({ name: 'a.pdf', size: 5 * 1024 * 1024 + 1 }) || ''));
ok('importer bad ext', /不支持的格式/.test(WCF.Importer.validate({ name: 'a.exe', size: 10 }) || ''));
/* 单批上限截断：假 DOM 走 attach 完整链路（已有 1 份，上限 2 → 再导 4 份只收 1） */
WCF.LIMITS = { maxFileBytes: 2 * 1024 * 1024, maxFileMB: 2, maxFiles: 2 };
const handlers = {};
const fakeEl = { addEventListener: function (t, fn) { handlers[t] = fn; } };
let acceptedBatch = null, errList = [];
WCF.Importer.attach({
  dropzone: fakeEl, input: fakeEl, folderInput: null,
  onFiles: function (arr) { acceptedBatch = arr; },
  onError: function (m) { errList.push(m); },
  getCount: function () { return 1; }
});
handlers['change'].call({ files: [{ name: 'a.pdf', size: 10 }, { name: 'b.pdf', size: 10 }, { name: 'c.pdf', size: 10 }, { name: 'd.pdf', size: 10 }] });
ok('importer batch trimmed to cap', !!acceptedBatch && acceptedBatch.length === 1, acceptedBatch ? String(acceptedBatch.length) : 'null');
ok('importer batch message', /单批 2 个上限/.test(errList.join('\n')), errList.join('|'));

// ---------- 文件夹导入：先按后缀白名单过滤，再进入内容识别 ----------
const savedAccept = WCF.ACCEPT;
const folderH = {}, inputH = {};
const fakeFolderEl = { addEventListener: function (t, fn) { folderH[t] = fn; } };
const fakeInputEl = { addEventListener: function (t, fn) { inputH[t] = fn; } };
let folderBatch = null, folderErrs = [];
WCF.LIMITS = { maxFileBytes: 1024 * 1024, maxFileMB: 1, maxFiles: 50 };
WCF.ACCEPT = ['pdf']; // Lite：仅 PDF
WCF.Importer.attach({
  input: fakeInputEl, folderInput: fakeFolderEl,
  onFiles: function (a) { folderBatch = a; },
  onError: function (m) { folderErrs.push(m); },
  getCount: function () { return 0; }
});
folderH['change'].call({ files: [
  { name: 'a.pdf', size: 10 }, { name: 'B.PDF', size: 10 },
  { name: 'photo.png', size: 10 }, { name: 'doc.docx', size: 10 },
  { name: 'notes.txt', size: 10 }, { name: 'book.xlsx', size: 10 }
]});
ok('folder lite only allowed ext accepted',
  !!folderBatch && folderBatch.map(function (f) { return f.name; }).join(',') === 'a.pdf,B.PDF',
  folderBatch ? folderBatch.map(function (f) { return f.name; }).join(',') : 'null');
ok('folder unsupported ext summarized once',
  folderErrs.length === 1 && /已按后缀过滤 4 个不支持的文件/.test(folderErrs[0])
  && /\.png×1/.test(folderErrs[0]) && /\.docx×1/.test(folderErrs[0])
  && /\.txt×1/.test(folderErrs[0]) && /\.xlsx×1/.test(folderErrs[0]),
  folderErrs.join('|'));
// Standard：图片后缀通过（无 OCR 仅保留不判）；HEIC/文档在文件夹入口即被过滤
folderBatch = null; folderErrs = [];
WCF.ACCEPT = ['pdf', 'ofd', 'xml', 'jpg', 'jpeg', 'png', 'webp'];
folderH['change'].call({ files: [
  { name: 'p.jpg', size: 10 }, { name: 'q.webp', size: 10 },
  { name: 'r.heic', size: 10 }, { name: 's.doc', size: 10 }
]});
ok('folder standard keeps images filters heic',
  !!folderBatch && folderBatch.map(function (f) { return f.name; }).join(',') === 'p.jpg,q.webp',
  folderBatch ? folderBatch.map(function (f) { return f.name; }).join(',') : 'null');
ok('folder standard summary lists filtered ext',
  folderErrs.length === 1 && /已按后缀过滤 2 个不支持的文件/.test(folderErrs[0])
  && /\.heic×1/.test(folderErrs[0]) && /\.doc×1/.test(folderErrs[0]),
  folderErrs.join('|'));
// 单文件选择入口：不支持后缀仍逐项明确提示
folderBatch = null; folderErrs = [];
WCF.ACCEPT = ['pdf'];
inputH['change'].call({ files: [{ name: 'note.txt', size: 10 }] });
ok('single unsupported ext keeps explicit error',
  folderErrs.length === 1 && /note\.txt：不支持的格式：\.txt/.test(folderErrs[0]),
  folderErrs.join('|'));
WCF.ACCEPT = savedAccept;

// ---------- Ultra：OFD 字段识别与本地 OCR 资源包 ----------
function makeStoredZip(entries) {
  const chunks = [];
  for (const [name, content] of entries) {
    const nb = Buffer.from(name, 'utf8');
    const db = Buffer.from(content, 'utf8');
    const h = Buffer.alloc(30);
    h.writeUInt32LE(0x04034b50, 0);
    h.writeUInt16LE(20, 4);
    h.writeUInt32LE(db.length, 18);
    h.writeUInt32LE(db.length, 22);
    h.writeUInt16LE(nb.length, 26);
    chunks.push(h, nb, db);
  }
  return new Uint8Array(Buffer.concat(chunks));
}

function makePack(entries, version = 1) {
  const parts = [Buffer.from('WCFO')];
  const hd = Buffer.alloc(8);
  hd.writeUInt32LE(version, 0);
  hd.writeUInt32LE(entries.length, 4);
  parts.push(hd);
  for (const [name, content, flag] of entries) {
    const nb = Buffer.from(name, 'utf8');
    const db = Buffer.isBuffer(content) ? content : Buffer.from(String(content), 'utf8');
    const nl = Buffer.alloc(2); nl.writeUInt16LE(nb.length, 0);
    const dl = Buffer.alloc(4); dl.writeUInt32LE(db.length, 0);
    parts.push(nl, nb);
    if (version >= 2) parts.push(Buffer.from([flag || 0]));
    parts.push(dl, db);
  }
  return new Uint8Array(Buffer.concat(parts));
}

(async function () {
  const zip = makeStoredZip([
    ['OFD.xml', '<ofd:OFD/>'],
    ['Doc_0/Pages/Page_0/Content.xml', '<ofd:Page><ofd:TextCode>电子发票（普通发票）</ofd:TextCode><ofd:TextCode>价税合计 ¥123.45</ofd:TextCode></ofd:Page>']
  ]);
  const info = await WCF.OFD.inspect(zip, 'sample.ofd');
  ok('ofd textcode extracted', /价税合计/.test(info.text) && /123\.45/.test(info.text), info.text);
  const ofdRec = WCF.Extract.parseText(info.text);
  ok('ofd record amount', ofdRec.amount === 123.45, '' + ofdRec.amount);

  const pack = makePack([
    ['worker.min.js', 'worker'],
    ['tesseract-core-simd-lstm.wasm.js', 'simd'],
    ['tesseract-core-lstm.wasm.js', 'core'],
    ['chi_sim.traineddata.gz', 'chi'],
    ['eng.traineddata.gz', 'eng']
  ]);
  const loaded = await WCF.OCR.loadPack(pack.buffer);
  ok('ocr pack version', loaded.version === '1', loaded.version);
  ok('ocr pack ready', WCF.OCR.isReady() === true);
  await WCF.OCR.recognizeImageBytes(new Uint8Array([1]), 'image/png');
  ok('ocr worker embeds core', ocrCalls.length === 1 && /^blob:/.test(ocrCalls[0].opts.workerPath) && !ocrCalls[0].opts.corePath, ocrCalls[0] && JSON.stringify(ocrCalls[0].opts));
  ok('ocr worker no cache', !!ocrCalls[0] && ocrCalls[0].opts.cacheMethod === 'none');
  let badRejected = false;
  try { await WCF.OCR.loadPack(new Uint8Array([1, 2, 3, 4]).buffer); }
  catch (e) { badRejected = true; }
  ok('ocr bad pack rejected', badRejected);

  // v2 资源包：JS 条目 gzip，pdf.js 按需注入；扫描 PDF OCR 走 getDocument().promise
  const gz = (s) => zlib.gzipSync(Buffer.from(s, 'utf8'));
  const v2pack = makePack([
    ['worker.min.js', gz('worker'), 1],
    ['tesseract-core-simd-lstm.wasm.js', gz('simd'), 1],
    ['tesseract-core-lstm.wasm.js', gz('core'), 1],
    ['chi_sim.traineddata.gz', Buffer.from('chi'), 0],
    ['eng.traineddata.gz', Buffer.from('eng'), 0],
    ['pdf.min.js', gz('// pdfjs'), 1],
    ['pdf.worker.min.js', gz('// pdf.worker'), 1]
  ], 2);
  const loadedV2 = await WCF.OCR.loadPack(v2pack.buffer);
  ok('ocr pack v2 version', loadedV2.version === '2', loadedV2.version);
  ok('ocr pack v2 ready', WCF.OCR.isReady() === true);
  const pdfBytes = new Uint8Array([9, 9, 9]);
  const pdfText = await WCF.OCR.recognizePdf(pdfBytes, 2);
  ok('pdf OCR uses loading task promise', pdfText === 'OCR TEST', pdfText);
  ok('pdf OCR copies input bytes', pdfCalls.length === 1 && pdfCalls[0].data !== pdfBytes,
    pdfCalls.length + ':' + (pdfCalls[0] && pdfCalls[0].data === pdfBytes));
  ok('ocr worker uses decompressed core', /^blob:/.test(ocrCalls[0].opts.workerPath));

  // 审查回归：行业大类词不得误判为打车；航空票不被 isRide 阻断；异常边距不产生 NaN 坐标
  const bus = WCF.Extract.parseText('电子发票（普通发票） *交通运输服务*公交客运服务费 ¥10.00');
  ok('bus not misclassified as ride', bus.category === '交通-公交客运' && bus.isRide === false, bus.category);
  const freight = WCF.Extract.parseText('电子发票 *交通运输服务*货物运输服务 ¥300.00');
  ok('freight not misclassified as ride', freight.category === '交通-货运' && freight.isRide === false, freight.category);
  const flight2 = WCF.Extract.parseText('航空运输电子客票行程单 民航 航班 CA1234 票价 ¥500.00');
  ok('flight not blocked by transport category', flight2.isFlight === true && flight2.category === '交通-飞机', flight2.category);
  const xmlRide = WCF.Formats.xmlToRecord('<r><项目名称>*交通运输服务*公交客运</项目名称><价税合计>10.00</价税合计></r>');
  ok('xml bus not ride', xmlRide.isRide === false && xmlRide.category === '交通-公交客运', String(xmlRide.category));
  const degenerate = WCF.Layout.compute({ pageCount: 2, rows: 2, cols: 2, marginMm: 500, gapMm: 100 });
  ok('layout clamps negative cell', degenerate.cellW > 0 && degenerate.cellH > 0 && isFinite(degenerate.cells[0].y), JSON.stringify(degenerate.cells[0]));

  console.log(out.join('\n'));
  console.log(`\nTOTAL pass=${pass} fail=${fail}`);
  process.exit(fail ? 1 : 0);
})();
