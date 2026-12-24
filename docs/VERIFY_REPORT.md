# 旺财发票打印助手 · 验证与验收报告

> 版本：**v1.0.2026.1224** ｜ 日期：2026-12-24 ｜ 对应 DEV_PLAN §4 阶段 S3~S7  
> 追踪基线：PRD v0.1 ｜ 构建产物：`dist/wangcai-fapiao-batch-print-{lite,standard,pro,ultra}-v1.0.2026.1224.html`（及同内容不带版本号固定最新版 `dist/wangcai-fapiao-batch-print-{lite,standard,pro,ultra}.html`）+ Ultra 本地资源包 `dist/wcf-ocr-pack-v1.0.2026.1224.wcfpack`；昨日 `v1.0.2026.1223` 归档产物已找回并保留在 `dist/`

## 1. 已执行验证与结果

| 验证项 | 方法 | 结果 | 对应阶段/需求 |
| --- | --- | --- | --- |
| 核心逻辑单元测试 | Node.js 执行 `test/run_unit.js`（真实 JS 模块） | **225/225 通过** | S3 · FR-02/06/07/11/12 |
| 拼版引擎集成测试 | Node.js + 真实 pdf-lib，生成 4/6 页 PDF 并拼版 | **41/41 通过** | S4 · FR-02/03/10 |
| 隐私层拦截测试 | 同集成测试，验证 fetch 被拦截且外发计数递增 | 通过 | S4/S5 · FR-04 |
| 构建产物门禁 | Python `test/verify_build.py` | **183/183 通过** | S4/S7 · NFR 隐私/体积/兼容 |
| 浏览器端 E2E | `test/run_e2e.js` 用本地 playwright-core 驱动系统 Edge，覆盖四档页面、导入、拼版、自检、Standard 仅批内内存查重（无 `WCF.MergedLog` / `#skipMerged`）、Pro 已合并发票自动跳过、跳过提示为中性 info 样式而非红色报错、只选一张已合并发票时状态文案友好且无「未找到可拼版」、取消勾选时保留并标「已合并过」、CSV 含「查重」列、一键清除、版本更新后不同文件名 HTML 仍读取同一本机已合并记录、Ultra 资源包上传、图片/扫描 PDF OCR、OCR 非发票（仅信用代码/含「发票」字样界面截图/空文本）自动排除、批量 OCR 实时进度与完成用时、疑似非发票标记、一键批量移除、导入后自动排除、文件夹后缀过滤、每次点击选择文件夹均弹 Upload 确认说明、清单底部合计金额汇总与清空隐藏、长文件名单行缩略与悬停全名、长文件列表高度与醒目滚动条、点击行图片/PDF 弹层预览、报销单结果条与仅报销单下载、报销单生成后预览自动滚动到视口 | **95/95 通过** | S4/S7 · Ultra OCR/隐私/交互 |
| 四版本构建 | Perl `build.pl` 生成 lite/standard/pro/ultra + OCR 资源包 + SHA-256 + 体积门禁 | 全部 OK | S4 |
| UTF-8 编码正确性 | 构建门禁检查关键中文无双重编码 | **每版本通过**（正确 UTF-8 出现 5 次，双重编码 0 次） | S4/S7 |

### 1.1 单元测试覆盖点（225 项）
- 布局：单元格数量、A4/A5 尺寸、4 合 1 默认 0.90 缩放、非 4 联 0.95 缩放、边界不越界、横竖版、等比缩放居中。
- 自动裁边 / 动态填充：内容框等比填满单元格的受限制方向且不溢出、相对整页缩放明显放大、居中对齐、整页退化路径、`worthCropping` 阈值判断。
- 三种填充方式 `fitMode`：cover 系数大于 contain 且不溢出、shrink 系数不大于 contain 且永不放大、小内容框 contain 会放大、默认 contain。
- pdf-lib 内容流解析（`PdfBox`）：tokenize 数字、文本定位点、矢量矩形两点、bbox 归一化。
- 字段解析：金额/号码/日期/销方/购买方；火车票发票识别（乘车人、车次、行程、票价→金额）。
- 销方/购买方识别修复与双字段导出（16 项）：标签集中（值顺序购买方在前、销售方在后，含滴滴真实版式与旧 grouped 回归）、角色表头相邻（`购买方信息 销售方信息 名称：…` 不再跨角色误匹配）、分块标签（`购买方信息 名称：… 销售方信息 名称：…`）、内联标签双向顺序不吞对方名称/项目名；XML 销售方与购买方各自映射；Excel 明细台账同时输出销方与购买方列且金额仍为数值列；CSV 表头与数据行同时输出销方与购买方。
- 查重：指纹稳定性、首张不判重、重复票定位；`dedup.js` 只含纯指纹与批内查重（不含 MergedLog）；`WCF.MergedLog` 独立模块 `mergedlog.js` 仅 Pro/Ultra 内联；CSV「查重」列与 Excel 明细口径一致（重复/正常），无 flags 时默认正常。
- 排序重命名、Excel 四表（明细/报销分类汇总/报税分类汇总/查重表）、CSV BOM 与表头、预计 A4 张数估算（9页2合1→5 / 4合1→3 / 一式两份翻倍 / 空列表→0）。
- 发票类型判定：滴滴打车数电普票（旅客运输服务/出租车/交通运输服务）不判为火车票、标记 `isRide`；「车次」文本判为火车票；打车金额提取（价税合计 20.70）；Excel 分类交通-铁路/交通-打车/其他与明细类型；CSV 类别列。
- 版本限制：单文件按档 1/3/5/10MB 边界校验（Lite 1MB、Pro 5MB：恰好等于上限放行、+1 字节拒绝并提示对应 MB）；单批份数按档注入校验（Lite 20 / Standard 100 / Pro 300 / Ultra 500），测试内以假 DOM 走 `attach` 完整链路验证单批超限截断（已有 1 份 + 上限 2 → 4 份只收 1）与提示文案；非法扩展名拒绝。
- 文件夹后缀白名单（5 项）：Lite 仅接收 `a.pdf/B.PDF`，`photo.png/doc.docx/notes.txt/book.xlsx` 被排除并只汇总一条「已按后缀过滤 4 个不支持的文件（.png×1、.docx×1…）」；Standard 白名单保留 `p.jpg/q.webp`、过滤 `r.heic/s.doc` 并汇总 2 个；单文件选择 `note.txt` 仍逐项报「不支持的格式：.txt」。
- 数电票规范扩展（依据国家税务总局公告 2024 年第 11 号、民航公告 2024 年第 9 号及北京税务 PDF/OFD/XML 交付解读）：新增交通-通行费、交通-货运、医疗、车辆-机动车、车辆-二手车、建筑服务、不动产、农产品分类；XML 按 `localName` 兼容 `<d:发票号码>` 等命名空间标签并抽取税额/项目/备注/开票人/航空字段。
- 航空运输电子客票行程单：识别 `isFlight`、`passenger`、`flight`、`route`、`fare`、`fuelFee`、`civilFund`、`tax`；无价税合计时按票价+燃油费+民航基金+税额回退汇总。
- 报销单交通费口径扩展为铁路/打车/飞机/加油/通行费/货运；本地真实加油票与机票电子普票复验字段与分类正确，真实票未入库。
- Ultra OFD/OCR：合成 stored-ZIP OFD 提取 `<TextCode>` 并复用金额解析（¥123.45）；`WCF.OCR` 资源包解析、版本/就绪状态、坏包拒绝、Worker 内嵌 core、`cacheMethod:'none'` 与识别参数均已覆盖。
- 发票特征评估补充（5 项）：OCR 来源仅识别出营业执照类文本（统一社会信用代码/名称/日期，无发票标题/号码/金额）判 `suspect`；OCR 来源合法发票（标题+号码+价税合计）仍判 `invoice`；带弱文件名线索（含「发票」）但无强特征仍为 `unknown` 不误杀；OCR 仅识别出「发票管理 菜单」等标题词无号码/金额判 `suspect`；OCR 空/极短文本（tiny 图标）判 `suspect`。
- 第三轮回归（5 项）：公交/货运文本不误判打车、航空行程单不被「交通运输服务」行业词误挡、XML 公交不误判打车、异常负边距/间隙时布局单元格夹到正数不产生 NaN。

### 1.2 集成测试覆盖点（41 项）
- 真实 PDF 拼版：4 页→1 张 A4、6 页→2 张、一式两份→2 张；嵌入内容为矢量（pdf-lib `embedPage`）。
- 自动裁边：带内容框时 `drawPage` 绘制宽度显著大于无框情况（放大生效）；真实 fixture 经 `detectAll` 得到小于整页的内容框。
- PDF 单次解析复用（3 项）：同一 `PDFDocument` 供 `PdfText.inspectDoc`、`ContentBox.detectAllFromDoc`、`PdfEngine.merge` 共用，结果与非复用路径一致。
- 报销单：差旅模板交通费含火车+打车合计；无 canvas 环境（Node）走 ASCII 兜底生成 1 页 PDF，不抛 WinAnsi 编码异常。
- 隐私层：`fetch` 被替换并 reject，外发计数从 0→1、拦截日志正确记录。
- 四产物均含 CSP、应用代码标记、内联 pdf-lib。

### 1.3 构建门禁覆盖点（183 项）
每版本 41~44 项（Lite 41，Standard 43，Pro 43，Ultra 44），另共享 2 项动态版本/落地页同步 + 3 项落地页版本同步 + 7 项 OCR 包校验：含方案 A 分档断言（`p1/mergedlog.js` 模块与 `wcf.merged.v1` 仅 Pro/Ultra 内联，`p1/dedup.js` 仅 Standard/Pro/Ultra 内联，CSV「查重」列与 flags 透传，已合并跳过提示为 info 样式且文案含「无需重复打印」）以及原有各项：UTF-8 文本完好且无双重编码、无模板占位符残留（含 `__WCF_ACCEPT_HINT__`、`<!--__WCF_FILTER_CONTROL__-->`）、CSP `connect-src 'none'`、无外部资源 URL（仅页脚官方介绍页 `https://wangcai-fapiao-batch-print.cuiwenyuan.cn` 的普通超链接白名单放行）、页脚官方链接存在且 `target="_blank"`、应用代码段无 `fetch(`/`new XMLHttpRequest`/`new WebSocket` 主动调用、体积达标、SHA-256、产物文件名含当日版本号后缀（`wangcai-fapiao-batch-print-<版本>-<VER>.html`，VER 取自 `build.pl` 的 `$VER` 且匹配 `v1.0.yyyy.mmdd`）、关键 UI 元素（含 `#btn-clean-suspect`）、自动排除选项分档正确（Standard/Pro/Ultra 含 `#autoFilter`，Lite 无识别能力故不含）、报销单结果条控件分档正确（Standard/Pro/Ultra 含 `#btn-reimburse-only`、`#reimburse-result` 与结果条 4 个操作按钮，Lite 无财务交付面板故不含）、pdf-lib 内联、页顶兼容性提示（`#compat-warning` 纯 ES5 探测脚本）、版本限制按档注入（单文件按档 1/3/5/10MB、单批份数按档，核对 `maxFileBytes`/`maxFileMB`/`maxFiles` 与界面提示文案）、导入后缀白名单与导入区格式提示按档匹配（Lite `.pdf`；Standard 增 `.ofd/.xml/.jpg/.jpeg/.png/.webp`；Pro/Ultra 再增 `.heic`，并核对 `__WCF_ALLOWED_EXTS__`、`accept` 属性与 `dz-sub` 文案；Standard/Pro 的格式提示明确 OFD 需另存 PDF，Ultra 注明本地 OCR）、文件列表最大高度与醒目滚动条样式（`min(80vh,800px)`、`scrollbar-color`、`::-webkit-scrollbar`）、长文件名缩略与悬停全名 tooltip（`.file-row .file-name` 的 `text-overflow:ellipsis` 与 `row.title` 首行 `文件名：`）、单文件点击预览弹层（`#lightbox` / `#lightbox-img` / `#lightbox-frame` / `#lightbox-close`、`previewFile` 与 `new Blob([f.bytes]`）、选择文件夹前 Upload 确认说明弹层（`#folder-guide`、`Upload N files to this site?` 及中文翻译「上传 N 个文件到此网站？」、`modal-emph` 加粗强调选择发票文件夹、`#folder-guide-continue/cancel`，每次点击均弹出、无跳过标记 `folderGuideSeen`）、清单底部合计金额（`#file-total`、`合计金额 <b>¥` 与 `.file-total b{` 样式）、批量识别进度条（`#extract-progress`、`#extract-progress-fill`、`#extract-progress-name`、`progressDone`、`.extract-progress-bar` 与「正在识别（本地 OCR 较慢，请稍候）」文案）、Ultra 步骤 1 标题外置（`#step-ocr` 为框外 `<h3 class="step">`，绿色 `.ocr-prep` 框内仅保留加载按钮/状态/提示，不再有 `ocr-prep-head`）、「生成预览与打印」上方功能区分割线（`<div class="step-sep">` + `.step-sep{` 样式）、报销单合并包报销单置首且预览自动滚动校正（`[{ bytes: sheet.bytes, name: sheet.templateName }].concat(docs)`、`scrollToPreviewBox` 与 `behavior: 'auto'`）、不带版本号固定最新版产物存在且与带版本号产物逐字节一致（`wangcai-fapiao-batch-print-<版本>.html` 与 `wangcai-fapiao-batch-print-<版本>-<VER>.html`）、已合并发票跳过选项与清除按钮仅 Pro/Ultra（Lite/Standard 无）且隐私矩阵含已合并指纹说明（每档 1 项）、CSV/Excel 发票类型列与识别逻辑（Standard/Pro/Ultra 1 项）；另加 1 项版本号动态日期检查（`build.pl` 必须用 `strftime('%Y.%m%d', localtime)` 按构建当天日期生成 `$VER`，禁止写死日期覆盖老版本）；另加 8 项 OCR 资源包检查（文件名带当日版本号后缀 `wcf-ocr-pack-<VER>.wcfpack`、magic、version、必需条目、gzip 标志、长度一致、体积上限等）；另加 4 项落地页版本检查（`build.pl` 发版时自动把 `docs/landing/index*.html` 版本号替换为 `$VER`，且三份已发布落地页版本号均等于当日构建版本）。

## 2. 构建产物

| 版本 | 体积 | 门禁上限 | SHA-256（前 16 位） |
| --- | --- | --- | --- |
| Lite | 662,727 B | 2,097,152 B | `2eca4e3b47b893e5` |
| Standard | 719,614 B | 5,242,880 B | `d929c269f23f451c` |
| Pro | 722,631 B | 10,485,760 B | `b96fabcff85920aa` |
| Ultra | 823,353 B | 2,097,152 B | `fdc952bfd8729507` |
| Ultra OCR 资源包 | 7,115,215 B | 52,428,800 B | `8e68d4bfde5e40ad` |

> 本轮（2026-12-24）按 `v1.0.2026.1224` 重建，四档各 2 份 HTML（带版本号后缀 + 固定无后缀最新版，逐字节一致）与资源包均通过体积门禁、SHA-256 与隐私门禁；昨日 `v1.0.2026.1223` 归档产物已找回并保留（Lite `df4f8938d8c6ebef`、Standard `40c5797466e5bc81`、Pro `4a89bcd4b27b624a`、Ultra `4f06684ba6985147`）。Ultra 主 HTML 约 0.78MiB，连同资源包约 7.57MiB。资源包 v2 对 JS/Worker 条目 gzip 压缩，gzip 头固定 mtime，重复构建哈希一致。同日修订 OFD 口径与产品文案、调整单文件上限（最终按档 1/3/5/10MB）后再次以 `v1.0.2026.1224` 重建，并按方案 A 打通查重与已合并跳过（`mergedlog.js` 仅 Pro/Ultra 内联、CSV 增加「查重」列、未跳过时列表标「已合并过」）后重建，再按用户反馈把跳过提示改为中性 info 样式并确认跨文件名共享存储后重建，上表为最新产物哈希。

> 注：页面 VI 已按微信小程序 / WeUI 官方视觉语言调整（微信绿 `#07C160`、灰底 `#EDEDED`、系统字体栈、圆角卡片、细分割线），样式位于 `src/ui/style.css`，四档均已重新构建。

### 2.0 Ultra OCR版（独立档位）

- 定位：仅 Ultra 含 `ofd`/`ocr` feature flag；Lite/Standard/Pro 的界面、体积与能力保持不变。Ultra 主 HTML 体积门禁 2MiB，单文件上限 10MB，单批 500 份。
- OFD：ZIP/XML 字段识别（`<TextCode>` → 现有字段解析与分类）；图片型 OFD 提取内嵌图片后走 OCR；**不做用户可见的 OFD 渲染/打印拼版**，打印仍提示另存官方 PDF。
- OCR：中英 `tessdata_fast` + SIMD/普通双 core，资源包通过用户选择本地 `.wcfpack` 读入内存；core 文本内嵌到 Worker 脚本、Worker 走 Blob URL，`workerBlobURL:false`；运行时修正 tesseract.js 5.1.1 `initialize()` 对自定义语言对象的字段映射（语言名取 `code` 而非字节 `data`）；`cacheMethod:'none'`，不写 IndexedDB；全程不调用 `fetch`/XHR/WebSocket，CSP 保持 `connect-src 'none'`。
- 覆盖范围：图片型 OFD、图片发票（PNG/JPG/WebP/HEIC）与无文本层 PDF 的前两页（本地 pdf.js 渲染 → OCR）；纯矢量无文字层且无内嵌图片的 OFD 会明确提示。
- 许可证：tesseract.js、tesseract.js-core、tessdata_fast、pdf.js 及其第三方声明均随资源包保留 LICENSE/NOTICE 文本，manifest 记录来源与 SHA-256。
- 浏览器验证：Ultra 页面在 localhost 正常加载，标题/控件/资源包按钮齐全，`WCF.FEATURES.ocr/ofd=true`，`Tesseract` 已就绪，CSP 仍为 `connect-src 'none'`，控制台无应用错误；`pdf.js` 不内联，加载资源包后按需注入。`test/run_e2e.js` 已在本地 Edge 中真实上传 7.12MB 资源包并完成图片 OCR 与扫描 PDF OCR（识别文本 `INVOICE 123.45`），文件列表出现 OCR 标记，外发计数保持 0。

## 2.1 自动裁边 / 动态填充（针对「发票居中太小」）

- 问题：原实现把整张 A4 PDF 等比缩放后居中，发票只占单元格一小块。
- **根因（用户反馈"标准版明显没改变"）**：旧版内容框检测依赖 pdf.js 离屏 canvas + Blob worker，在 `file://` 直接打开单文件 HTML 时渲染/worker 静默失败，`detect` 返回 null → 退化为整页缩放，裁边从未生效。
- **修复方案**：改为纯 pdf-lib 解析 PDF 内容流坐标求内容框（`src/core/pdfbox.js` 的 `Tm/Td/re/m/l/c` 坐标 + 文本宽度估算），不依赖 pdf.js / canvas / worker；Standard/Pro 保留 pdf.js canvas 作为兜底。`src/core/crop.js` 计算 `drawPage` 放大平移参数，使内容框等比填满单元格、页面空白推到单元格外；不改源 PDF、不用 `setCropBox`，矢量保真。
- **下放 Lite**：检测链路仅依赖 pdf-lib（三版都有），Lite 不再隐藏开关，自动裁边 Lite/Standard/Pro 全部可用。
- UI（拆分后的两个独立控制）：
  - 「自动裁边（去掉票面空白）」勾选框三版均显示、默认开启；只负责检测内容框、去掉页面空白。
  - 「填充方式」下拉三版均显示：`contain` 适应（完整显示带留白）/ `cover` 放大（顶格填满、不切边）/ `shrink` 缩小（只缩不放），默认 `contain`。三者均不裁切内容。
- 缩放语义：保持发票宽高比，内容等比填满单元格的受限制方向（另一方向留白），不拉伸变形。

### 端到端量化验证（2 行 1 列）
| 样本 | 场景 | 内容框绘制尺寸 | 单元格填充率 |
| --- | --- | --- | --- |
| 合成 fixture | 无裁边（旧行为） | 152 × 171 pt | 43% |
| 合成 fixture | 有裁边 | 333 × 374 pt | 95% |
| 滴滴电子发票 A（用户实测样本） | 无裁边 | 263 × 185 pt | 47% |
| 滴滴电子发票 A（用户实测样本） | 有裁边 | 532 × 374 pt | 95% |
| 滴滴电子发票 B（用户实测样本） | 有裁边 | 532 × 374 pt | 95% |

滴滴发票内容框检测为 `{x:0.007, y:0.490, w:0.993, h:0.494}`（内容占页面上半部），裁边后填充率 47%→95%。两份用户提供的真实发票均已纳入回归样本 `test/fixtures/didi-invoice-{A,B}.pdf`。

- **二次根因（用真实滴滴发票复现）**：真实发票内容流开头有整页裁剪路径 `0 800 m 595 800 l 595 0 l 0 0 l h W n`，初版坐标扫描把它当作内容，bbox 被撑成整页 `{w:1,h:1}` → 再次退化。改为**路径状态机**：路径仅在被填充/描边（`f/F/S/B...`）时计入，遇 `W/W*`（clip）或 `n` 丢弃；并用 CTM 变换矩阵把坐标换算到页面系。修复后真实发票检测正常。

### 填充方式与自动裁边拆分（用户设计意见）

用户指出「放大/缩小填满」与「自动裁边」应为两个独立功能，已按此拆分，两个维度正交可自由组合：

- **自动裁边**（开关）：仅检测内容框、去掉票面空白。
- **填充方式**（下拉 `fitMode`）：仅决定内容如何放入单元格，`contain` 适应 / `cover` 放大顶格 / `shrink` 只缩不放。

在"不裁切"硬约束下（用户选择：超出不切边、宽高比不匹配时留白），三者语义为：
| 模式 | 系数 | 说明 |
| --- | --- | --- |
| `contain` 适应 | `min(cell/box × scale)` | 带留白等比放入，可大可小（默认） |
| `cover` 放大 | `min(cell/box)` | 忽略留白、顶格贴满单元格，等比不切边 |
| `shrink` 缩小 | `min(1, contain)` | 只缩不放；内容本就小于单元格则保持 1:1 |

滴滴发票 A（2 行 1 列，单元格 567×394pt）三模式实测，均不溢出单元格：
| 模式 | 内容框绘制 | 填充率 |
| --- | --- | --- |
| `contain` | 532 × 374 pt | 95% |
| `cover` | 560 × 394 pt | 100% |
| `shrink` | 532 × 374 pt | 95%（内容大于单元格故缩小，与 contain 一致） |

## 3. 已修正缺陷（测试驱动）

| 缺陷 | 发现方式 | 修正 |
| --- | --- | --- |
| 拼版引擎误用 `copyPages` 返回的 PDFPage 调用 `drawPage`，导致运行时 `embeddedPage NaN` | 集成测试 | 改用 `out.embedPage(srcPage)` 生成 PDFEmbeddedPage 后绘制 |
| FR-10 复制副本缺 UI 入口 | 需求覆盖复核 | Standard/Pro 增加「复制选中票副本」按钮 + 合规提示 + 二次确认 |
| OFD 被当作可拼版 PDF | 需求覆盖复核 | OFD/XML 仅识别入账，拼版时过滤并明确提示另存 PDF 打印件 |
| **三个页面显示乱码**（用户反馈） | 字节对比：产物中「旺财发票打印助手」为双重 UTF-8 编码 | `build.pl` 误用 `use utf8` 与 `:raw` 字节读写混用导致；已移除 `use utf8`，并把编码校验加入门禁（每版本 +2 项） |
| **费用报销单下拉样式难看**（用户反馈） | 视觉检查：`.actions` 内的 select 未套用样式，显示浏览器原生外观 | 新增 `.actions select` 微信风格（白底/细边框/5px 圆角/右侧 SVG 箭头/聚焦绿色），并为排序与报销单下拉加文字标签 |
| **发票在单元格中居中且很小**（用户反馈） | 用户截图 / 日志 | 新增自动裁边：检测发票内容框并放大填满单元格（见 §2.1） |
| 自动裁边单测 2 项失败（内容框填满宽度、k>1） | `test/run_unit.js` 39 项中 2 项失败 | 经核算为测试期望错误：等比缩放下宽高比不同时不可能两向同时填满；该场景内容框本就大于单元格故 k<1。改为校验「填满受限制方向且不溢出」与「相对不裁边明显放大」 |
| **标准版自动裁边勾选后发票仍居中很小**（用户截图反馈） | 用户截图：勾选自动裁边但填充率仅约 43% | 根因：pdf.js 离屏 canvas + Blob worker 在 `file://` 下静默失败，检测返回 null 退化整页。改为纯 pdf-lib 解析内容流坐标（`src/core/pdfbox.js`），端到端填充率 43%→95%、放大 2.19× |
| **自动裁边未下放 Lite**（用户要求） | 需求反馈 | 检测链路改为仅依赖 pdf-lib（三版共有）；Lite 移除开关隐藏逻辑并加入 `pdfbox.js`/`contentbox.js`，三版自动裁边均可用 |
| **真实滴滴发票检测框撑满整页、裁边仍不生效**（用户提供 2 份 PDF 复现） | 用 `滴滴电子发票A/B.pdf` 实测，box=`{w:1,h:1}` | 内容流开头整页 clip 路径 `m l h W n` 被误计入内容。改为路径状态机（仅填充/描边路径计入，clip/`n` 丢弃）+ CTM 坐标变换；两份真实发票填充率 47%→95%，已纳入回归样本 |
| **「自动裁边」与「放大/缩小填满」耦合在一个开关**（用户设计意见） | 需求反馈 | 拆为两个独立控制：自动裁边开关（去空白）+ 填充方式下拉（`contain`/`cover`/`shrink`）；`crop.js` placement 增加 fitMode 三模式、均不裁切内容，`app.js`/`pdfengine.js`/`shell.html` 同步 |
| **导入多文件后拼版设置/按钮被推到下方**（用户反馈） | 用户截图 + IDE 内置浏览器实测 | 原单列纵向堆叠，导入区把设置区往下挤。改为桌面两栏布局（`src/ui/style.css`：左导入 / 右设置+预览，≤900px 回退单列，文件列表限高内部滚动）。实测注入 100 个文件后左栏高度 265→767px，而「生成预览」按钮 y 坐标 666.7px 完全不变（位移 0px） |
| **顶部绿色底色与主按钮撞色、过于突兀**（用户反馈） | 用户反馈 + 浏览器截图 | 顶部由整片微信绿渐变换为浅色卡片（`src/ui/style.css` header），绿色仅保留在顶部 3px 细线、kicker 标签、外发计数等强调处，主按钮成为主要绿色焦点，不再撞色 |
| **版本号需带日期**（用户要求） | 需求反馈 | `build.pl` 的 `$VER` 由 `v1.0` 改为 `.yyyy.mmdd` 形式（当前 `v1.0.2026.1223`），四档 title/kicker/footer 与 README / landing / 验收报告同步 |
| **多 PDF / 多页合并只有第一页 A4 有内容，后续页空白**（朋友实测，三档均复现） | 6 页 2×2 实测：旧版第 5 格 `y=-365.43`，被画到页面外 | `src/core/layout.js` 的全局行号改为按每张目标纸取模 `r = floor(i/cols) % rows`；补单元与真实 pdf-lib 集成回归，确认第二张复用第一张格位，三档重建通过 |
| **费用分类仅支持火车票/打车**（用户反馈：加油、通讯、购物等常见票无法归类） | 用户实测 + 源码核对：旧版只有 `isTrain`/`isRide`，其余全落「其他」 | `src/p1/extract.js` 新增统一 `category`/`categoryOf()`/`categoryLabel()`：按火车票→打车→加油→通讯→住宿→购物→餐饮→其他顺序归类，购买方名称不参与判定；界面标签、CSV、Excel 三表、差旅报销单同步；补单元与集成回归 |
| **加油扫描票与机票电子普票识别不出关键字段**（用户提供两份 PDF 实测） | 加油票文本层乱码且三金额并列，旧版取税前 `185.84`；机票为「标签集中、值集中」版式，旧版销方/购买方/日期为空 | `extract.js` 增加金额回退（优先合计、否则取所有 ¥ 金额最大值）、松散日期与分组标签公司名回退；新增机票类别 `交通-飞机`；文件名兜底提取发票代码/号码与类别（`applyFilenameHints`）；两份真实票本地复验：加油票 `¥210.00 / 2022-02-21 / 59931840 / 031002100711 / 交通-加油`，机票 `¥1217.00 / 2026-11-27 / 销方畅博电子 / 购买方上海华程西南国际旅行社 / 交通-飞机`。真实发票不入库 |
| **电子发票规范覆盖不足**（用户要求收集国内常见规范并提升识别） | 官方公告（税务总局 2024 年第 11 号、民航 2024 年第 9 号、北京税务 PDF/OFD/XML 解读）+ 源码核对：旧版缺少通行费/货运/医疗/机动车/建筑/不动产/农产品等分类，XML 不兼容命名空间前缀，航空行程单专属字段未抽取 | `extract.js` 扩展字段正则与分类规则；`formats.js` 按 `localName` 兼容 `<d:发票号码>` 并补齐税额/项目/备注/开票人/航空字段；`reimburse.js` 交通费纳入通行费与货运；单元 163/163、集成 38/38、门禁 80/80、E2E 33/33 全通过。OFD 与纯图片扫描票的进一步覆盖见 Ultra 档位与 §4 |
| **OFD 与纯图片扫描票无法覆盖**（用户要求评估 OCR/OFD 成本后决策） | 成本评估：OFD 字段识别体积很小；OCR 是中英双 core + 语言包的大头，默认 CDN 会破坏 `connect-src 'none'` | 新增独立 Ultra 档位：主 HTML 仅 0.72MiB（pdf.js 按需从包内注入），OCR/OFD 放本地 `.wcfpack`（7.12MB，v2 gzip）；OFD 字段识别 + 图片兜底 OCR，OCR 不写缓存、不联网；不提供 OFD 用户可见打印拼版。浏览器 E2E 已上传资源包并完成图片与扫描 PDF OCR，识别文本与 OCR 标记均正确，见 §1/§4 |
| **顶部标签文字冗余、排版两列过高、预览不在首屏**（用户反馈） | 用户截图 + 浏览器实测 | `shell.html` kicker 精简为仅版本类型（如「Standard 标准版」）；`style.css` 排版区由 2 列改 3 列（≤900px 回退 2 列、≤760px 单列），设置区高度约 670→460px，预览区进入首屏；iframe 高度 480→520px。浏览器截图确认三列与首屏预览 |
| **预览区需显式打印/设置入口**（用户要求） | 用户截图 + 浏览器实测 | `shell.html` 预览头部新增「打印」「打印设置」按钮 + 绿色推荐设置条（页眉页脚关闭 / 缩放实际大小 100%），`app.js` 绑定：打印复用拼版结果、打印设置切换提示条。CDP 实测两按钮在可访问树中、点击后提示条由 hidden 变可见。注：iframe 内为浏览器原生 PDF 查看器，其工具栏与打印对话框默认值由浏览器控制，网页无法强制，故以应用内显式提示呈现 |
| **隐私条两个计数样式不一致、自检入口不明显**（用户截图反馈） | 用户截图 + 浏览器 CDP 计算样式实测 | `shell.html` 给「票据落盘写入」数字加 `ok-num`，`privacy.js` 渲染时按零/非零同步 `ok-num`/`bad-num`；「隐私自检」由链接改为 `.pill-btn` 胶囊按钮（绿边白底绿字）。CDP 实测两数字计算样式完全一致（rgb(7,193,96)/15px/600），自检按钮为 1px 绿边 + 999px 圆角 + pointer |
| **FR-10 复制副本功能整体移除**（用户决策：与「一式两份/多份」重叠，无需保留） | 需求反馈 | 删除 `src/p1/copy.js`、`build.pl` 中 Standard/Pro 两处「复制选中票副本」按钮与模块引用、`app.js` 的 btn-copy 绑定、单测 2 项断言；grep 确认三档产物与源码零残留。Standard/Pro 体积各减约 2.2KB；同票多份需求由「一式两份」勾选承担 |
| **排序改为下拉即触发**（用户要求去掉独立按钮） | 用户反馈 + 浏览器实测 | `build.pl` 删除 Standard/Pro 的「排序」按钮，`app.js` 把 btn-sort click 绑定改为 `sort-key` change 事件（选择即排序并重算查重、刷新列表）。浏览器实测：可访问树无排序按钮、下拉选「按金额」change 触发无报错 |
| **「缩放」输入框移除、界面简化**（用户要求） | 用户反馈 + 浏览器截图 | `shell.html` 删除「缩放」输入框、`app.js` 的 collectOpts 不再读取 scale；留白比例走 `layout.js` 内置默认（4 合 1 → 0.90、其余 → 0.95），「填充方式」三选成为唯一缩放控制。浏览器截图确认设置区简化为 7 字段三列、按钮区上移 |
| **生成预览前无法预知将产生多少张 A4**（用户要求） | 用户反馈 + 浏览器端到端实测 | 新增实时估算：`layout.js` 纯函数 `estimateSheets`（页数÷每版格数向上取整、一式两份翻倍）+ 单测 5 项；`app.js` 的 `updateEstimate` 汇总页数（PDF 按提取页数、图片每张 1 页、OFD/XML 不参与拼版），在版面/行列/一式两份变化与文件增删时实时显示于按钮行。浏览器端到端：页面内生成 9 页 PDF 拖放导入 → 2合1「预计 5 张」→ 4合1「预计 3 张」→ 勾一式两份 18 页 4合1「预计 5 张」→ 6合1「预计 3 张」→ 2合1「预计 9 张」，全部正确 |
| **切换纸张后估算文案仍显示旧纸张**（用户截图反馈） | 用户截图 + 浏览器端到端实测 | `app.js` bindPreset 新增 `$('paper')` 的 change → `updateEstimate` 绑定，纸张切换即重算并刷新文案。浏览器实测：9 页 PDF 导入 → 「预计 5 张 A4」→ 切 A5「预计 5 张 A5」→ 切回 A4「预计 5 张 A4」，文案即时联动正确 |
| **滴滴打车发票被误识别为火车票**（用户提供 2 份滴滴发票反馈：火车票有独立模板，打车发票不应归入其类别） | 用 pdf.js 解码用户真实发票文本层复现：标题「旅客运输服务」命中旧宽泛正则 `/铁路电子客票\|火车票\|乘车人\|车次\|旅客运输/` 的 `旅客运输` | `extract.js` 火车票只认铁路模板强特征（铁路电子客票/中国铁路/铁路旅客/检票口/火车票/车次），删除 `旅客运输`、`乘车人` 泛词；新增 `isRide` 打车识别（滴滴/出租车/网约车/交通运输服务/出行人）。列表新增绿色「打车」标签（`.pill.ride`），Excel 明细类型「打车发票」、分类汇总独立「交通-打车」，CSV 类别列同步。真实两份发票实测：isTrain=false、isRide=true |
| **滴滴发票金额/日期提取失败**（修复误判时发现） | Node 端 pdf.js 解码真实发票文本：金额为 null | 数电票文本层中文逐字加空格（「价 税 合 计（小 写）20.70」）导致全部中文关键字正则失效。`extract.js` 解析前压缩 CJK/CJK标点之间的空格（`stripCjkSpaces`，数字与拉丁旁空格保留），金额窗口 8→12。实测两份真实发票：金额 20.70/52.48、号码 20 位、日期 2026-12-15 全部正确提取 |
| **生成报销单必崩：`WinAnsi cannot encode "费"`**（用户浏览器控制台报错） | 用户页面错误日志 + 代码审查：`reimburse.js` 用 Helvetica `drawText` 画中文标题/标签，pdf-lib 内置字体 WinAnsi 编码不含中文，直接抛异常 | `reimburse.js` 改为 canvas 渲染表单（系统字体正常中文）→ PNG 嵌入 PDF 页面；无 canvas 环境（Node 测试）走 ASCII 安全兜底，逐条判断可编码，绝不触发 WinAnsi 异常。交通费口径同步修正：含火车票+打车发票（原只算火车票）。浏览器实测点击「生成报销单」：PDF 生成并进入预览，控制台零错误 |
| **三档版本限制差异化：单文件大小 + 单批数量**（用户决策：Lite 2MB/20份、Standard 10MB/100份、Pro 25MB/300份） | 需求反馈 + 方案确认 | `build.pl` 每档新增 `limits` 配置并以 `window.__WCF_LIMITS__` 注入（`util.js` 读取，未注入时兜底 20MB/300）；`importer.js` 单文件/单批提示文案动态化（单文件超限仅拒绝该文件、单批超限截断并提示「单批 ≤N 个」）；导入区提示改为占位符 `__WCF_MAXMB__`/`__WCF_MAXFILES__` 按档填充。单测 7 项（边界放行/超限拒绝/文案/假 DOM 批量截断）+ 门禁每版本 1 项注入校验。浏览器实测 Lite：`WCF.LIMITS={2MB,20}`、提示「单个 ≤2MB · 单批 ≤20 个」、超限文件返回「单个文件超过 2MB 上限」 |
| **文件列表增加单行删除**（用户要求：无需多选，单行即可；删除重复票之一后另一份不应再标重复） | 用户反馈 + 浏览器端到端实测 | `app.js` `renderList` 每行加「✕」删除按钮（`data-uid`），`#file-list` 事件委托 → `removeFile`：移除该文件、作废旧拼版结果（`mergedBytes=null`）、重算查重、刷新列表/计数/估算并提示「已删除 X，剩余 N 个文件」；`style.css` 新增 `.row-del`（圆形幽灵按钮，悬停变红）。浏览器实测：导入两份相同 PDF（第二份标「重复」）→ 删除第一行 → 剩 1 行、「重复」标签自动消失、计数 1、状态提示正确，截图确认按钮样式协调 |
| **纯图片批次无法拼版**（整理 landing page 截图时发现） | 浏览器实测：只导入 3 张 PNG 点「生成预览」→ 提示「没有可拼版的 PDF」 | `app.js` `build()` 中图片转 PDF（`imagesToPdf`）被放在空 PDF 检查**之后**，纯图片批次永远到不了转换步骤。修正顺序：图片转 PDF 前置到检查之前，转换失败单独报错不阻断。实测 3 张纯图片 → 「拼版完成」正常出预览；全部测试与门禁重跑通过 |
| **产品 landing page**（用户要求：展示三版本差异表 + 授权定价；二轮反馈：定价需符合国情、截图须用其提供的真实滴滴发票脱敏打码；三轮：补充卖点条/发票类型云、整合 FAQ、接入爱发电店铺） | 用户需求 + 多轮反馈 | 新增 `docs/landing/index.html`（单页、内联 CSS、无外部资源）：产品简介与隐私卖点、真实产品截图 ×2（`docs/landing/assets/`）、功能卡片、**三版本能力对比表**（含单文件/单批限制与 16 项能力）、定价区、MIT 开源与付费授权关系说明、常见问题区。**截图脱敏方案**：页内用 pdf.js 渲染用户真实滴滴发票 A/B，按文本层定位敏感字段（出行人姓名、身份证号、企业名与信用代码、出行地址、开票人姓名）并以 BFS 连通扩散覆盖拆分段落，深灰块打码后导出 PNG 入应用截图——主界面截图展示真实发票的「打车」识别标签与金额提取（¥20.70/¥52.48），预览截图展示脱敏票面 2 合 1 拼版。**定价（轻量方案，用户确认）**：个人 Lite 免费 / Standard ¥29 / Pro ¥49 买断；企业按主体 ¥99 / ¥199 / ¥299；全家桶个人 ¥59 省 ¥19、企业 ¥399 省 ¥198；全部价格文案经一致性核对（修正一处节省金额计算错误）。**多轮增补**：三栏卖点条（图标+绿色高亮数字：省纸 90%/提效 10 倍/环保 4 公斤氧气）、「支持的电子发票与文件格式」卡片（9 类发票类型标签云 + 可拼版/仅入账/打印范围明细，整合原重复 FAQ 条目）、四步购买流程、FAQ 购买收货说明。**店铺接入**：4 处购买按钮/链接已替换为用户爱发电商品（ifdian.net/item/027e4bf2faa3…），店铺档位价格与页面定价逐项核对一致（¥99/¥199/¥299/¥29/¥49/¥59）。IDE 浏览器逐屏截图核验渲染无误，临时脱敏数据与截图专用 HTML 用后即删 |
| **企业授权证书生成器**（用户开工：企业订单半自动出证，替代「1 个工作日人工」） | 用户需求 | 新增 `docs/tools/license-cert.html`（单文件 539KB、pdf-lib 内联、本地打开零联网，与产品同隐私哲学）：表单录入企业全称/信用代码/档位/编号/日期 → canvas 实时渲染 A4 横版证书（绿色双线边框、授权主体与信用代码、档位绿色高亮、已授权徽章、签章处留白）→ 生成并下载证书 PDF（canvas→PNG→pdf-lib 嵌入，规避 WinAnsi 中文问题）；证书编号自动生成（WCF-{档位}-{日期}-{随机}），一键复制授权信息文本粘贴到爱发电发货/留言。CDP 实测：PDF 1 页 841.9×595.3pt、126KB、字段联动正确；版式两处压框瑕疵已修正 |
| **Ultra 导入图片识别报错**（用户手动实测：`importScripts` 加载 `blob:null/...` 失败） | 用户截图 + Edge E2E 复现：Tesseract worker/core 在 `file://` opaque origin 下二次 Blob 加载失败；修复后又因 tesseract.js 5.1.1 `initialize()` 误把语言对象的二进制 `data` 当语言名，Worker 打印 `Error opening data file ./31,139,...` 并卡住 | `src/p1/ocr.js`：core wrapper 内嵌到 Worker 脚本顶部并暴露全局 `TesseractCore`，`workerBlobURL:false`，运行时把 Worker 初始化语言名映射由 `data` 改为 `code`；补 `PSM 6` 与保留词间空格。E2E 直接识别输出 `INVOICE 123.45`，导入后文件列表出现 OCR 标记且错误列表无 OCR 错误 |
| **Ultra 看不到标准版/Pro 版里的财务交付面板**（用户反馈） | Ultra `extra_html` 只有 OCR 面板，缺少 `#btn-csv` / `#btn-excel` 等财务交付控件 | `build.pl` 的 Ultra `extra_html` 补齐「财务交付（Ultra）」整块（CSV、财务三表 Excel、排序、报销单模板与生成按钮），OCR 面板保留；E2E 断言 `ultra finance panel present` 通过 |
| **浏览器自动化环境不可用**（IDE 内置浏览器不支持 `file://`，本机未安装 Playwright CLI/浏览器） | IDE 浏览器与 CDP 限制；E2E 原脚本依赖全局 `playwright-core` | 在忽略目录 `.build/tools` 安装 `playwright-core@0.1.27`，`test/run_e2e.js` 自动从该目录加载模块并驱动系统 Edge `C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe`；四档 `file://` 页面均可真实交互，E2E 33/33 通过 |
| **非发票文件无提示、被当作空字段发票入账**（用户提问：能否识别非发票） | 代码审查：`importer.js` 只校验扩展名/大小；`extract.js` 对任意文本都返回字段结构，Ultra 仅做 OCR 不做票据判定 | 新增 `WCF.Extract.assess(rec, text, name)`：基于票据标题、发票号码/代码、价税合计、开票日期、销购方、统一社会信用代码、结构化票据等强特征给出 `invoice / suspect / unknown` 判定；文件名仅作弱线索、身份证号不误算信用代码。命中 0 项强特征时标「疑似非发票」并在错误区提示，**不阻断导入**，文件仍保留可手动删除或继续拼版导出；Lite 无识别能力不启用。单测 9 项 + Ultra E2E（导入 MEETING MINUTES 图片）验证标记与保留行为 |

| **首屏顶部隐私条单独占一行、版面过低**（用户截图反馈：红框内「外发请求 0 / 票据落盘写入 0 / 隐私自检」占高） | 1280px 实测 header 191.2px、两栏起点 219.2px | `shell.html` 将隐私条并入标题行右侧（`.head-row` flex 两端对齐），kicker 与 h1 同行、tagline 下移一行，去掉隐私条分隔线与上边距；`style.css` 窄屏（≤760px）自动换行不遮挡。实测 1280px header 82.8px（省 108px / 56.6%）、两栏起点 110.8px，隐私自检入口与零外发计数仍常驻可见。随后按用户意见将版本标签移到主标题之后并缩小（11px 浅绿描边、标题 18px），保持标题为主视觉焦点；顶部 tagline 同步扩充为真实支持的票种并明确「批量合并 A4 打印」，Excel 按钮校正为「财务四表 Excel」 |

| **类别按销方公司名判定、未按开票品名/项目名称**（用户反馈：餐饮公司开票可能是酒水饮料、百货公司开票可能是办公采购） | 代码审查 + 复现：`classify()` 把 seller 拼到待匹配文本最前，规则含「餐饮/酒店/医院/百货/超市」等公司行业词；`parseText()` 不抽取项目名称 | 改为双分类口径：① **报税用途**按《商品和服务税收分类编码》六大类 + 2026「生产生活服务」合并细分（财政部 税务总局公告 2026 年第 9 号）；② **报销用途**按费用科目精细化至 34 类（新增酒水饮料、快递物流、会议展览、技术服务、咨询鉴证、租赁费、水电物业、停车维保、职工福利等）。判据优先级：票面项目名称 `*简称*具体品名` → 票面正文（剔除销方/购买方）→ 销方名仅强绑定兜底；修复 seller 正则吞并后续品名的 bug。CSV/Excel 增加项目名称、税收分类、报销类别列，Excel 增加「报税分类汇总」表（四表），报销单交通费口径同步纳入公交客运。复现用例：餐饮公司开酒水→酒水饮料/货物-食品饮料烟酒、百货公司开办公采购→办公采购/货物、酒店开餐饮→餐饮费/销售服务-生产生活服务-餐饮住宿服务 |

| **首屏缺少操作顺序引导**（用户截图反馈：希望像 3 步一样标明先干嘛后干嘛） | 需求反馈 + 方案 A 确认 | 就地编号不增加顶部横条：左栏「① 选择发票」、右栏「② 拼版设置」、主按钮「③ 生成预览」；`app.js` 的 `updateStep()` 在导入文件后把 ① 变绿勾、生成预览后把 ③ 变绿勾，设置/文件变化作废预览时复位 ③；状态文案同步提示「下一步点③」与「可下载 PDF / 直接打印」。实测 header 仍 82.8px、主按钮 y 坐标不变（421.95px），两栏标题顶部对齐 |
| **步骤 3 塞进绿色主按钮不好看、漏掉排序/财务交付/Ultra OCR 前置**（用户截图反馈） | 用户复核 + 方案确认 | 主按钮恢复纯「生成预览」，③ 改为按钮行上方轻量小标题「③ 生成预览与打印」；`build.pl` 按档注入 `steps` 与占位符实现**分版本步骤**：Lite 1 选择发票→2 拼版设置→3 生成预览与打印；Standard/Pro 1 选择发票（列表头内置排序）→2 拼版设置→3 生成预览与打印→4 财务交付；Ultra 1 加载本地 OCR 资源包（可选前置，卡片从页面底部前移到左栏顶部）→2 选择发票（含排序）→3 拼版设置→4 生成预览与打印→5 财务交付。`updateStep(id, done)` 按 `data-step` 恢复编号并在导入/预览/导出/OCR 包加载后变绿勾；顺手修正 Ultra 财务说明「Excel 三表」→「财务四表 Excel」。四档实测编号与完成态联动正确，E2E 33/33 通过 |

| **未导入发票时仍可点击下载/导出/打印**（用户截图反馈：空列表点 CSV/Excel/报销单仍可操作） | 浏览器实测 + 代码审查：`btn-csv`/`btn-excel` 无空列表判断，会导出空台账；`btn-reimburse` 仅点击后才提示「请先导入发票文件」 | `app.js` 新增 `syncActionButtons()`，随 `renderList()` 同步禁用 `btn-preview`/`btn-download`/`btn-print`/`btn-preview-print`/`btn-csv`/`btn-excel`/`btn-reimburse` 并给出 title 提示；CSV/Excel 另加空列表防御。四档实测：空列表全禁用、导入后全启用、清空后重新全禁用；E2E 新增 5 项断言（33/33） |

| **拼版设置 3 列改为 4 列**（用户要求：所有版本统一优化） | 用户截图反馈 + 四档实测 | `style.css` 的 `.grid` 由 `repeat(3,1fr)` 改为 `repeat(4,1fr)`，8 个字段排成 2 行（原 3 行），右栏整体更紧凑；补 `min-width:0;width:100%` 修复「方向」下拉撑出卡片右边界（首次 4 列实测 `overflow=true`），并精简「填充方式」选项文案避免省略号。四档 1280px 均 4 列 2 行、零溢出；≤900px 保持 2 列、≤760px 保持 1 列，420px 窄屏零溢出 |

| **新增的③④⑤步骤标题与①②样式不统一**（用户截图反馈：所有版本所有页面按同一规范处理） | 浏览器计算样式核对：原 ③ 为 13px 小标题、④ 为 14px 绿色 h4、① 为 16px 黑字 + 3px 绿竖条 | 全部步骤标题统一为 `<h3 class="step">` + `.step-no`：16px / 600 / `#191919` / 左 3px 绿竖条 / 左内边距 10px / 圆形数字徽章；`style.css` 收敛 `.step` 样式作用域，`.xpanel h3.step` 顶部边距归零。四档所有步骤标题计算样式逐项一致（Ultra OCR 前置标题仅卡片内底部边距 8px），截图复核整齐 |

| **点击「隐私自检」后内容显示在页面最底部、首屏看不到**（用户截图反馈：像假按钮） | 浏览器实测：`#panel-selfcheck` 原位于 footer 前，页面滚到底才可见 | `shell.html` 将自检面板移到 header 正下方（两栏之上），面板右上增加「收起」按钮；`app.js` 点击后 `scrollIntoView` 自动滚到面板顶部。实测从页面底部点击后 `panelTop=0`、完整隐私矩阵立即可见，点击「收起」正常关闭 |

| **默认选项调整**（用户要求：所有版本默认勾选裁剪线、编号） | 需求反馈 | `shell.html` 的 `#cropLines`、`#numbering` 均加 `checked`，四档统一生效 |

| **第三轮性能审查：每份 PDF 被重复解析 3 次、pdf-lib 频繁让出事件循环、输出对象流压缩耗时**（朋友反馈「至少 1 倍性能提升」） | 20 份真实滴滴发票基线：提取+裁边 296ms、拼版 400ms、合计 696ms | ① `src/core/pdftext.js` 新增 `load()` / `inspectDoc()` / `countPagesDoc()`，`app.js` 导入时每份 PDF 仅解析一次并把 `f.pdfDoc` 传给文本提取、裁边检测（`ContentBox.detectAllFromDoc`）与 `PdfEngine.merge`；② 所有 `PDFDocument.load` 与 `save` 设 `objectsPerTick:1000`（默认 50 每对象让出一次事件循环，浏览器 setTimeout 最小 4ms）；③ `PdfEngine.merge` 的 `save()` 用 `useObjectStreams:false` 省去对象流压缩（代价约 3.9% 体积，渲染等价）；④ `PdfBox.contentText()` 缓存页面内容流解码结果；⑤ PDF 识别并发、OCR/图片/OFD 保持串行。3 轮同环境对比：提取+裁边 296→180ms（1.64×）、拼版 400→107ms（3.74×）、**总计 696→287ms（2.43×）**；单测 168/168、集成 41/41、门禁 80/80、E2E 33/33 通过 |

| **「交通运输服务」行业大类导致公交/货运/航空误判打车**（第三轮 bug 1） | 代码审查 + 5 项单元回归 | `extract.js` 与 `formats.js` 的 `isRide` 收紧为打车专属强特征（滴滴/出租车/网约车/出行人/打车/代驾），不再用「交通运输服务/旅客运输服务」行业词 |
| **Ultra 重新加载 OCR 包后 pdf.js worker 仍指向已撤销的旧 Blob URL**（第三轮 bug 2） | 代码审查 | `src/p1/ocr.js` `ensurePdfJs()` 在 `pdfjsLib` 已存在但 `pdfWorkerUrl` 为空时重新 `configurePdfWorker()` |
| **OCR 未就绪的图片被误标「疑似非发票」**（第三轮 bug 3） | 代码审查 | `app.js` 对未加载 OCR 包的图片设置 `f.skipAssess = true`，`assessBatch()` 跳过判定 |
| **异常边距/间隙导致负单元格尺寸与 NaN 坐标、整页空白**（第三轮 bug 4） | 代码审查 + 单测回归 | `src/core/layout.js` 将 `availW/availH` 夹到 `Math.max(1, ...)` |
| **导入队列内批量上限竞态**（第三轮 bug 5） | 代码审查 | `handleFiles()` 在串行处理前再次校验 `files.length >= WCF.LIMITS.maxFiles` |
| **状态文案硬编码「③ 生成预览」与 Ultra 分档步骤号不符**（第三轮 bug 6） | 代码审查 | 改为从 `#step-preview` 的 `data-step` 动态读取步骤号 |
| **Excel 注释仍写「财务三表」**（第三轮 bug 7） | 代码审查 | 修正为「财务四表」，与四表导出一致 |
| **空列表时仍可点击下载/导出/打印**（第三轮 bug 8，用户截图反馈） | `app.js` + E2E | `syncActionButtons()` 随 `renderList()` 禁用所有依赖文件的按钮并加 title；CSV/Excel 增加空列表防御；E2E 新增 5 项断言 |

| **四档 HTML 页脚缺少产品官网入口、反馈渠道与版本价格，版本号位置偏低**（用户要求：官方链接文字仅保留「官方网站」且颜色不要过于鲜艳；补充客服微信；页脚合并为单行；版本名后括号内标注个人与企业价格；页脚版本号移至顶部版本标签处） | 用户需求 + 产物实测 | `shell.html` 顶部版本标签改为 `__WCF_EDITION__ · __WCF_VERSION__`（如 `Pro 完整版 · v1.0.2026.1222`），页脚移除版本号并统一为单行：`… · __WCF_EDITION__（__WCF_PRICE__） · 单文件 / 零外发 / MIT · <a href="https://wangcai-fapiao-batch-print.cuiwenyuan.cn" target="_blank" rel="noopener noreferrer">官方网站</a> · 客服微信：cuiwenyuan1024`（无 `<br>`）；`build.pl` 各档新增 `price` 并注入 `__WCF_PRICE__`（Lite 个人 ¥1 限时/企业 ¥99、Standard ¥29/¥199、Pro ¥49/¥299、Ultra 个人/企业咨询购买，与落地页定价一致）；`style.css` 页脚链接由高饱和微信绿改为低饱和灰 `var(--muted)`，悬停仅加下划线；CSP 不变（普通超链接不自动发起请求）；`verify_build.py` 外部 URL 白名单收敛到该官方链接，并校验每档页脚链接、`target="_blank"`、反馈微信、括号价格与顶部版本标签（84 项，含 `__WCF_PRICE__` 占位符残留检查）。四档重建、门禁 84/84、单测 168/168、集成 41/41、E2E 33/33 全通过 |

| **选择文件夹时混入的其他图片/PDF（非发票）被一并导入，只能逐个删除**（用户反馈） | 代码审查：`importer.js` 按扩展名接收文件夹内全部文件；`assessBatch()` 仅标「疑似非发票」并保留；列表头只有「清空」，无批量清理入口 | `app.js`：① `renderList()` 统计 `f.suspect`，列表头新增 `#btn-clean-suspect`「移除疑似非发票（N）」（仅有疑似时显示），点击 `removeSuspects()` 一次性移除全部疑似文件、作废旧拼版结果、重算查重并清理对应提示；② `assessBatch()` 读取 `#autoFilter`，勾选「导入后自动排除疑似非发票」时在识别完成后直接过滤，把被排除文件名汇总到提示区与状态栏；③ `dropNotice()` 删除文件时同步清理对应提示。`build.pl` 仅给有识别能力的 Standard/Pro/Ultra 注入 `#autoFilter`（Lite 无识别能力不显示）；`style.css` 增加 `.import-opt` 与红色批量移除链接样式。E2E 新增 Standard 非发票 PDF 与 Ultra 非发票图片共 12 项断言，并修正原 `ocr-non-invoice.png` 文件名含 `invoice` 弱线索导致「疑似非发票」断言被前一张图掩盖的问题；门禁新增 `#btn-clean-suspect` 与分档 `#autoFilter` 断言（88→96 项）。无文本层图片/扫描 PDF 在 Standard/Pro 无 OCR 时仍无法判定，属版本能力边界（Ultra 加载资源包后可识别）。四档重建、门禁 96/96、单测 168/168、集成 41/41、E2E 45/45 全通过 |

| **点击「生成报销单」后看不到屏幕变化，财务交付区没有下载 PDF 按钮**（用户反馈；确认方案：就地结果条 + 自动定位，并直接下载仅报销单 PDF） | 代码审查：`app.js` 报销单生成后调用 `showPreview()` 显示在页面上方预览区（当前滚动位置之上），状态文案也在上方；财务区仅有「生成报销单」按钮，无就地结果与下载入口 | ① `build.pl` 财务交付区（Standard/Pro/Ultra）新增 `#btn-reimburse-only`「仅下载报销单 PDF」与就地结果条 `#reimburse-result`（摘要 +「下载合并 PDF」「仅下载报销单」「打印」「查看预览」）；「生成报销单并预览」生成合并包后就地显示摘要（如「已生成合并打印包（费用报销单 + N 份发票）· 大小」）并自动滚动到预览区且高亮 1.8s（`.preview-box.flash`）。② `app.js`：`makeReimburseSheet()` 复用报销单生成；`btn-reimburse-only` 直接生成并下载单页报销单（如 `费用报销单_YYYYMMDD_HHMMSS.pdf`，不含发票）并显示结果条；结果条按钮分别导出合并包 `报销单合并打印_*.pdf`、仅报销单、打印合并包与回到预览；`syncActionButtons()` 空列表同时禁用 `btn-reimburse-only`；模板切换或布局/文件变化通过 `clearReimburseResult()` / `invalidateMerged()` 清理过期结果。③ `style.css` 增加 `.reimburse-result` 结果条与 `.preview-box.flash` 高亮样式，覆盖 `[hidden]` 显式隐藏。E2E 新增 Standard 报销单 11 项断言（仅报销单直接下载文件名与 PDF Blob、结果条摘要/按钮可见性、合并预览可见与高亮、合并包/仅报销单下载文件名与 Blob；下载用捕获 `createObjectURL` 与锚点点击验证，避免无头环境真实下载与关页导航竞态）；门禁新增财务结果条按档存在断言（96→100 项）。四档重建、门禁 100/100、单测 168/168、集成 41/41、E2E 56/56 全通过 |

| **文件夹导入应先按后缀过滤，再判断内容；OCR 版本才检测图片内容**（用户补充逻辑） | 代码审查：`importer.js` 对文件夹内所有文件逐个校验并逐条报错（不支持后缀大量刷屏）；`app.js` 非 OCR 版本图片未显式跳过内容判定，列表仍显示泛化类别 | ① `importer.js` 拆分 `extOf/isAllowedExt`：文件夹入口不支持后缀不逐个报错，按扩展名汇总一条「文件夹中已按后缀过滤 N 个不支持的文件（.txt×1…）」；单文件/拖拽仍逐项提示「不支持的格式：.ext」。② `app.js` 非 OCR 版本图片显式 `imageOnly + skipAssess`，不参与 `assess()` 内容判定，列表显示「图片·未校验」标签并跳过泛化分类；Ultra 加载本地 OCR 资源包后仍对图片/扫描 PDF 做 OCR 内容识别与疑似非发票判定。③ `build.pl` 各档新增 `accept_hint` 并注入导入区格式提示（Lite PDF；Standard 增 OFD/XML/图片；Pro/Ultra 再增 HEIC；Ultra 标注可本地 OCR），`verify_build.py` 逐档校验 `__WCF_ALLOWED_EXTS__`、`accept` 属性与提示文案（门禁 100→104 项）。单测新增 5 项文件夹后缀用例（168→173）；E2E 新增 Standard 真实文件夹上传 4 项断言（txt/xlsx 不入清单且汇总一次、图片保留并标「图片·未校验」、PDF 正常入清单；56→60）。四档重建、门禁 104/104、单测 173/173、集成 41/41、E2E 60/60 全通过 |

| **文件列表最大高度偏低、内部滚动条不明显**（用户截图反馈：希望列表更高，翻页时直接看到；小滚动条出现时更醒目） | 用户截图 + `style.css` 审查：`.file-list` 上限 `min(56vh,520px)`，窄屏 `260px`；默认细灰滚动条在长列表中不显眼 | `style.css`：`.file-list` 最大高度提升到 `min(80vh,800px)`（≤900px 单栏 `min(64vh,480px)`），保留内部滚动兜底但可展示更多行、减少内部滚动需求；新增 `scrollbar-color:var(--brand) var(--brand-soft)` 与 12px 宽 `::-webkit-scrollbar` 绿色滑块/浅绿轨道（悬停加深）让滚动条出现时醒目。`verify_build.py` 每档新增列表高度与滚动条样式断言（104→108 项）；E2E 在 Pro 注入 80 行模拟长列表，实测列表高度 >520px 且达到视口 78% 以上、仍可内部滚动，且计算样式 `scrollbar-color` 为微信绿 `rgb(7, 193, 96)`（60→62 项）。四档重建、门禁 108/108、单测 173/173、集成 41/41、E2E 62/62 全通过 |

| **Ultra 大批量 OCR 报错/卡顿且无法判断识别是否结束**（用户截图反馈：86 个文件长时间显示「正在识别 86 个文件…」、控制台出现 Worker/资源加载红字） | 用户截图 + 代码审查：① 批量识别只设置一次静态「正在识别 N 个文件…」，无逐文件进度与完成态，耗时久时用户分不清是否结束；② `extractFiles` 单个文件若抛异常会中断整批；③ 图片 OCR 无单张超时/失败重建，worker 崩溃后后续全部失败或卡住；④ 极小图标也执行 OCR，浪费耗时并产生警告 | ① 新增 `#extract-progress` 进度条（列表头下方）：显示「正在识别（本地 OCR 较慢，请稍候）」、当前文件名、`x / N`、百分比进度，状态栏同步「正在识别第 x / N 个文件…」；结束后保留 100% 绿色「识别完成 · 共 N 个文件，用时 X.X 秒」，最终状态栏也带「识别完成（用时 X.X 秒）：…」；清空时隐藏。② `extractFiles` 单文件 `try/catch` 记录「识别失败」后继续，每完成一个推进进度条。③ `ocr.js`：`recognizeImageBytes` 增加 45 秒单张超时与失败自动销毁重建 worker 重试一次，worker 脚本 blob URL 缓存避免重建泄漏；`app.js` 对 <32px 极小图片跳过 OCR 直接按无有效文字判定。④ 门禁每档新增进度条断言（124→128）；E2E 新增 3 张图片批量 OCR 验证进行中状态与完成态/用时（75→77）；95 张图片探针实测进度从 1/95 连续推进至 95/95，15.3 秒完成无报错。四档重建、门禁 128/128、单测 178/178、集成 41/41、E2E 77/77 全通过 |
| **清单底部需要汇总总金额**（用户截图箭头反馈） | 用户截图：已导入 3 个文件、2 个含金额（¥52.48、¥20.70），清单底部无合计金额 | `shell.html` 清单区底部新增 `#file-total`；`style.css` 浅绿卡片样式、金额 `b` 用微信深绿加粗；`app.js` `renderList()` 遍历 `record.amount` 求和并统计含金额份数，仅识别版（Standard/Pro/Ultra）且至少 1 份有金额时显示「合计金额 ¥X.XX · N 份含金额 / 共 M 个文件」，清空或移除后自动刷新/隐藏，Lite 无识别金额不显示。`verify_build.py` 每档新增 1 项断言（120→124）；E2E 在 Standard 文件夹导入合成 XML 发票（¥73.18）后校验合计与行内金额求和一致、含金额份数与文件总数正确，清空后隐藏（73→75）。四档重建、门禁 124/124、单测 178/178、集成 41/41、E2E 75/75 全通过 |
| **选择文件夹说明只在首次点击弹出，用户要求每次点击都提示** | 用户反馈：`#btn-pick-folder` 通过 `sessionStorage('wcf.folderGuideSeen')` 记忆，第二次点击直接打开系统选择器，不再说明浏览器 Upload 确认 | `app.js` 移除 `folderGuideSeen` / `markFolderGuideSeen` 与会话记忆，每次点击「选择文件夹」都先展示 `#folder-guide`，点「知道了，选择文件夹」才打开选择器；`verify_build.py` 文件夹说明断言改为校验不存在跳过标记 `folderGuideSeen`（保持 120 项）；E2E 在取消后二次点击验证说明再次出现（72→73）。四档重建、门禁 120/120、单测 178/178、集成 41/41、E2E 73/73 全通过 |
| **Ultra OCR 批量导入界面组件截图仍残留「其他」分类、未被自动排除**（用户截图反馈：勾选自动排除后 menu_c.png 等大量图标仍在清单） | 用户截图 + 代码审查：① `assess()` 开头 `s.trim().length < 8` 直接返回 `unknown`，小图标/空文本 OCR 无法判疑似；② 界面截图含「发票管理」等词时命中「票据标题」强特征但无号码/金额，仍落 `unknown`；③ OCR 串行进行中首次渲染时 `categoryOf(null)` 回退为「其他」，未完成识别的行就显示猜测分类；④ 图片 OCR 抛错时未保留 `source='ocr'`，同样绕过规则并显示「其他」 | ① `extract.js`：OCR 来源空/极短文本且无弱文件名时直接 `suspect`；OCR 须有核心票面证据（发票号码/代码、带标签合计金额、结构化票据，或标题+金额）才可继续判定，仅「发票」字样/信用代码/公司名不再保留；弱文件名线索仍不误杀。② `app.js`：仅评估确认为 `invoice` 的行才显示分类 pill（识别中/未确认/疑似不显示「其他」）；图片 OCR 异常时写入 `source:'ocr'` 记录仍可参与疑似判定。③ 单测新增 2 项（176→178，OCR 仅标题词截图、OCR 极短/空文本）；E2E 新增 Ultra 含「发票管理」字样界面截图自动排除断言（71→72），并用探针复验 4 张组件图 100% 自动排除。四档重建、门禁 120/120、单测 178/178、集成 41/41、E2E 72/72 全通过 |
| **选择文件夹时浏览器弹「Upload N files to this site?」易误解；Ultra 自动排除仍有非发票图片保留并显示项目/分类；清单文件无法点击预览**（用户截图反馈） | 用户截图 + 代码审查：① `webkitdirectory` 选文件夹必触发浏览器安全确认，页面无前置说明；② `assess()` 对 OCR 来源仅凭统一社会信用代码等泛化特征给出 `unknown`，勾选自动排除也不移除，并仍把猜测的项目/分类显示在列表与悬停里；③ 列表行只能删除，图片/PDF 要点开外部软件查看 | ① 每次点击「选择文件夹」都先弹页内说明（`#folder-guide`），说明浏览器随后会询问 Upload、文件只在本机处理不会上传，确认后才打开选择器；② `extract.js` `assess()` 区分强特征（发票标题/号码/代码/合计金额/结构化票据）：OCR 来源（图片、扫描 PDF）无任一强特征且无弱文件名时直接判 `suspect`，自动排除即可过滤；`app.js` 对疑似非发票与 OCR 未确认项隐藏猜测的项目/分类 pill，悬停改为「疑似非发票/未确认」提示；③ `shell.html`/`style.css`/`app.js` 新增 `#lightbox` 遮罩弹层：点击行图片走 blob img、PDF 走 blob iframe（浏览器内置查看器）、HEIC 给出转 PDF 提示，支持关闭按钮、遮罩点击与 Esc，关闭释放 URL；不影响行内删除按钮。`verify_build.py` 每档新增 2 项（112→120），单测新增 3 项评估用例（173→176），E2E 新增文件夹说明弹层、图片/PDF 点击预览与关闭、疑似项隐藏猜测分类（64→71）。四档重建、门禁 120/120、单测 176/176、集成 41/41、E2E 71/71 全通过 |
| **长文件名折成多行、整行不齐，悬停信息缺少全名**（用户截图反馈） | 用户截图 + 代码审查：`renderList()` 直接内联文件名，长中文名折 2~3 行；行 `title` 只有项目名称/税收分类/报销类别 | `app.js` 行结构改为 `.file-main` 包裹 `.file-name` 与标签，`row.title` 首行新增 `文件名：<全名>`；`style.css` `.file-row .file-name` 单行省略（`min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap`），标签与右侧体积/金额 `flex:none;white-space:nowrap` 不换行。`verify_build.py` 每档新增缩略与 tooltip 断言（108→112 项）；E2E 用 45 字长文件名实测 `.file-name` 计算样式为 `ellipsis/nowrap` 且 `scrollWidth > clientWidth`，`row.title` 首行含完整文件名（62→64 项）。四档重建、门禁 112/112、单测 173/173、集成 41/41、E2E 64/64 全通过 |
| **Win7 / WinXP 用户反馈无法使用，旧浏览器打开无提示**（用户反馈 + 兼容性审查 + 要求页面提示） | 代码审查：应用主脚本为 ES2017（`async/await`/`padStart`）+ CSS Grid，Ultra 另需 `DecompressionStream` 与 OCR 包内 pdf.js 3.11（`structuredClone`/`.at()`/`replaceAll`）；WinXP 最高 Chrome 49 / Firefox 52 ESR 无法解析主脚本 | README 新增「运行环境与浏览器兼容性」支持矩阵（Chrome/Edge 98+、Firefox 113+、Safari 16.4+；Win7/8.1 受限支持 Chrome/Edge 109、Firefox 115 ESR；WinXP 与 IE/兼容模式明确不支持）；`shell.html` 在主脚本前新增纯 ES5 独立探测脚本与页顶 `#compat-warning` 横幅：基础能力不足（async/Promise/TextDecoder/padStart/CSS Grid）提示无法运行并给出可用浏览器，仅高级能力不足（`DecompressionStream`/`structuredClone`/`.at`/`replaceAll`）提示基础功能可用但 Ultra OCR/OFD 等不受支持；现代浏览器保持隐藏。门禁新增每档探测脚本断言（84→88 项）；浏览器模拟实测（禁用 `DecompressionStream` → 软提示；禁用 `padStart`/`TextDecoder` → 无法运行提示；现代 Edge → 隐藏）。四档重建、门禁 88/88、单测 168/168、集成 41/41、E2E 33/33 全通过 |
| **Ultra 步骤 1「加载本地 OCR 资源包」标题被包在绿色框内，与步骤 2 标题风格不一致；「生成预览与打印」上方缺少功能区横线**（用户截图箭头反馈） | 用户双箭头截图：① `.ocr-prep` 绿色框内嵌 `<h3 class="step ocr-prep-head">`，标题与步骤 2「选择发票」的框外标题视觉不统一；② `#step-preview` 紧接复选组 `.checks`，与上方拼版设置区无分隔线 | `build.pl` `$pre_html`：`<h3 class="step" id="step-ocr" data-step="…"><span class="step-no">1</span>加载本地 OCR 资源包<span class="pill cat">可选前置</span></h3>` 移到绿色框外，与 `#step-import` 标题同规格，`.ocr-prep` 框内仅保留加载按钮、状态与说明；`step-ocr` 完成态 `updateStep` 仍作用于该标题。`shell.html` 在 `#step-preview` 前新增 `<div class="step-sep">`，`style.css` 新增 `.step-sep{margin:16px 0 14px;border-top:1px solid var(--line);height:0}`（与 `.xpanel` 横线一致），删除已无用的 `.ocr-prep-head` 并把 `.ocr-prep .actions` 顶部外边距归零。`verify_build.py` 每档新增 2 项断言（步骤 1 标题位于绿色框外、`#step-preview` 上方存在分割线；128→136）；截图核对 Ultra 与 Lite 页面布局正常。四档重建、门禁 136/136、单测 178/178、集成 41/41、E2E 77/77 全通过 |
| **选择文件夹说明中浏览器英文提示缺少中文解释、未突出「选择存放发票的文件夹」；报销单生成后提示已定位预览但页面未真正停在预览区**（用户截图反馈） | 用户截图：① 说明弹层只写英文 `Upload N files to this site?`，未给中文对照；「建议只选择存放发票的子文件夹」与普通说明同色同字重，不够醒目；② 报销单合并包把发票排在报销单之前（预览第 1 页先看到发票），且 `focusPreview` 仅调用一次平滑 `scrollIntoView`，预览 iframe 加载重排后可能未停在预览区 | ① `shell.html` 弹层文案补充中文翻译「（中文：上传 N 个文件到此网站？）」与「请点击弹窗里的 Upload（上传）继续」；「请选择存放发票的文件夹」单独成段并加 `modal-emph` 类；`style.css` 新增 `.modal-text.modal-emph{color:var(--ink);font-weight:600}` 加粗强调。② `app.js` 报销单合并包改为 `[{ bytes: sheet.bytes, name: sheet.templateName }].concat(docs)`，报销单排在首页；`focusPreview` 拆出 `scrollToPreviewBox()` 使用 `behavior:'auto'` 立即定位，并在 `requestAnimationFrame` 与 260ms 后再校正一次，保证 iframe 加载/重排后仍停在预览区。`verify_build.py` 扩展文件夹说明断言并每档新增报销单置首与滚动校正断言（136→140）；E2E 报销单预览断言增加「在视口内」校验（保持 77 项）。四档重建、门禁 140/140、单测 178/178、集成 41/41、E2E 77/77 全通过 |
| **不同版本的单文件大小上限差异过大且超出电子发票实际体积（2/10/25/50MB）**（用户决策：收敛为 2/5/8/10MB，单批份数维持 20/100/300/500） | 用户分析：数电票 PDF 多为几十~几百 KB，扫描件/手机照片约 1~3MB，25MB/50MB 单文件上限脱离实际且放大理论内存峰值（原上限组合最坏 25GB） | ① `build.pl` 四档 `limits.mb` 调整为 Lite 2、Standard 5、Pro 8、Ultra 10（`files` 保持 20/100/300/500），导入提示自动注入「单个 ≤5MB · 单批 ≤100 个」等分档文案；`src/core/util.js` 未注入默认值同步为 10MB/500；`test/verify_build.py` `EDITION_LIMITS` 与 `test/run_unit.js` 边界用例改为 Pro 8MB。② landing 三个 HTML（`docs/landing/index.html` 四档对比表与卡片；`index-b.html`、`index-c.html` 三档对比表与卡片）同步为 2/5/8/10 MB 与 20/100/300/500 份。③ `README.md`、`docs/PRD.md/html`、`docs/DEV_PLAN.md/html`、`docs/VERIFY_REPORT.md` 与私有库副本同步。四档重建、门禁 140/140、单测 178/178、集成 41/41、E2E 77/77 全通过 |
| **使用当天日期作为版本号并同步更新 landing page**（用户要求：发布 4 个版本并更新 landing page） | 日期更新 | `build.pl` `$VER` 由 `v1.0.2026.1222` 更新为 `v1.0.2026.1223`（2026-12-23）；四档重建 title/kicker/WCF.VERSION 均为新版本；landing page 三份 HTML（`docs/landing/index.html`、`index-b.html`、`index-c.html`）顶部 badge 与 footer 版本号同步更新为 `v1.0.2026.1223`；私有库副本同步更新。四档重建、门禁 140/140、单测 178/178、集成 41/41、E2E 77/77 全部通过 |
| **发版规则更新：四档 HTML 文件名增加版本号后缀（版本号取当天日期）**（用户要求：本地发版验证后确认） | 发版规则变更 | `build.pl` 输出文件名由 `dist/wangcai-fapiao-batch-print-<版本>.html` 改为 `dist/wangcai-fapiao-batch-print-<版本>-<VER>.html`（VER 取 `$VER`，当前 `v1.0.2026.1223`，即 `wangcai-fapiao-batch-print-lite-v1.0.2026.1223.html` 等）；`test/verify_build.py` 读取 `build.pl` 的 `$VER` 并逐档校验产物存在与版本号后缀（门禁 140→144）；`test/run_integration.js`、`test/run_e2e.js` 自动从 `build.pl` 读取版本拼接产物路径；`README.md`、`docs/PRD.md/html`、`docs/VERIFY_REPORT.md` 同步记录发版命名规则并更新示例文件名。本地发版验证：四档重建、门禁 144/144、单测 178/178、集成 41/41、E2E 77/77 全通过 |
| **Ultra 本地 OCR 资源包文件名同样增加版本号后缀**（用户要求：改好后提交并推送） | 发版规则细化：四档 HTML 已带版本号后缀，但 OCR 资源包仍为固定名 `wcf-ocr-pack.wcfpack` | `build.pl` `write_ocr_pack()` 输出改为 `dist/wcf-ocr-pack-<VER>.wcfpack`（当前 `wcf-ocr-pack-v1.0.2026.1223.wcfpack`）；`test/verify_build.py` 资源包路径改为按 `$VER` 拼接（`dist/wcf-ocr-pack-<VER>.wcfpack`），`test/run_e2e.js` Ultra 上传资源包路径同步带 `VER`；`README.md`、`docs/PRD.md/html`、`docs/VERIFY_REPORT.md` 同步记录资源包命名规则与示例文件名。四档重建、门禁 144/144、单测 178/178、集成 41/41、E2E 77/77 全通过 |
| **landing page 截图更新并新增 Pro / Ultra 界面截图**（用户要求：更新第一个截图、增加 Pro 与 Ultra 版界面截图，页面内用 base64 内嵌） | 原产品截图 2 张均为旧版界面（`v1.0.2026.1218`、旧上限 25MB/300），与当前 `v1.0.2026.1223` 界面和单文件上限不一致；缺少 Pro 与 Ultra 版界面展示 | 用 playwright-core 驱动系统 Edge 加载当前 `v1.0.2026.1223` 构建产物重拍：① 主界面（Standard，导入 2 张滴滴测试发票，展示分步骤引导、识别完成进度与用时、清单合计 ¥73.18，覆盖 `docs/landing/assets/app-ui.jpg`）；② 新增 Pro 完整版界面（勾选一式两份、预计 2 张 A4、财务交付（Pro）与 8MB/300 提示，新增 `docs/landing/assets/pro-ui.jpg`）；③ 新增 Ultra OCR版界面（加载本地 `wcf-ocr-pack-v1.0.2026.1223.wcfpack`，导入合成示例餐饮发票图片经本地 OCR 识别出 OCR 标记、餐饮费与 ¥128.50，合计 ¥201.68，新增 `docs/landing/assets/ultra-ui.jpg`）。三份 landing HTML 全部以 `data:image/jpeg;base64` 内嵌图片、无外部图片引用：`index.html` 共 4 图（主界面 / 批量合并预览 / Pro / Ultra），`index-b.html` 与 `index-c.html`（三档版，不含 Ultra 档）共 3 图（主界面 / 预览 / Pro），同步更新主界面 alt 与 figcaption；保留原预览截图（已脱敏）。页面实测嵌入图片全部加载成功（broken=0）。仅改 landing 文档与静态资源，未改动业务代码与构建产物 |
| **PDF 数电票销方/购买方识别颠倒；CSV 与 Excel 需同时输出销方和购买方**（用户反馈） | 用户反馈 + 代码审查：`extract.js` 旧 `fallbackRoles()` 把标签集中版式里先出现的公司名当销方、后出现的当购买方，而数电票正文通常先列购买方后列销售方（真实滴滴测试票也是 `上海行远` 购买方在前、`北京滴滴` 销方在后）；且 `销售方/购买方[^\n]{0,4}名称` 在角色表头相邻时会跨过对方标签误匹配；Excel 明细台账只有销方列 | ① `extract.js`：内联标签正则改为 `角色(?:信息)?名称` 紧邻匹配并加角色/标签前瞻，先锚定企业后缀再贪婪回溯取完整公司名（不吞项目名、不跨角色标签）；新增 `partiesGrouped()` 识别角色表头集中出现，跳过不可靠的字符距离匹配；`fallbackRoles()` 按值顺序映射 `cs[0]→购买方、cs[1]→销方`，已知一个角色时另一个取剩余公司名，`companyNames()` 清洗角色标签并兼容冒号/空白边界。真实滴滴发票 A/B 提取验证：A 销方 `北京滴滴出行科技有限公司`、购买方 `上海行远信息技术有限公司`（此前销方为空），B 销方 `上海滴滴畅行科技有限公司`、购买方 `上海行远信息技术有限公司`。② `csv.js` 已有「销方」「购买方」双列；`excel.js` 明细台账新增「购买方」列，金额数值列索引 4→5。③ 单测 178→194（角色识别 8 类版式回归 + XML 购买方 + Excel 双列/数值列 + CSV 双列）；`VERIFY_REPORT`/`README` 同步口径。四档重建、门禁 152/152、单测 194/194、集成 41/41、E2E 77/77 全通过 |
| **发版规则再调整：四档每档同时发布 2 份 HTML（带版本号后缀 + 不带版本号固定最新版）**（用户要求） | 仅发布带当日版本号后缀的 `wangcai-fapiao-batch-print-<版本>-<VER>.html`，用户希望另有一份不带版本号的固定文件名作为最新版 | `build.pl` 每档同时写入 `dist/wangcai-fapiao-batch-print-<版本>-<VER>.html` 与 `dist/wangcai-fapiao-batch-print-<版本>.html`（同内容，共 8 份 HTML，另 Ultra OCR 资源包仍为 `wcf-ocr-pack-<VER>.wcfpack`），构建汇总分别打印两份体积/SHA-256；`test/verify_build.py` 每档新增 2 项检查（不带版本号最新版存在、与带版本号产物逐字节一致；门禁 144→152）；`README.md`、`docs/PRD.md/html`、`docs/VERIFY_REPORT.md` 同步发版规则与示例文件名。本地构建验证：门禁 152/152、单测 194/194、集成 41/41、E2E 77/77 全通过 |
| **版本号写死导致 2026-12-24 的新版覆盖昨日 `v1.0.2026.1223` 产物；发版规则改为动态取当天日期**（用户反馈） | `build.pl` 中 `$VER` 写死为 `v1.0.2026.1223`，跨日后重新构建覆盖了昨日带版本号归档产物 | ① 从版本库提交 `732a44c` 完整找回昨日四档 `v1.0.2026.1223` HTML 与 `wcf-ocr-pack-v1.0.2026.1223.wcfpack` 并恢复 SHA-256（Lite `df4f8938d8c6ebef`、Standard `40c5797466e5bc81`、Pro `4a89bcd4b27b624a`、Ultra `4f06684ba6985147`）；② `build.pl` 的 `$VER` 改为 `'v1.0.' . strftime('%Y.%m%d', localtime)`，构建时动态取当天日期（今日生成 `v1.0.2026.1224`，不再触碰 `1223` 文件；OCR 包同步生成 `wcf-ocr-pack-v1.0.2026.1224.wcfpack`，旧包保留）；③ `test/verify_build.py`、`test/run_integration.js`、`test/run_e2e.js` 不再解析写死的 `$VER`，改为与构建同口径按当天日期推导；门禁新增 1 项动态日期防回归断言（152→153）；④ `README.md`、`docs/PRD.md/html`、`docs/VERIFY_REPORT.md` 同步当日版本与说明。今日 `v1.0.2026.1224` 构建验证：门禁 153/153、单测 194/194、集成 41/41、E2E 77/77 全通过；`dist/` 同时保留 `1223` 与 `1224` 两套归档产物，固定无后缀最新版指向 `1224` |
| **landing page 对 Standard / Pro 功能描述与代码实际不符；PRD / README / DEV_PLAN 与产品文案同步**（用户要求核对并顺手同步） | 核对发现：① 三份 landing（`index.html`/`index-b.html`/`index-c.html`）对比表把「OFD / XML 识别入账」标为 Standard/Pro ✓，与下一行「OFD 字段识别（TextCode）仅 Ultra」自相矛盾（`app.js` 中 `.ofd` 仅在 `WCF.FEATURES.ofd && WCF.OFD` 即 Ultra 走解析，Standard/Pro 仅提示另存 PDF；`p1/ofd.js` 只内联进 Ultra）；② 三份 landing 将「费用 / 差旅报销单合并打印」标为 Pro 独有，实际 `build.pl` 中 Standard 已有完整财务交付面板（`#btn-reimburse`、`#btn-reimburse-only`、`#reimburse-result` 等）；③ Pro 卡片「OFD / XML / HEIC 全格式」、导语「Pro 解锁完整财务交付」、FAQ「报销单合并…Pro」等与代码不符；④ `build.pl` Standard/Pro `accept_hint` 仍宣称支持 OFD，Pro 面板提示仍写「OFD 走页面图像路线」，`app.js` 非 Ultra OFD 报错「暂仅支持识别入账」与状态栏「OFD/XML 仅识别入账」与实现不符；⑤ PRD/DEV_PLAN 残留「Standard/Pro 识别入账 / OFD 页面图像 / 财务三表」，README 残留「OFD 走页面图像路线」。 | ① 修正 `docs/landing/index.html`、`index-b.html`、`index-c.html` 共 32 处文案：对比表改为「XML 识别入账」（Standard/Pro/Ultra ✓）并保留「OFD 字段识别（TextCode）仅 Ultra ✓」；「费用 / 差旅报销单合并打印」Standard 改为 ✓；Standard 卡片补「报销单与发票合并打印」；Pro 卡片改为「含 Standard 全部能力 / 一式两份 / HEIC 图片支持」并去掉「OFD / XML / HEIC 全格式」；导语、Pro 截图说明、FAQ 选型、格式说明、文件类型提示、meta 描述（三表→四表）同步。② `build.pl` Standard/Pro `accept_hint` 改为「支持 PDF / XML / PNG / JPG / WebP（OFD 请另存 PDF）」（Pro 加 HEIC），Pro 面板提示改为「一式两份、自动裁边、HEIC 扩展、报销单与发票合并打印；XML 可识别入账。OFD 字段识别仅 Ultra 支持，导入 OFD 请另存 PDF 后参与拼版」。③ `app.js` 非 Ultra OFD 报错改为「OFD 字段识别仅 Ultra OCR 版支持；请从税务系统另存为 PDF 打印件后再拼版」，无 PDF 状态改为「XML/OFD 不参与拼版…」。④ `test/verify_build.py` 同步 Standard/Pro 期望提示文案（门禁保持 153 项）。⑤ `docs/PRD.md/html`、`README.md`、`docs/DEV_PLAN.md/html` 同步 OFD 仅 Ultra、财务四表、`.wcfpack` 仅承载 OCR 数据等口径。⑥ 四档重建（`v1.0.2026.1224`，每档 2 份 + 资源包），门禁 153/153、单测 194/194、集成 41/41、E2E 77/77 全通过；新哈希 Lite `26d531c668e88d5c`、Standard `f1007424bab4275f`、Pro `f402fae63c05bb65`、Ultra `c5c64928c210daa2`、OCR 包 `8e68d4bfde5e40ad`。 |
| **四档单文件大小上限差异化形同虚设**（用户反馈：每张发票不可能那么大，即便图片也不会，要求优化） | 四档单文件上限 2/5/8/10MB 作为版本差异无实际意义：数电票 PDF 多为几十~几百 KB，手机照片/扫描件通常 2~8MB，均远低于最高档 10MB，任何档位的单文件上限在实际票据场景中几乎不会触发，用户感知不到差异；同时低档位反而不必要地拦截较大扫描件 | ① 四档单文件上限统一为 **20MB**（仅作内存安全阈值，足以容纳扫描件与手机照片），不再作为版本差异项；`src/core/util.js` 未注入兜底同步为 20MB/500。② 版本差异聚焦真实价值：功能（识别/查重/财务四表/报销单/一式两份/HEIC/OCR/OFD 字段识别）与单批份数（Lite 20 / Standard 100 / Pro 300 / Ultra 500）。③ `test/verify_build.py` `EDITION_LIMITS` 与 `test/run_unit.js` 边界用例改为 20MB（门禁保持 153、单测保持 194）。④ landing 三份 HTML 移除对比表「单个文件上限」差异行，补统一说明「所有版本单文件上限统一为 20MB（内存安全阈值）；版本差异体现在单批份数与功能」，价格卡片与截图说明去掉 `单文件 ≤ XMB` 前缀并保留单批上限；用最新 `v1.0.2026.1224` 产物重新截取并 base64 内嵌主界面 / Pro / Ultra 截图（界面提示已显示单个 ≤20MB，版本号与 Pro 财务交付提示同步为最新）。⑤ `docs/PRD.md/html`、`docs/DEV_PLAN.md/html`、`README.md`、`docs/VERIFY_REPORT.md` 同步单文件统一 20MB 口径。⑥ 四档重建，门禁 153/153、单测 194/194、集成 41/41、E2E 77/77 全通过；新哈希 Lite `4d21f26a4ee45411`、Standard `db23b36855db9132`、Pro `922b46ef7e2aaf0e`、Ultra `90dca24322e8f655`、OCR 包 `8e68d4bfde5e40ad`。 |
| **单文件上限统一 20MB 过大，调整为分档 1/3/5/10MB**（用户反馈） | 上一轮将四档单文件上限统一为 20MB 后，用户认为 20MB 对票据场景仍偏大，要求改为按档位 1/3/5/10MB，恢复单文件分层并避免过松的安全阈值 | ① `build.pl` 四档 `limits.mb` 改为 Lite 1、Standard 3、Pro 5、Ultra 10（单批份数保持 20/100/300/500），注释同步；`src/core/util.js` 未注入兜底恢复为 10MB/500（Ultra 档上限）。② `test/verify_build.py` `EDITION_LIMITS` 改为 `(1,20)/(3,100)/(5,300)/(10,500)` 并逐档核对 `maxFileMB` 与界面提示；`test/run_unit.js` 边界用例恢复为 Lite 1MB 与 Pro 5MB（恰好等于上限放行、+1 字节拒绝并提示）。③ landing 三份 HTML 对比表恢复「单个文件上限」1/3/5/10MB 行，导语说明改为「单文件上限按档位 1 / 3 / 5 / 10 MB，单批份数 20 / 100 / 300 / 500 份」；价格卡片与截图说明恢复 `单文件 ≤ XMB · 单批 ≤N 份`；用最新产物重新截图并 base64 内嵌（Pro 截图显示单个 ≤5MB · 单批 ≤300 个）。④ `docs/PRD.md/html`、`docs/DEV_PLAN.md/html`、`README.md`、`docs/VERIFY_REPORT.md` 同步 1/3/5/10MB 口径。⑤ 四档重建（`v1.0.2026.1224`），门禁 153/153、单测 194/194、集成 41/41、E2E 77/77 全通过；新哈希 Lite `0ae9befbf9efe4a0`、Standard `15ddafcfffccfebf`、Pro `89a9d615eaf67683`、Ultra `2ca590d83ce015c2`、OCR 包 `8e68d4bfde5e40ad`。 |
| **发版时同步更新 landing 三页版本号**（用户要求：注意 landing page 上也有版本号信息） | 三份 landing（`docs/landing/index.html`、`index-b.html`、`index-c.html`）顶部 badge 与页脚共 6 处仍为 `v1.0.2026.1223`，与当日构建 `v1.0.2026.1224` 不一致；此前发版只更新构建产物与 README/PRD，容易漏改落地页 | `build.pl` 在写完成产物后自动扫描 `docs/landing/index*.html`，把 `v1.0.yyyy.mmdd` 版本号统一替换为当日 `$VER` 并打印同步条数；`test/verify_build.py` 新增 4 项检查（`build.pl` 含落地页同步逻辑 + 三页版本号均等于当日 `VER`，门禁 153→168 含其他本轮新增）；三份 landing 版本号已同步为 `v1.0.2026.1224`；`README.md`、`docs/PRD.md/html` 记录该发版规则。 |
| **CSV / Excel 区分增值税专用发票与普通发票；Pro+ 已合并发票自动跳过**（用户反馈与需求） | ① 用户反馈导出 CSV/Excel 时无法区分专票与普票：原 `extract.js` 无票种识别，`csv.js` 13 列与 `excel.js` 明细台账 11 列均无「发票类型」列；② 用户提出已合并过的发票下次选文件夹时希望自动跳过、不重复合并打印，且仅 Pro 及以上版本提供。设计约束：产品隐私口径为票据内容不落盘，因此跳过记录只能保存不可逆指纹，且需可一键清除并明确告知 | ① `extract.js` 新增 `invoiceType()` / `invoiceTypeLabel()`：按票面标题与票种字段识别「增值税专用发票 / 增值税普通发票」，铁路电子客票、航空运输电子客票行程单单独标注，同时出现两种字样时取更早出现的标题，文件名 `专票/普票` 仅作空值兜底；`formats.js` XML 同步识别并写入 `invoiceType`；`csv.js` 与 `excel.js` 明细台账在「购买方」后新增「发票类型」列（Excel 金额数值列索引 5→6）；列表行悬停 title 增加发票类型。② `dedup.js` 新增 `WCF.MergedLog`：本机 `localStorage` 键 `wcf.merged.v1` 只保存不可逆哈希（有票号+金额按 `number|amount` 指纹双哈希，无票号如图片按文件名+大小哈希兜底，最多 5000 条），不保存发票号码/金额明文与票面内容；`app.js` 在拼版成功（预览/下载/打印/报销单合并）后记录本批合并指纹，导入时在识别完成后跳过已合并发票并在提示区列出被跳过文件，Pro/Ultra 导入区提供默认勾选的「跳过已合并过的发票」与「清除已合并记录（N）」按钮（Lite/Standard 不渲染）；`shell.html` 隐私自检面板补充说明与隐私矩阵行，`style.css` 增加选项行样式；`build.pl` 按 `features.pro` 注入控件并更新 Standard/Pro/Ultra 面板提示。③ 单测 194→221（专票/普票 PDF/XML/文件名/空格/备注优先及 XML 票种专票/普票简写、CSV/Excel 发票类型列与金额数值列、已合并指纹哈希存储/命中/去重/清除/图片兜底且不含明文）；门禁 153→168；E2E 77→87（Pro 合并后计数 1、localStorage 仅哈希、票据落盘计数保持 0、再次导入跳过并提示、清除后可重新导入）。④ landing 三份同步对比表「已合并发票自动跳过（仅存不可逆指纹）」行、Pro 卡片、功能卡片与隐私 FAQ；`README.md`、`docs/PRD.md/html`、`docs/DEV_PLAN.md/html` 同步。⑤ landing 三份 HTML 同步对比表「已合并发票自动跳过（仅存不可逆指纹）」行、Pro 卡片、功能卡片与隐私 FAQ，并用最新产物重新截取并 base64 内嵌主界面 / Pro / Ultra 截图（Pro 图可见新增的跳过选项与清除按钮）；`README.md`、`docs/PRD.md/html`、`docs/DEV_PLAN.md/html` 同步。⑥ 重建 `v1.0.2026.1224` 新哈希见 §2。 |
| **查重与已合并跳过打通（方案 A：Lite 不动，Standard 仅批内内存查重，Pro/Ultra 完整打通）**（用户选定方案 A） | 用户提问「重复发票查重，是不是也是这个逻辑？」「如果把这两者打通，对于 Lite 版和 Standard 版是否有影响？评估下分版本怎么搞」后选定方案 A：Lite 不参与；Standard 保留批内查重仅内存、不带持久化；Pro/Ultra 打通并新增「已合并过」标记；CSV/Excel 查重口径统一 | ① 把 `MergedLog` 从 `src/p1/dedup.js` 拆出为独立模块 `src/p1/mergedlog.js`（与查重共用 `WCF.Dedup.fingerprint` 同一指纹口径；`wcf.merged.v1` 不可逆哈希，最多 5000 条，可一键清除）；`build.pl` 仅 Pro/Ultra 的 `js` 数组在 `dedup.js` 后内联 `mergedlog.js`，Standard 不再携带 MergedLog（仅批内内存查重），Lite 无识别/查重代码。② `src/core/app.js`：导入时先批内查重（Standard+）再按历史已合并检查（Pro+）——勾选「跳过已合并过的发票」自动移除并提示；取消勾选时保留文件并在导入快照上标 `f.mergedBefore`，列表行显示「已合并过」标签（`.pill.merged`，`style.css` 新增样式）且悬停 title 增加「历史记录：本机已合并打印过」；拼版/报销单合并成功后写入指纹；一键清除记录时同步清掉列表上的「已合并过」标记。③ CSV 查重口径与 Excel 统一：`csv.js` 新增「查重」列（重复/正常），`download(records, flags, name)` 透传 `files.map(f => f.flag)`（`btn-csv` 同步传 flags）。④ 单测 221→225（`MODULES` 加 `mergedlog.js`；CSV 查重列表头与 正常/重复 行值、无 flags 默认正常、`dedup.js` 不含 MergedLog）；门禁 168→179（每档新增 `p1/mergedlog.js`/`wcf.merged.v1` 仅 Pro/Ultra、`p1/dedup.js` 分档、CSV 查重列断言）；E2E 87→91（Standard 无 `WCF.MergedLog`/跳过控件仅内存查重；Pro 取消勾选跳过后保留并显示「已合并过」标签与 title、无跳过提示、CSV 输出含「查重」列）。⑤ 四档重建 `v1.0.2026.1224`：Lite `777e914751a0feb0`（662,474 B）、Standard `d2433fdf83525443`（719,361 B）、Pro `1c116cfe8792037b`（722,378 B）、Ultra `3abdc426bdf51fe9`（823,100 B）、OCR 包 `8e68d4bfde5e40ad`（7,115,215 B）；`README.md`、`docs/PRD.md/html`、`docs/DEV_PLAN.md/html` 同步查重分档与查重列口径。 |
| **已合并跳过提示降噪 + 版本换文件名存储行为确认**（用户反馈「只选一张就被跳过时红色提示有点困扰人」并询问发版文件名变化是否影响本机已合并记录） | 用户实测过滤正常，但认为仅选一张时红色错误样式与「未找到可拼版的发票」文案易误解；同时担心每版 HTML 文件名不同会否丢记录 | ① `app.js` 的 `addError(msg, info)` 支持中性提示：Pro/Ultra 跳过已合并发票时以 `info` 样式（绿色对勾、无 `⚠`）显示「已跳过 N 张已合并过的发票：…（无需重复打印；取消勾选「跳过已合并过的发票」可重新导入）」；全部被跳过且无自动排除时状态改为「已跳过 N 张已合并过的发票，无需重复打印」，不再出现「未找到可拼版的发票」；`style.css` 新增 `.error-list div.info` 样式。② 实测确认 Edge/Chromium 下 `file://` 同源共享 `localStorage`：同目录不同文件名、以及复制到不同目录改名的 HTML 都读取同一 `wcf.merged.v1`，版本升级换文件名不影响已合并记录（换浏览器/用户配置/无痕模式/清除站点数据会重置；Firefox/Safari 的 `file://` 存储范围由浏览器决定）。③ 门禁 179→183（新增 info 样式断言）；E2E 91→95（跳过提示 info 样式且无 `⚠`、仅选一张全跳过时状态友好且无「未找到可拼版」、Pro 改用不带版本号文件名仍读到 1 条已合并记录）。④ 四档重建 `v1.0.2026.1224`：Lite `2eca4e3b47b893e5`（662,727 B）、Standard `d929c269f23f451c`（719,614 B）、Pro `b96fabcff85920aa`（722,631 B）、Ultra `fdc952bfd8729507`（823,353 B）；`README.md` 与三份 landing FAQ 补充记录跟随浏览器本机存储、与 HTML 文件名/版本号无关的说明。 |

> 关于用户截图中的孤立 "didi" 文字：经文本提取确认，它来自用户提供的滴滴发票 PDF 原件本身（票面 x=12.8/y=420.8、Times-Roman、黑色、无隐藏属性），非程序生成；发票其余内容均在 y>0.54，它在票面左侧边距、字号 12，整页显示时不显眼，裁边放大后变明显。用户选择保留原样，程序忠实呈现原件、不增删票面内容。

## 4. 验证执行状态补充（如实记录）

| 验证项 | 状态 | 说明 |
| --- | --- | --- |
| 浏览器端 E2E（playwright 驱动 Edge）脚本 `test/run_e2e.js` | **已执行，95/95 通过** | 在本机系统 Edge 上以本地 playwright-core 驱动 `file://` 单文件页面，覆盖四档页面加载、导入、拼版、自检、Ultra 资源包上传、图片 OCR、扫描 PDF OCR、含「发票」字样界面截图 OCR 自动排除、批量 OCR 实时进度与完成用时、疑似非发票标记、一键批量移除、导入后自动排除、文件夹后缀过滤与非 OCR 图片保留、长文件名缩略与悬停全名、长文件列表高度与醒目滚动条、清单底部合计金额与清空隐藏、点击图片/PDF 行弹层预览与 Esc 关闭、每次点击选择文件夹均弹 Upload 说明弹层、报销单结果条与仅报销单下载、报销单生成后预览自动滚动到视口、Standard 仅批内内存查重（无 `WCF.MergedLog` / 跳过控件）、Pro 合并后记录不可逆指纹并再次导入自动跳过、跳过提示为 info 样式而非报错、仅选一张已合并发票时状态为友好说明且无「未找到可拼版」、取消勾选跳过时保留并标「已合并过」、CSV 含「查重」列、一键清除、同一浏览器改用不带版本号/不同文件名 HTML 仍读到已合并记录；外发计数全程保持 0。 |
| 真实 100/300 张拼版性能测试 | **未执行** | 需在真实浏览器中运行 W1~W16 S5 阶段计时；性能基准机与测试集已在 DEV_PLAN §5 定义。本次仅用 100 条 UI 行验证了布局稳定性，未测拼版耗时。 |
| 「所有发票都能识别」的全量验证 | **未执行/不适用** | 不联网验真；Ultra 已具备本地 OCR/OFD 字段识别，但仍需代表性样本集才能承诺覆盖。当前能力边界是「可提取文本层的 PDF + 常见数电票 XML + Ultra 的本地 OCR/OFD 字段识别」 |
| Ultra 真实资源包上传与 OCR 初始化 E2E | **已执行，通过** | IDE 内置浏览器仍禁止 `file://` 且 CDP 禁止 `DOM.setFileInputFiles`；改为本地安装 playwright-core 并驱动系统 Edge，已真实上传 7.12MB `.wcfpack`，图片与扫描 PDF 均 OCR 输出 `INVOICE 123.45`，列表出现 OCR 标记，无 OCR 错误、无外发。 |

**本次已完成的浏览器人工核验（IDE 内置浏览器 + 本地 HTTP 服务）**
- 标准版产物正常加载，标题/样式/交互控件渲染正确，无阻塞脚本错误。
- 两栏布局生效：左栏 380px / 右栏 763px，左右栏顶部对齐；「生成预览」按钮位于右栏 y≈667px。
- 向左栏注入 100 个文件名后：左面板高度 265→767px、文件列表内部滚动（scrollHeight 3979 / clientHeight 502），而按钮 y 坐标保持 666.7px 不变（位移 0px）——证明导入任意数量文件不再推挤设置区与按钮。
- 真实发票的裁边/填充量化已在 Node 完整链路用用户提供的滴滴发票 A/B 验证（填充率 47%→95%），见 §2.1。
- Ultra 页面加载烟测：标题为「Ultra OCR版」，资源包按钮可见；`WCF.FEATURES.ocr/ofd=true`，`Tesseract/pdfjsLib` 已就绪，CSP 仍为 `connect-src 'none'`，控制台无应用错误。

## 5. 需求追踪覆盖对照

- FR-01~FR-12 共 12 项功能需求：全部在 `docs/DEV_PLAN.md` §3.1 RTM 中映射到 TC 编号/阶段/里程碑。
- NFR 8 类：全部在 §3.2 RTM 中映射。
- 本轮实现：FR-01~FR-12 均有对应代码模块；P2 项（HEIC/移动端/验真等）按 PRD 归入 M4，本轮未实现（符合 DEV_PLAN 里程碑规划）。

## 6. 复现命令

```bash
perl build.pl                                                       # 构建
py -3 test/verify_build.py                                          # 门禁校验（183 项）
.build/node/node-v22.14.0-win-x64/node.exe test/run_unit.js        # 单元测试（225 项）
.build/node/node-v22.14.0-win-x64/node.exe test/run_integration.js # 集成测试（41 项）
.build/node/node-v22.14.0-win-x64/node.exe test/run_e2e.js          # 浏览器 E2E（系统 Edge，需本地 playwright-core）
```
