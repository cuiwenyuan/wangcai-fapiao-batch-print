/* 生成 E2E 测试用 PDF 样本（数电发票样式，含文本层）
 * 在 vm context 内执行 pdf-lib，避免跨 realm 数组类型问题。 */
const fs = require('fs');
const vm = require('vm');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');

const s = { console, Uint8Array, ArrayBuffer, TextDecoder, TextEncoder, Date, Math, JSON, Promise,
  parseFloat, parseInt, isNaN, setTimeout, clearTimeout };
s.window = s; s.globalThis = s;
s.__write = (name, bytes) => {
  const dir = path.join(ROOT, 'test/fixtures');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, name), Buffer.from(bytes));
};
s.__done = () => console.log('fixtures generated');
vm.createContext(s);
vm.runInContext(fs.readFileSync(path.join(ROOT, '.build/vendor/pdf-lib.min.js'), 'utf8'), s);

const driver = `
(async () => {
  const PL = PDFLib;
  async function invoice(no, amount) {
    const d = await PL.PDFDocument.create();
    const page = d.addPage([420, 297]);
    const f = await d.embedFont(PL.StandardFonts.Helvetica);
    page.drawText('DIGITAL INVOICE / SHU DIAN FA PIAO', { x: 20, y: 260, size: 12, font: f });
    page.drawText('Invoice No: ' + no, { x: 20, y: 230, size: 11, font: f });
    page.drawText('Date: 2026-01-15', { x: 20, y: 210, size: 11, font: f });
    page.drawText('Seller: TEST TECH CO LTD', { x: 20, y: 190, size: 11, font: f });
    page.drawText('Amount: ' + amount.toFixed(2), { x: 20, y: 170, size: 16, font: f });
    page.drawText('Total: ' + amount.toFixed(2), { x: 20, y: 145, size: 12, font: f });
    return await d.save();
  }
  for (let i = 1; i <= 4; i++) {
    __write('invoice-' + i + '.pdf', await invoice('1234567' + i, 100*i + 23.45));
  }
  __done();
})();
`;
vm.runInContext(driver, s);
setTimeout(() => {
  const dir = path.join(ROOT, 'test/fixtures');
  console.log('files:', fs.readdirSync(dir).join(', '));
}, 500);
