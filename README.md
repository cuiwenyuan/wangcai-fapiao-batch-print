# 旺财发票打印助手（WangCai.FaPiao.Batch.Print）

单文件 HTML 的隐私可验证**中国数电发票（含火车票发票）**批量合并打印工具。**文件不出本机 · 打开即用 · 零外发 · 三档部署 · MIT**。

## 快速开始

直接用浏览器打开 `dist/` 下任一 HTML（双击即可，`file://` 下可用）：

| 文件 | 版本 | 体积目标 | 能力 |
| --- | --- | --- | --- |
| `wangcai-fapiao-batch-print-lite.html` | Lite | < 2MB | PDF 拼版（2/3/4/6/10 合 1 + 自定义行列）、裁剪线/编号、打印/下载、CSP + 隐私自检 |
| `wangcai-fapiao-batch-print-standard.html` | Standard | 3–5MB | Lite + 信息提取（含火车票字段）、查重、报销单、CSV/财务三表、数电票 XML/OFD/图片 |
| `wangcai-fapiao-batch-print-pro.html` | Pro | 6–10MB | Standard + 完整识别、OFD 结构化、HEIC、一式两份、自动裁边 |

> 实际体积：Lite ≈ 0.55MB，Standard ≈ 2.0MB，Pro ≈ 2.0MB（均低于门禁上限）。

## 三档部署

1. **本地档**：双击 HTML，`file://` 直接运行。
2. **局域网档**：把同一份 HTML 放到任意静态服务器（nginx / `python -m http.server`）。
3. **互联网档**：静态托管（GitHub Pages / OSS）。

三种档位使用**同一份 HTML**，服务器只发静态文件，票据始终在浏览器内存处理。

## 隐私保证

- CSP 锁定 `connect-src 'none'`，业务外发请求数 = 0。
- 内置「隐私自检」面板，实时显示外发计数与拦截日志。
- 票据只在内存中处理，不写 localStorage / IndexedDB / Cookie，关闭即释放。
- 发布包附 SHA-256（见构建输出），可验证单文件未被篡改。

## 构建与测试

环境：Perl（构建）+ Python 3（校验）。库已内联在 `.build/vendor/`，**无需 Node/npm 即可构建**。

```bash
perl build.pl                       # 生成三版本单文件 HTML + SHA-256 + 体积门禁
python test/verify_build.py         # 构建门禁：无外链/无业务外发/CSP/体积/元素/哈希
python test/run_unit.py             # 核心逻辑单元测试（需 quickjs Python 包）
```

如需更新内联库版本，从 npm 下载 `pdf-lib` / `pdfjs-dist` 的 UMD 文件到 `.build/vendor/`：
- `pdf-lib@1.17.1` → `.build/vendor/pdf-lib.min.js`
- `pdfjs-dist@3.11.174` → `.build/vendor/pdf.min.js`、`pdf.worker.min.js`

## 源码结构

```
src/
  core/    util / layout / privacy / importer / pdfengine / export / app
  p1/      extract / dedup / reimburse / copy / sortrename / excel / csv / formats
  ui/      shell.html（页面骨架 + CSP）/ style.css
test/      verify_build.py / run_unit.py / unit.html
docs/      PRD.md/html、DEV_PLAN.md/html
dist/      构建产物（三版本单文件 HTML）
```

文档：`docs/PRD.md`（需求权威源）、`docs/DEV_PLAN.md`（开发计划与全流程测试方案）。

## 许可证

MIT
