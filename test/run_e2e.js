/* 浏览器端 E2E：用 playwright-core 驱动系统 Edge，打开 file:// 单文件产物
 * 覆盖：页面加载、外发计数=0、导入、拼版预览、隐私面板、三档产物可打开。 */
const { chromium } = require('playwright-core');
const path = require('path');
const fs = require('fs');

const ROOT = path.resolve(__dirname, '..');
const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
let pass = 0, fail = 0;
function ok(n, c, d) { if (c) { pass++; console.log('PASS ' + n); } else { fail++; console.log('FAIL ' + n + (d !== undefined ? ' :: ' + d : '')); } }

(async () => {
  const browser = await chromium.launch({ executablePath: EDGE, headless: true, args: ['--no-sandbox', '--disable-gpu'] });
  try {
    for (const ed of ['lite', 'standard', 'pro']) {
      const file = path.join(ROOT, `dist/wangcai-fapiao-batch-print-${ed}.html`);
      const page = await browser.newPage();
      const errors = [];
      page.on('pageerror', e => errors.push(e.message));
      await page.goto('file:///' + file.replace(/\\/g, '/'));
      await page.waitForTimeout(600);

      ok(`${ed} page title`, (await page.title()).includes('旺财发票打印助手'));
      ok(`${ed} no page errors`, errors.length === 0, errors.join(' | '));
      const outbound = await page.locator('#wcf-outbound-count').textContent();
      ok(`${ed} outbound=0 on load`, outbound.trim() === '0', outbound);

      if (ed === 'lite') {
        // 导入 4 张测试发票
        const files = [1,2,3,4].map(i => path.join(ROOT, `test/fixtures/invoice-${i}.pdf`));
        await page.setInputFiles('#file-input', files);
        await page.waitForTimeout(800);
        const count = await page.locator('#file-count').textContent();
        ok('lite import 4 files', count.trim() === '4', count);
        // 生成预览（2 合 1 → 4 页应为 2 张）
        await page.click('#btn-preview');
        await page.waitForTimeout(1500);
        const hidden = await page.locator('#preview-box').getAttribute('hidden');
        ok('lite preview generated', hidden === null, 'hidden=' + hidden);
        const status = await page.locator('#status').textContent();
        ok('lite merge status ok', /拼版完成/.test(status), status);
        // 隐私自检
        await page.click('#btn-selfcheck');
        await page.waitForTimeout(200);
        const selfcheckHidden = await page.locator('#panel-selfcheck').getAttribute('hidden');
        ok('lite selfcheck panel opens', selfcheckHidden === null);
        const outbound2 = await page.locator('#wcf-outbound-count').textContent();
        ok('lite outbound still 0 after merge', outbound2.trim() === '0', outbound2);
      }
      await page.close();
    }
  } finally {
    await browser.close();
  }
  console.log(`\nTOTAL pass=${pass} fail=${fail}`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error('E2E ERROR', e.message); process.exit(1); });
