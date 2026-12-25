# 旺财发票打印助手

单文件 HTML 的隐私可验证**中国发票批量合并 A4 打印**工具：覆盖数电普票/专票、铁路电子客票（火车票）、航空运输电子客票行程单、网约车、通行费、加油、医疗、机动车等常见票种，支持 PDF（主）、OFD（字段识别由 Ultra 支持）、数电票 XML 与图片（PNG/JPG/WebP/HEIC；图片与无文本层扫描 PDF 由 Ultra 本地 OCR 识别）。**四版本（Ultra > Pro > Standard > Lite）· 三档部署 · MIT**。

## 快速开始

### 方式一：官方构建（推荐）

通过爱发电店铺获取开箱即用的官方构建，**Lite 限时 ¥1（原价 ¥9.9）**，Standard ¥29 / Pro ¥49 / 全家桶 ¥59；Ultra OCR版为最高档，单独咨询购买，企业授权 ¥99 起：

👉 [旺财发票打印助手 · 爱发电官方店铺](https://ifdian.net/item/027e4bf2faa311f1903c525400c8052f)

官方构建包含：按版本档位验证过的单文件 HTML（Ultra 另含本地 OCR 资源包）、授权证书（个人 / 企业两种主体）、**永久免费更新**与邮件支持。企业授权 1 个纳税主体内团队设备不限数量，可提供可报销电子发票。

### 方式二：自行构建（MIT，免费）

源码 MIT 开源，clone 本仓库后一键构建（第三方库已内联于 `.build/vendor/`，**无需 Node/npm**）：

```bash
perl build.pl
```

构建产物在 `dist/` 下（不入库，构建即生成）。**发版命名规则**：每次发版每档同时发布 2 份 HTML——带当日版本号后缀的归档版（`wangcai-fapiao-batch-print-<版本>-v1.0.<年>.<月日>.html`）与不带版本号后缀的固定最新版（`wangcai-fapiao-batch-print-<版本>.html`）；Ultra OCR 资源包文件名带当日版本号后缀（`wcf-ocr-pack-v1.0.<年>.<月日>.wcfpack`）。版本号取发版当天日期（构建时按当前日期动态生成，每天新版本不覆盖历史版本），当前为 `v1.0.2026.1225`；发版时 `build.pl` 会自动同步 `docs/landing/` 三份落地页的版本号（顶部 badge 与页脚），并由构建门禁校验三页版本号与当日构建版本一致；双击任一 HTML 即可用（`file://` 下可用）：

| 文件 | 版本 | 体积门禁 | 能力 |
| --- | --- | --- | --- |
| `wangcai-fapiao-batch-print-lite-v1.0.2026.1225.html` | Lite 轻量版 | < 2MB | PDF 拼版（2/3/4/6/10 合 1 + 自定义行列）、裁剪线/编号、打印/下载、CSP + 隐私自检（仅导入 `.pdf`） |
| `wangcai-fapiao-batch-print-standard-v1.0.2026.1225.html` | Standard 标准版 | < 5MB | Lite + 信息提取（数电票、铁路/航空/网约车等票种字段、报税与报销双分类）、批内查重（仅内存）、报销单（仅下载报销单 PDF 或与发票合并预览/打印）、CSV/财务四表 Excel（含发票类型：增值税专用发票 / 普通发票列，CSV 明细含查重列）、数电票 XML 入账识别（导入 OFD 会提示另存 PDF 打印件；OFD 字段识别为 Ultra 专属）、图片入清单（标「图片·未校验」，非 OCR 不判内容）、「疑似非发票」特征提示（不阻断，支持一键移除或勾选导入后自动排除） |
| `wangcai-fapiao-batch-print-pro-v1.0.2026.1225.html` | Pro 完整版 | < 10MB | Standard + HEIC、一式两份、已合并发票自动跳过（与查重共用同一指纹口径，仅存不可逆指纹，可一键清除；未勾选跳过时保留并标「已合并过」）、完整财务交付（导入 OFD 提示另存 PDF 打印件；OFD 字段识别为 Ultra 专属） |
| `wangcai-fapiao-batch-print-ultra-v1.0.2026.1225.html` | Ultra OCR版 | 主 HTML < 2MB + 独立 OCR 资源包 | Pro 全部能力 + OFD 字段识别 + 本地 OCR（图片 / 扫描 PDF / 图片型 OFD），零联网、零缓存；单文件 / 单批上限最高（10MB / 500 份） |

> 每档同时另有不带版本号后缀的固定最新版：`wangcai-fapiao-batch-print-{lite,standard,pro,ultra}.html`，内容与上表对应带版本号文件逐字节一致。

> 导入后缀白名单按版本生效，选择文件夹时先按后缀过滤（不支持的格式不进入清单，仅汇总提示一次）：Lite `.pdf`；Standard 增加 `.ofd/.xml/.jpg/.jpeg/.png/.webp`（`.ofd` 仅用于提示另存 PDF，字段识别为 Ultra 专属）；Pro/Ultra 再增加 `.heic`。无 OCR 版本（Standard/Pro）的图片仅按原图转 PDF 拼版并标注「图片·未校验」；Ultra 加载本地 OCR 资源包后进一步识别图片与扫描件内容，再参与疑似非发票判定。每次点击「选择文件夹」都会先在页内说明浏览器随后弹出的 Upload N files 确认（文件只在本机处理）；清单底部自动汇总已识别金额的合计；批量识别时显示当前文件与「第 x / N 个」进度，完成后保留「识别完成」与用时；点击清单中任意图片/PDF 行可在遮罩弹层内直接预览，Esc 或关闭按钮退出。单文件上限按档位为 1 / 3 / 5 / 10MB，单批份数为 20 / 100 / 300 / 500 份，版本差异同时体现在功能。CSV 与财务四表 Excel 的明细台账均含「发票类型」列（自动区分增值税专用发票与普通发票，铁路电子客票、航空行程单单独标注，无法判定时导出「未识别」）与「查重」列（重复 / 正常，口径一致）。查重按版本分层：Standard 仅做批内内存查重；Pro / Ultra 额外提供「跳过已合并过的发票」：拼版成功后在浏览器本机记录已合并发票的不可逆指纹（与查重同一 `number|amount` 指纹口径，不含票面内容，仅 `wcf.merged.v1` 键，可一键清除），下次再导入同一批发票时自动跳过并在提示区列出被跳过文件；如果刚拼版完清单里还留着同一张发票，再次选择时也会按同一指纹把清单中的旧副本一并移除，避免「提示已跳过」却仍可再次打印。取消勾选时不跳过，但列表该行标「已合并过」并在悬停提示历史记录。

> 实际体积：Lite ≈ 0.63MB，Standard ≈ 0.69MB，Pro ≈ 0.69MB，Ultra 主 HTML ≈ 0.78MB + `wcf-ocr-pack-v1.0.2026.1225.wcfpack` ≈ 6.79MiB（均低于门禁上限）。OCR 包 v2 对 JS/Worker 条目做 gzip，Ultra 的 pdf.js 由包内按需注入。

## 三档部署

1. **本地档**：双击 HTML，`file://` 直接运行。
2. **局域网档**：把同一份 HTML 放到任意静态服务器（nginx / `python -m http.server`）。
3. **互联网档**：静态托管（GitHub Pages / OSS）。

三种档位使用**同一份 HTML**，服务器只发静态文件，票据始终在浏览器内存处理。

## 运行环境与浏览器兼容性

桌面端浏览器，四档（含 Ultra 本地 OCR / OFD）统一要求：

| 浏览器 | 最低版本 | 说明 |
| --- | --- | --- |
| Chrome / Edge / 其他 Chromium 内核 | **98+**（推荐最新稳定版） | 需支持 `async/await`、CSS Grid、`DecompressionStream`；Ultra 的 OCR 包内含 pdf.js 3.11（`structuredClone`、`.at()`、`replaceAll`），低于 98 的旧内核可能在 OCR/OFD 时失败 |
| Firefox | **113+** | `DecompressionStream` 自 113 起支持；推荐最新 ESR |
| Safari | **16.4+** | 需 macOS 支持；未纳入项目自动化 E2E，建议优先 Chrome / Edge |

| 操作系统 | 支持状态 | 可用浏览器 |
| --- | --- | --- |
| Windows 10 / 11 | 支持 | Chrome / Edge 98+、Firefox 113+（推荐最新稳定版） |
| Windows 7 / 8 / 8.1 | **受限支持**（可运行，但系统与浏览器均已停止安全更新，建议尽快升级系统） | **Chrome 109**、**Edge 109**（两者为最后支持 Win7/8.1 的版本）、**Firefox 115 ESR** |
| Windows XP | **不支持** | 该平台最高仅 Chrome 49 / Firefox 52 ESR / IE8，缺少 `async/await`、`String.padStart`、CSS Grid、`DecompressionStream` 等必需能力，页面脚本无法运行；请升级到 Windows 10/11（或至少在 Win7+ 上使用 Chrome/Edge 109） |
| macOS / Linux | 支持 | Chrome / Edge 98+、Firefox 113+、Safari 16.4+（macOS） |
| IE 11、IE 兼容模式、国产双核浏览器「兼容模式」 | **不支持** | 请改用 Chrome / Edge，或将双核浏览器切到「极速模式」并确认 Chromium 内核 ≥ 98 |

> **Win7 用户排查提示**：不要使用系统自带的 IE11，也不要在 360 / QQ / 搜狗等浏览器的 IE 兼容模式下打开；请安装 Chrome 109 或 Edge 109（或 Firefox 115 ESR）后双击 HTML 打开。  
> **页面内提示**：浏览器能力不足时，页面顶部会自动显示纯 ES5 探测的兼容性提示（旧浏览器也能显示），说明无法运行或仅高级功能受限；满足要求的现代浏览器不会出现该提示。  
> **项目实测范围**：自动化 E2E 在 Windows + 当前版 Microsoft Edge（Chromium）上执行；Windows 7 的 Chrome/Edge 109 与 XP 结论基于上述 Web 标准/API 最低版本核算。
> 手机 / 平板端未适配，批量发票处理请使用桌面端 Chrome / Edge。

## 隐私保证

- CSP 锁定 `connect-src 'none'`，业务外发请求数 = 0。
- 内置「隐私自检」面板，实时显示外发计数与拦截日志。
- 票据内容只在内存中处理，不写 localStorage / IndexedDB / Cookie，关闭即释放（Pro / Ultra 的「跳过已合并过的发票」仅在本机 localStorage 保存不可逆指纹 `wcf.merged.v1`，不含票面内容，可一键清除，不计入「票据落盘写入」）。该记录跟随浏览器本机存储，与 HTML 文件名、版本号无关：Chrome / Edge 下升级换名或放到其他目录打开仍可继续使用（同一浏览器同一来源共享）；换浏览器、切换用户配置、无痕模式或清除站点数据会清空；Firefox / Safari 对 `file://` 的存储隔离范围由浏览器自身决定。跳过提示以中性 info 样式显示（不按错误处理），全部被跳过时状态提示「已跳过 N 张已合并过的发票，无需重复打印」；点击「清除已合并记录」或再次导入时会自动清除残留的旧跳过提示。
- 发布包附 SHA-256（见构建输出），可验证单文件未被篡改。

## GitHub Actions 自动发布（FTP）

自动发布工作流位于**私有库** `WangCai.FaPiao.Batch.Printing.Private` 的 `.github/workflows/publish-ftp.yml`（公开库不放发布流程，避免重复发布与凭据暴露）。私有库 `private` 分支已入库构建好的 `dist/` 与 `docs/landing/`，每次推送到 `private` 分支即以 `TZ=Asia/Shanghai` 运行 `python3 test/verify_build.py` 门禁 → 在 `dist/` 生成 `SHA256SUMS.txt` → 通过 FTP(S) 分别上传 `dist/` 与 `docs/landing/` 到 Web 服务器；也可以到私有库 Actions 页面手动触发「Publish to Web Server via FTP」并勾选 `dry_run` 只检查连接与差异、不写入服务器。上传不清理远端目录，带版本号的归档产物与历史版本会长期保留。

启用前在**私有库** **Settings → Secrets and variables → Actions → New repository secret** 配置（凭据只存私有库 Secrets，绝不入库）：

| Secret | 必填 | 说明 |
| --- | --- | --- |
| `FTP_SERVER` | 是 | FTP 主机名，如 `ftp.example.com` |
| `FTP_USERNAME` | 是 | FTP 用户名 |
| `FTP_PASSWORD` | 是 | FTP 密码（建议为专用于静态站点的受限账号） |
| `FTP_PROTOCOL` | 否 | `ftps`（默认，加密）或 `ftp`（明文，不推荐） |
| `FTP_PORT` | 否 | 默认 `21`；隐式 FTPS 通常为 `990` |
| `FTP_DIST_DIR` | 否 | `dist/` 上传到的远端目录，默认 `/`，需以 `/` 结尾（如 `/downloads/`） |
| `FTP_LANDING_DIR` | 否 | `docs/landing/` 上传到的远端目录，默认 `/`，需以 `/` 结尾 |

> 若服务器只支持 SFTP/SSH（不支持 FTPS），把 `SamKirkland/FTP-Deploy-Action` 换成 SSH/SFTP 同步动作即可，其余构建与门禁步骤不变。服务器只托管静态文件；发票内容始终在浏览器内存处理，不经过服务器。

## 构建与测试

环境：Perl（构建）+ Python 3（校验）。库已内联在 `.build/vendor/`，**无需 Node/npm 即可构建**。

```bash
perl build.pl                                                       # 生成四版本单文件 HTML + Ultra OCR 资源包 + SHA-256 + 体积门禁
py -3 test/verify_build.py                                          # 构建门禁：无外链/无业务外发/CSP/体积/元素/哈希
.build/node/node-v22.14.0-win-x64/node.exe test/run_unit.js        # 核心逻辑单元测试
.build/node/node-v22.14.0-win-x64/node.exe test/run_integration.js # 拼版与隐私集成测试
```

如需更新内联库版本，从 npm 下载 `pdf-lib` 的 UMD 文件到 `.build/vendor/`：
- `pdf-lib@1.17.1` → `.build/vendor/pdf-lib.min.js`

> 文本提取与内容框检测均由 `src/core/pdftext.js` / `src/core/pdfbox.js` 基于 pdf-lib 直接解析内容流与字体 ToUnicode CMap 完成，Standard/Pro 不再内联 pdf.js/worker（体积从 ~2.0MB 降到 ~0.61MB）。Ultra 仅在扫描 PDF OCR 时使用 pdf.js：`pdf.min.js` 与 `pdf.worker.min.js` 放在 OCR 资源包中按需注入，主 HTML 不再固定背负这部分体积。

## 源码结构

```
src/
  core/    util / layout / privacy / importer / crop / pdfbox / pdftext / contentbox / pdfengine / export / app
  p1/      extract / dedup / mergedlog（仅 Pro/Ultra）/ reimburse / sortrename / excel / csv / formats / ofd / ocr
  ui/      shell.html（页面骨架 + CSP）/ style.css
test/      verify_build.py / run_unit.js / run_integration.js / run_e2e.js
docs/      PRD.md/html、DEV_PLAN.md/html、VERIFY_REPORT.md
dist/      构建产物（每档 2 份单文件 HTML：带当日版本号后缀 + 固定无后缀最新版；Ultra OCR 资源包带版本号后缀，均不入库）
```

文档：`docs/PRD.md`（需求权威源）、`docs/DEV_PLAN.md`（开发计划与全流程测试方案）。

## 版本管理与发布纪律

本仓库公开分支 `main` 只含源码、构建脚本与文档；以下内容**不入库**（见 `.gitignore`）：

- `dist/` —— 官方构建产物，即付费商品本体（开源的是源码，构建分发是收费项）
- `docs/tools/` —— 授权方内部工具
- `test/fixtures/didi-invoice-*.pdf` —— 真实发票样本（隐私）

私有物料（官方构建、内部工具、销售文案、真实发票样本）通过 `private` 分支纳入版本管理（`git add -f` 强制跟踪），**只推送到私有远端，严禁推送到公开远端**：

```bash
git push origin main      # 公开远端：只推 main
git push backup private   # 私有远端：只推 private
```

## 许可证

MIT
