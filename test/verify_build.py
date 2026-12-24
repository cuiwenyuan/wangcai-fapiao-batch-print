#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""构建产物门禁校验：对应 PRD §7.3 构建校验 + DEV_PLAN S4/S7 门禁。"""
import os, re, sys, hashlib, struct, gzip
from datetime import datetime

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
EDITS = ['lite', 'standard', 'pro', 'ultra']
LIMITS = {'lite': 2*1024*1024, 'standard': 5*1024*1024, 'pro': 10*1024*1024, 'ultra': 2*1024*1024}
# 版本限制（单文件按档 1/3/5/10MB / 单批份数按档）：与 build.pl %EDITIONS 的 limits 保持一致
EDITION_LIMITS = {'lite': (1, 20), 'standard': (3, 100), 'pro': (5, 300), 'ultra': (10, 500)}
# 各档允许的导入后缀（与 build.pl 的 accept 一致）：文件夹导入与文件选择均据此先行过滤
EDITION_EXTS = {
    'lite': '.pdf',
    'standard': '.pdf,.ofd,.xml,.jpg,.jpeg,.png,.webp',
    'pro': '.pdf,.ofd,.xml,.jpg,.jpeg,.png,.webp,.heic',
    'ultra': '.pdf,.ofd,.xml,.jpg,.jpeg,.png,.webp,.heic',
}
EDITION_ACCEPT_HINTS = {
    'lite': '支持数电发票 PDF',
    'standard': '支持 PDF / XML / PNG / JPG / WebP（OFD 请另存 PDF）',
    'pro': '支持 PDF / XML / PNG / JPG / WebP / HEIC（OFD 请另存 PDF）',
    'ultra': '支持 PDF / OFD / XML / PNG / JPG / WebP / HEIC · 图片/扫描件可本地 OCR',
}
# 版本标价（与落地页 / build.pl 的 price 保持一致）：页脚版本名后的括号内容
EDITION_PRICES = {
    'lite': '个人 ¥1 限时 / 企业 ¥99',
    'standard': '个人 ¥29 / 企业 ¥199',
    'pro': '个人 ¥49 / 企业 ¥299',
    'ultra': '个人 / 企业 咨询购买',
}
# 页脚唯一允许的外部链接：产品官方介绍页（普通超链接，不自动请求资源）
OFFICIAL_URL = 'https://wangcai-fapiao-batch-print.cuiwenyuan.cn'

def read(p):
    with open(os.path.join(ROOT, p), 'r', encoding='utf-8', errors='replace') as f:
        return f.read()

# 版本号按构建当天日期动态生成（与 build.pl 的 strftime('%Y.%m%d', localtime) 一致）
VER = 'v1.0.' + datetime.now().strftime('%Y.%m%d')

fails, checks = [], []
def ok(name, cond, detail=''):
    checks.append((name, bool(cond), detail))
    if not cond:
        fails.append(name + (' :: ' + detail if detail else ''))

# 防止版本号回归为写死日期：写死会覆盖前一天已归档的带版本号产物
bp_src = read('build.pl')
ok('build version dynamic date',
   "strftime('%Y.%m%d', localtime)" in bp_src
   and re.search(r"my \$VER\s*=\s*'v1\.0\.'\s*\.\s*strftime", bp_src) is not None,
   'build.pl $VER must derive from current build date')
# 发版时同步 landing 三页版本号（badge / 页脚），避免 landing 停留在旧版本
ok('build syncs landing versions',
   'docs/landing/index.html docs/landing/index-b.html docs/landing/index-c.html' in bp_src
   and 'v1\\.0\\.\\d{4}\\.\\d{4}' in bp_src,
   'build.pl must rewrite landing version refs to $VER')
for lp in ['docs/landing/index.html', 'docs/landing/index-b.html', 'docs/landing/index-c.html']:
    lp_s = read(lp)
    vers = re.findall(r'v1\.0\.\d{4}\.\d{4}', lp_s)
    ok('landing version synced ' + lp.split('/')[-1],
       len(vers) >= 2 and all(v == VER for v in vers), '%s expected %s' % (sorted(set(vers)), VER))

for ed in EDITS:
    path = 'dist/wangcai-fapiao-batch-print-%s-%s.html' % (ed, VER)
    full = os.path.join(ROOT, path)
    if not os.path.exists(full):
        ok(ed + ' exists', False, 'missing ' + path)
        continue
    ok(ed + ' versioned artifact filename',
       bool(re.match(r'^v1\.0\.\d{4}\.\d{4}$', VER))
       and os.path.basename(path) == 'wangcai-fapiao-batch-print-%s-%s.html' % (ed, VER),
       'VER=' + VER + ' path=' + path)
    s = read(path)
    b = open(full, 'rb').read()

    # 发版规则：每档同时发布带版本号后缀与不带版本号后缀（固定最新版文件名）2 份 HTML，内容必须逐字节一致
    latest_rel = 'dist/wangcai-fapiao-batch-print-%s.html' % ed
    latest_full = os.path.join(ROOT, latest_rel)
    ok(ed + ' latest unversioned artifact exists',
       os.path.exists(latest_full) and os.path.basename(latest_rel) == 'wangcai-fapiao-batch-print-%s.html' % ed,
       'missing ' + latest_rel)
    if os.path.exists(latest_full):
        ok(ed + ' latest matches versioned artifact', open(latest_full, 'rb').read() == b,
           'latest differs from ' + path)
    else:
        ok(ed + ' latest matches versioned artifact', False, 'missing ' + latest_rel)

    # 0. UTF-8 编码正确性：关键中文必须出现且不得双重编码（防止 build.pl 误用 use utf8 回归）
    probe = '旺财发票打印助手'.encode('utf-8')
    dbl = probe.decode('latin-1').encode('utf-8')
    ok(ed + ' UTF-8 text intact', b.count(probe) >= 3, 'correct=%d' % b.count(probe))
    ok(ed + ' no double-encoded UTF-8', b.count(dbl) == 0, 'double=%d' % b.count(dbl))

    # 1. 模板占位符全部替换（仅匹配 {var} / /*...*/ / <!--...--> 形式，排除运行时变量 global.__WCF_FEATURES__）
    # __WCF_ALLOWED_EXTS__ 是运行时注入变量，不是模板占位符，故意不纳入此处检查
    leftover = re.findall(r'__WCF_(?:EDITION|PRICE|VERSION|ACCEPT|ACCEPT_HINT|CSS|JS|EXTRA_PANELS|MAXMB|MAXFILES)__|/\*__WCF_CSS__\*/|/\*__WCF_JS__\*/|<!--__WCF_EXTRA_PANELS__-->|<!--__WCF_FILTER_CONTROL__-->', s)
    ok(ed + ' no template placeholders', not leftover, str(leftover[:5]))

    # 2. CSP connect-src 'none'
    ok(ed + ' CSP connect-src none', "connect-src 'none'" in s)

    # 3. 无外部 http(s) 资源引用（src/href/url( 中的 http）；仅页脚官方介绍页超链接例外
    links = re.findall(r'(?:src|href)\s*=\s*["\'](https?://[^"\']+)', s, re.I)
    ext = [u for u in links if u.rstrip('/') != OFFICIAL_URL]
    ext += re.findall(r'url\(\s*["\']?https?://', s, re.I)
    ok(ed + ' no external resource URL', not ext, str(ext[:3]))
    ok(ed + ' compat warning probe',
       'id="compat-warning"' in s and 'id="compat-warning-text"' in s
       and 'new Function' in s and "DecompressionStream" in s)
    ok(ed + ' footer info & top version',
       ('href="%s"' % OFFICIAL_URL) in s and 'target="_blank"' in s
       and '客服微信：cuiwenyuan1024' in s
       and ('（%s）' % EDITION_PRICES[ed]) in s
       and re.search(r'<span class="kicker">[^<]+ · v\d+(?:\.\d+)+</span>', s) is not None)

    # 4. 业务层无主动外发调用：只检查标记为应用代码段（排除内联的 pdf.js / pdf-lib）
    m = re.search(r'/\* __WCF_APP_CODE_START__ \*/(.*?)/\* __WCF_APP_CODE_END__ \*/', s, re.S)
    app = m.group(1) if m else ''
    ok(ed + ' app code segment found', bool(app))
    # 隐私层允许 global.fetch 赋值包装；业务不应主动调用 fetch( 或 new XMLHttpRequest
    biz_fetch = re.findall(r'(?<![\w.])fetch\s*\(', app)
    biz_xhr = re.findall(r'new\s+XMLHttpRequest\s*\(', app)
    biz_ws = re.findall(r'new\s+WebSocket\s*\(', app)
    ok(ed + ' no business fetch(', not biz_fetch, str(biz_fetch[:3]))
    ok(ed + ' no business new XHR', not biz_xhr, str(biz_xhr[:3]))
    ok(ed + ' no business WebSocket', not biz_ws, str(biz_ws[:3]))

    # 5. 体积门禁
    ok(ed + ' size gate', len(b) <= LIMITS[ed], '%d > %d' % (len(b), LIMITS[ed]))
    if ed == 'ultra':
        # pdf.js 已移入 OCR 包按需注入，主 HTML 不应再背负 320KB 固定体积（新功能增量后阈值 850KB）
        ok('ultra pdf.js not inlined', len(b) < 850 * 1024, '%d >= %d' % (len(b), 850 * 1024))

    # 6. SHA-256 记录
    sha = hashlib.sha256(b).hexdigest()
    ok(ed + ' sha256 computed', len(sha) == 64, sha[:16])

    # 7. 关键 UI 元素存在
    for eid in ['dropzone', 'btn-preview', 'btn-download', 'btn-print', 'wcf-outbound-count', 'btn-clean-suspect']:
        ok(ed + ' element#' + eid, ('id="%s"' % eid) in s)
    # 自动排除疑似非发票：仅具备信息提取能力的 Standard/Pro/Ultra 提供（Lite 无识别能力）
    want_filter = ed != 'lite'
    ok(ed + ' auto-filter option ' + ('present' if want_filter else 'absent'),
       ('id="autoFilter"' in s) == want_filter)
    # 已合并发票跳过 + 清除已合并记录：仅 Pro / Ultra 提供
    want_skip = ed in ('pro', 'ultra')
    ok(ed + ' skip merged option ' + ('present' if want_skip else 'absent'),
       ('id="skipMerged"' in s) == want_skip
       and ('id="btn-clear-merged"' in s) == want_skip
       and ('id="merged-count"' in s) == want_skip)
    ok(ed + ' skip merged notice info style',
       'error-list div.info' in s and "d.className = 'info'" in app and '无需重复打印' in app
       and 'function clearMergedSkipNotices()' in app and "notice.className += ' merged-skip'" in app
       and 'WCF.MergedLog.keyOf(f.record, f.name, f.size)' in app)
    # 方案 A：MergedLog 独立模块仅 Pro / Ultra 内联；Standard 仅批内查重（纯内存）
    ok(ed + ' merged log module ' + ('present' if want_skip else 'absent'),
       ('==== p1/mergedlog.js ====' in s) == want_skip
       and ('wcf.merged.v1' in s) == want_skip)
    ok(ed + ' dedup module ' + ('present' if want_filter else 'absent'),
       ('==== p1/dedup.js ====' in s) == want_filter)
    # CSV / Excel 发票类型列与查重口径统一：所有带识别导出的档位（Standard/Pro/Ultra）
    if want_filter:
        ok(ed + ' csv/excel invoice type column',
           'invoiceTypeLabel' in app and "'发票类型'" in app and 'function invoiceTypeOf(' in app
           and '增值税专用发票' in app and '增值税普通发票' in app)
        ok(ed + ' csv duplicate check column',
           "'乘车人', '查重'" in app and 'flags && flags[i] && flags[i].duplicate' in app
           and 'WCF.CSV.download' in app)
    # 隐私矩阵说明已合并指纹仅存不可逆哈希
    ok(ed + ' privacy matrix merged fingerprint row',
       '已合并发票跳过（Pro / Ultra · 可选）' in s and '仅本机保存不可逆指纹' in s)
    # 财务交付（报销单）：Standard/Pro/Ultra 含就地下载结果条与「仅下载报销单 PDF」，Lite 不含
    finance_ids = ['btn-reimburse', 'btn-reimburse-only', 'reimburse-result',
                   'btn-reimburse-download', 'btn-reimburse-only-download',
                   'btn-reimburse-print', 'btn-reimburse-view']
    has_finance = all(('id="%s"' % i) in s for i in finance_ids)
    ok(ed + ' reimburse result controls ' + ('present' if want_filter else 'absent'),
       has_finance == want_filter
       and (('id="btn-reimburse"') in s) == want_filter)

    # 8. pdf-lib 内联（三版都有）
    ok(ed + ' pdf-lib inlined', 'PDFLib' in s or 'PDFDocument' in s)

    # 9. 版本限制按档注入（单文件 1/3/5/10MB / 单批份数按档）
    mb, files = EDITION_LIMITS[ed]
    ok(ed + ' edition limits injected',
       ('"maxFileBytes":%d' % (mb * 1024 * 1024)) in s
       and ('"maxFileMB":%d' % mb) in s
       and ('"maxFiles":%d' % files) in s
       and ('单个 ≤%dMB · 单批 ≤%d 个' % (mb, files)) in s,
       'expected %dMB/%d files' % (mb, files))
    exts = EDITION_EXTS[ed]
    ok(ed + ' edition extensions & hint',
       ('window.__WCF_ALLOWED_EXTS__="%s"' % exts) in s
       and ('id="file-input" multiple accept="%s"' % exts) in s
       and (EDITION_ACCEPT_HINTS[ed] + ' · 单个 ≤%dMB' % mb) in s,
       'expected ' + exts)
    # 文件列表高度提升 + 醒目的绿色滚动条（列表超高时仍可内部滚动）
    ok(ed + ' taller file list & prominent scrollbar',
       'max-height:min(80vh,800px)' in s
       and 'scrollbar-color:var(--brand) var(--brand-soft)' in s
       and '.file-list::-webkit-scrollbar-thumb' in s
       and '.file-list::-webkit-scrollbar{' in s)
    # 长文件名单行缩略，悬停 title 展示全名
    ok(ed + ' filename ellipsis & full-name tooltip',
       '.file-row .file-name{' in s
       and 'text-overflow:ellipsis' in s
       and "'文件名：' + f.name" in s)
    # 点击列表行单文件预览（图片 / PDF 遮罩弹窗），关闭与 Esc
    ok(ed + ' single-file click preview lightbox',
       'id="lightbox"' in s
       and 'id="lightbox-img"' in s
       and 'id="lightbox-frame"' in s
       and 'id="lightbox-close"' in s
       and 'function previewFile(' in s
       and 'new Blob([f.bytes]' in s)
    # 选择文件夹前的浏览器 Upload 确认说明弹层
    ok(ed + ' folder picker upload guide',
       'id="folder-guide"' in s
       and 'Upload N files to this site?' in s
       and '上传 N 个文件到此网站？' in s
       and 'modal-emph' in s
       and 'id="folder-guide-continue"' in s
       and 'id="folder-guide-cancel"' in s
       and 'folderGuideSeen' not in s)
    # 文件清单底部合计金额
    ok(ed + ' file list total amount summary',
       'id="file-total"' in s
       and '合计金额 <b>¥' in s
       and '.file-total b{' in s)
    # 批量识别进度条（当前文件 / x / N / 完成用时）
    ok(ed + ' extract progress bar',
       'id="extract-progress"' in s
       and 'id="extract-progress-fill"' in s
       and 'id="extract-progress-name"' in s
       and 'function progressDone(' in s
       and '.extract-progress-bar' in s
       and '正在识别（本地 OCR 较慢，请稍候）' in s)
    # Ultra：步骤 1「加载本地 OCR 资源包」标题在绿色框外，与步骤 2 标题风格一致
    if ed == 'ultra':
        ok(ed + ' ocr step header outside box',
           re.search(r'<h3 class="step" id="step-ocr"[^>]*>.*?</h3>\s*<div class="ocr-prep">', s, re.S) is not None
           and 'ocr-prep-head' not in s
           and '<div class="ocr-prep step"' not in s)
    else:
        ok(ed + ' ocr step header outside box (n/a)', 'id="step-ocr"' not in s)
    # 「生成预览与打印」标题上方的功能区分割线
    ok(ed + ' preview step divider',
       re.search(r'<div class="step-sep"[^>]*></div>\s*<h3 class="step" id="step-preview"', s) is not None
       and '.step-sep{' in s)
    # 报销单合并包以报销单为第 1 页，并在 iframe 加载后再次校正滚动，确保真正停在预览区
    ok(ed + ' reimburse sheet-first preview scroll',
       '[{ bytes: sheet.bytes, name: sheet.templateName }].concat(docs)' in s
       and 'docs.concat([{ bytes: sheet.bytes' not in s
       and 'function scrollToPreviewBox(' in s
       and "behavior: 'auto'" in s)

    print('[%s] %d bytes sha256=%s' % (ed, len(b), sha[:16]))

# 10. Ultra 本地 OCR 资源包（不走 fetch/XHR，入口为本地文件读入）
pack_rel = 'dist/wcf-ocr-pack-%s.wcfpack' % VER
pack_path = os.path.join(ROOT, pack_rel)
if os.path.exists(pack_path):
    pb = open(pack_path, 'rb').read()
    ok('ocr pack magic', pb[:4] == b'WCFO', repr(pb[:4]))
    ver, count = struct.unpack('<II', pb[4:12])
    ok('ocr pack version', ver == 2, str(ver))
    pos, names, compressed = 12, [], []
    for _ in range(count):
        (nl,) = struct.unpack('<H', pb[pos:pos+2]); pos += 2
        name = pb[pos:pos+nl].decode('utf-8', 'replace'); pos += nl
        flags = pb[pos]; pos += 1
        (dl,) = struct.unpack('<I', pb[pos:pos+4]); pos += 4
        data = pb[pos:pos+dl]; pos += dl
        if flags & 1:
            try:
                data = gzip.decompress(data)
            except Exception as e:
                ok('ocr pack gzip ' + name, False, str(e))
        names.append(name)
        compressed.append(bool(flags & 1))
    required = {
        'worker.min.js', 'tesseract-core-simd-lstm.wasm.js', 'tesseract-core-lstm.wasm.js',
        'chi_sim.traineddata.gz', 'eng.traineddata.gz', 'pdf.worker.min.js', 'pdf.min.js'
    }
    ok('ocr pack required entries', required.issubset(set(names)), str(sorted(required - set(names))))
    flags_by_name = dict(zip(names, compressed))
    ok('ocr pack compresses large JS', all(flags_by_name.get(n) for n in [
        'worker.min.js', 'tesseract-core-simd-lstm.wasm.js', 'tesseract-core-lstm.wasm.js',
        'pdf.worker.min.js', 'pdf.min.js']), str([(n, flags_by_name.get(n)) for n in sorted(flags_by_name)]))
    ok('ocr pack exact length', pos == len(pb), '%d != %d' % (pos, len(pb)))
    ok('ocr pack size gate', len(pb) <= 50*1024*1024, '%d > %d' % (len(pb), 50*1024*1024))
    ok('ocr pack halved from raw', len(pb) < 8*1024*1024, '%d >= %d' % (len(pb), 8*1024*1024))
else:
    ok('ocr pack exists', False, 'missing ' + pack_rel)

print('\n=== 校验明细 ===')
for name, passed, detail in checks:
    print(('PASS ' if passed else 'FAIL ') + name + ((' :: ' + detail) if detail and not passed else ''))
print('\nTOTAL %d, FAIL %d' % (len(checks), len(fails)))
sys.exit(1 if fails else 0)
