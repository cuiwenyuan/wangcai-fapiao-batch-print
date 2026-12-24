#!/usr/bin/env perl
# 旺财发票打印助手 · 单文件 HTML 构建脚本
# 把 vendor 库与 src 模块按 feature flag 内联成 Lite/Standard/Pro/Ultra 四个 HTML。
# 不依赖 Node.js —— 用 Perl 完成拼接、体积门禁与哈希。
use strict;
use warnings;
# 注意：不要 use utf8。本脚本以 :raw 字节方式读写所有文件；
# 若开启 use utf8，脚本内中文字面量会变成字符并与字节流混合，导致产物发生双重 UTF-8 编码（乱码）。
use File::Basename qw(dirname);
use Digest::SHA qw(sha256_hex);
use IO::Compress::Gzip qw(gzip);
use POSIX qw(strftime);
my $ROOT = dirname(__FILE__);
# 版本号按构建当天日期动态生成（v1.0.<年>.<月日>），每天发布新版本时不会覆盖前一天已归档的带版本号产物
my $VER  = 'v1.0.' . strftime('%Y.%m%d', localtime);

sub slurp {
    my ($p) = @_;
    open my $fh, '<:raw', "$ROOT/$p" or die "无法读取 $p: $!";
    local $/; my $s = <$fh>; close $fh; return $s;
}

# 仅用于文本文件（源码/JS/CSS/JSON/许可证）：Windows 检出（core.autocrlf=true）会把文本换成 CRLF，
# 直接内联会让体积和 SHA-256 随工作区换行变化。统一归一化为 LF，保证主/私有工作区与跨平台产物一致。
# 二进制资源（如 traineddata.gz）必须走 slurp() 原样读取，绝不能替换其中的 0D 0A 字节。
sub slurp_lf {
    my ($p) = @_;
    my $s = slurp($p);
    $s =~ s/\r\n/\n/g;
    return $s;
}
sub writef {
    my ($p, $s) = @_;
    open my $fh, '>:raw', "$ROOT/$p" or die "无法写入 $p: $!";
    print $fh $s; close $fh;
}

my $shell = slurp_lf('src/ui/shell.html');
my $css   = slurp_lf('src/ui/style.css');
my $pdflib = slurp_lf('.build/vendor/pdf-lib.min.js');
my $tesseract = slurp_lf('.build/vendor/ocr/tesseract.min.js');

# 文本提取改为纯 pdf-lib（core/pdftext.js），Standard/Pro 不再内联 pdf.js 与 worker。
# Ultra 仅在扫描 PDF OCR 时才需要 pdf.js：pdf.min.js / pdf.worker.min.js 放入本地 OCR 包，
# 由 src/p1/ocr.js 按需注入，主 HTML 不再为未使用的 OCR 路径付出 320KB 固定体积。

# 各版本内联的模块与 feature flag
# limits：版本限制（单文件按档 1/3/5/10MB / 单批份数按档 20/100/300/500），按档注入 util.js 与界面提示
my %EDITIONS = (
    lite => {
        label => 'Lite 轻量版',
        price => '个人 ¥1 限时 / 企业 ¥99',
        accept => '.pdf',
        accept_hint => '支持数电发票 PDF',
        features => { extract => 0, formats => 0, pro => 0 },
        limits => { mb => 1, files => 20 },
        steps => { import => 1, layout => 2, preview => 3 },
        extra_html => '',
        js => [qw(core/util.js core/layout.js core/privacy.js core/importer.js core/crop.js core/pdfbox.js core/pdftext.js core/contentbox.js core/pdfengine.js core/export.js core/app.js)],
        libs => ['pdf-lib'],
        size_limit => 2 * 1024 * 1024,
    },
    standard => {
        label => 'Standard 标准版',
        price => '个人 ¥29 / 企业 ¥199',
        accept => '.pdf,.ofd,.xml,.jpg,.jpeg,.png,.webp',
        accept_hint => '支持 PDF / XML / PNG / JPG / WebP（OFD 请另存 PDF）',
        features => { extract => 1, formats => 1, pro => 0 },
        limits => { mb => 3, files => 100 },
        steps => { import => 1, layout => 2, preview => 3, finance => 4 },
        extra_html => <<'HTML',
<div class="xpanel">
  <h3 class="step" id="step-finance" data-step="__WCF_STEP_FINANCE__"><span class="step-no">__WCF_STEP_FINANCE__</span>财务交付（Standard）</h3>
  <div class="actions">
    <button type="button" id="btn-csv" class="btn">导出 CSV</button>
    <button type="button" id="btn-excel" class="btn">财务四表 Excel</button>
    <span class="sel-label">报销单模板</span>
    <select id="reimburse-tpl"><option value="expense">费用报销单</option><option value="travel">差旅费报销单</option></select>
    <button type="button" id="btn-reimburse" class="btn">生成报销单并预览</button>
    <button type="button" id="btn-reimburse-only" class="btn">仅下载报销单 PDF</button>
  </div>
  <div id="reimburse-result" class="reimburse-result" hidden>
    <span id="reimburse-summary" class="reimburse-summary"></span>
    <span class="reimburse-actions">
      <button type="button" id="btn-reimburse-download" class="mini-btn primary">下载合并 PDF</button>
      <button type="button" id="btn-reimburse-only-download" class="mini-btn">仅下载报销单</button>
      <button type="button" id="btn-reimburse-print" class="mini-btn">打印</button>
      <button type="button" id="btn-reimburse-view" class="mini-btn">查看预览</button>
    </span>
  </div>
  <p class="hint">信息提取覆盖金额/号码/日期/销方、发票类型（专票/普票）、项目名称与双分类（报税按税收分类编码口径、报销按费用科目口径）；分类以票面项目名称为第一判据，销方名称仅作兜底。火车票发票额外识别乘车人、车次、行程、票价。扫描件无文本层者不做识别，可直接拼版。</p>
</div>
HTML
        js => [qw(core/util.js core/layout.js core/privacy.js core/importer.js core/crop.js core/pdfbox.js core/pdftext.js core/contentbox.js core/pdfengine.js core/export.js
                  p1/extract.js p1/dedup.js p1/csv.js p1/excel.js p1/sortrename.js p1/formats.js p1/reimburse.js
                  core/app.js)],
        libs => ['pdf-lib'],
        size_limit => 5 * 1024 * 1024,
    },
    pro => {
        label => 'Pro 完整版',
        price => '个人 ¥49 / 企业 ¥299',
        accept => '.pdf,.ofd,.xml,.jpg,.jpeg,.png,.webp,.heic',
        accept_hint => '支持 PDF / XML / PNG / JPG / WebP / HEIC（OFD 请另存 PDF）',
        features => { extract => 1, formats => 1, pro => 1 },
        limits => { mb => 5, files => 300 },
        steps => { import => 1, layout => 2, preview => 3, finance => 4 },
        extra_html => <<'HTML',
<div class="xpanel">
  <h3 class="step" id="step-finance" data-step="__WCF_STEP_FINANCE__"><span class="step-no">__WCF_STEP_FINANCE__</span>财务交付（Pro）</h3>
  <div class="actions">
    <button type="button" id="btn-csv" class="btn">导出 CSV</button>
    <button type="button" id="btn-excel" class="btn">财务四表 Excel</button>
    <span class="sel-label">报销单模板</span>
    <select id="reimburse-tpl"><option value="expense">费用报销单</option><option value="travel">差旅费报销单</option></select>
    <button type="button" id="btn-reimburse" class="btn">生成报销单并预览</button>
    <button type="button" id="btn-reimburse-only" class="btn">仅下载报销单 PDF</button>
  </div>
  <div id="reimburse-result" class="reimburse-result" hidden>
    <span id="reimburse-summary" class="reimburse-summary"></span>
    <span class="reimburse-actions">
      <button type="button" id="btn-reimburse-download" class="mini-btn primary">下载合并 PDF</button>
      <button type="button" id="btn-reimburse-only-download" class="mini-btn">仅下载报销单</button>
      <button type="button" id="btn-reimburse-print" class="mini-btn">打印</button>
      <button type="button" id="btn-reimburse-view" class="mini-btn">查看预览</button>
    </span>
  </div>
  <p class="hint">Pro：一式两份、自动裁边、HEIC 扩展、报销单与发票合并打印、已合并发票自动跳过（仅存不可逆指纹）；XML 可识别入账。OFD 字段识别仅 Ultra 支持，导入 OFD 请另存 PDF 后参与拼版。</p>
</div>
HTML
        js => [qw(core/util.js core/layout.js core/privacy.js core/importer.js core/crop.js core/pdfbox.js core/pdftext.js core/contentbox.js core/pdfengine.js core/export.js
                  p1/extract.js p1/dedup.js p1/mergedlog.js p1/csv.js p1/excel.js p1/sortrename.js p1/formats.js p1/reimburse.js
                  core/app.js)],
        libs => ['pdf-lib'],
        size_limit => 10 * 1024 * 1024,
    },
    ultra => {
        label => 'Ultra OCR版',
        price => '个人 / 企业 咨询购买',
        accept => '.pdf,.ofd,.xml,.jpg,.jpeg,.png,.webp,.heic',
        accept_hint => '支持 PDF / OFD / XML / PNG / JPG / WebP / HEIC · 图片/扫描件可本地 OCR',
        features => { extract => 1, formats => 1, pro => 1, ofd => 1, ocr => 1 },
        limits => { mb => 10, files => 500 },
        steps => { ocr => 1, import => 2, layout => 3, preview => 4, finance => 5 },
        pre_html => <<'HTML',
<h3 class="step" id="step-ocr" data-step="__WCF_STEP_OCR__"><span class="step-no">__WCF_STEP_OCR__</span>加载本地 OCR 资源包<span class="pill cat">可选前置</span></h3>
<div class="ocr-prep">
  <div class="actions">
    <button type="button" id="btn-load-ocr-pack" class="btn">加载本地 OCR 资源包</button>
    <input type="file" id="ocr-pack-input" accept=".wcfpack" hidden>
    <span id="ocr-pack-status" class="hint">未加载 · 本地读入，不联网</span>
  </div>
  <p class="hint">OFD 字段识别；图片型 OFD、图片发票与无文本层 PDF 加载资源包后走本地 OCR，不写缓存、不联网。打印仍请从税务系统另存官方 PDF。</p>
</div>
HTML
        extra_html => <<'HTML',
<div class="xpanel">
  <h3 class="step" id="step-finance" data-step="__WCF_STEP_FINANCE__"><span class="step-no">__WCF_STEP_FINANCE__</span>财务交付（Ultra）</h3>
  <div class="actions">
    <button type="button" id="btn-csv" class="btn">导出 CSV</button>
    <button type="button" id="btn-excel" class="btn">财务四表 Excel</button>
    <span class="sel-label">报销单模板</span>
    <select id="reimburse-tpl"><option value="expense">费用报销单</option><option value="travel">差旅费报销单</option></select>
    <button type="button" id="btn-reimburse" class="btn">生成报销单并预览</button>
    <button type="button" id="btn-reimburse-only" class="btn">仅下载报销单 PDF</button>
  </div>
  <div id="reimburse-result" class="reimburse-result" hidden>
    <span id="reimburse-summary" class="reimburse-summary"></span>
    <span class="reimburse-actions">
      <button type="button" id="btn-reimburse-download" class="mini-btn primary">下载合并 PDF</button>
      <button type="button" id="btn-reimburse-only-download" class="mini-btn">仅下载报销单</button>
      <button type="button" id="btn-reimburse-print" class="mini-btn">打印</button>
      <button type="button" id="btn-reimburse-view" class="mini-btn">查看预览</button>
    </span>
  </div>
  <p class="hint">Ultra 包含 Pro 全部财务能力：CSV、财务四表 Excel、排序（列表头）、报销单与发票合并打印、已合并发票自动跳过。</p>
</div>
HTML
        js => [qw(core/util.js core/layout.js core/privacy.js core/importer.js core/crop.js core/pdfbox.js core/pdftext.js core/contentbox.js core/pdfengine.js core/export.js
                  p1/extract.js p1/dedup.js p1/mergedlog.js p1/csv.js p1/excel.js p1/sortrename.js p1/formats.js p1/reimburse.js p1/ofd.js p1/ocr.js
                  core/app.js)],
        libs => ['pdf-lib', 'tesseract'],
        size_limit => 2 * 1024 * 1024,
    },
);

my @lines;
for my $ed (qw(lite standard pro ultra)) {
    my $e = $EDITIONS{$ed};
    my $features_js = 'window.__WCF_FEATURES__=' . json_bool($e->{features}) . ';'
        . 'window.__WCF_LIMITS__=' . json_limits($e->{limits}) . ';'
        . 'window.__WCF_ALLOWED_EXTS__=' . json_str($e->{accept}) . ';';
    my $safe_pdflib = $pdflib; $safe_pdflib =~ s{</script}{<\\/script}gi;
    my $safe_tesseract = $tesseract; $safe_tesseract =~ s{</script}{<\\/script}gi;
    my $lib_js = '';
    $lib_js .= $safe_pdflib . "\n" if grep { $_ eq 'pdf-lib' } @{$e->{libs}};
    $lib_js .= $safe_tesseract . "\n" if grep { $_ eq 'tesseract' } @{$e->{libs}};
    my $app_js = "/* __WCF_APP_CODE_START__ */\n" . $features_js . "\n";
    for my $m (@{$e->{js}}) { $app_js .= "/* ==== $m ==== */\n" . slurp_lf("src/$m") . "\n"; }
    $app_js .= "/* __WCF_APP_CODE_END__ */\n";

    my $ed_shell = $shell;
    if (!$e->{features}{pro}) {
        # 一式两份为 Pro 能力：其他档移除控件，避免界面出现无效勾选框
        $ed_shell =~ s/[ \t]*<label><input type="checkbox" id="dup"> 一式两份<\/label>\r?\n//;
    }
    my $html = $ed_shell;
    my $sort_html = $e->{features}{extract}
        ? '<span class="sel-label">排序</span><select id="sort-key"><option value="date">按日期</option><option value="amount">按金额</option><option value="name">按文件名</option></select>'
        : '';
    my $filter_opts = $e->{features}{extract}
        ? '<label class="import-opt" title="识别完成后自动移除未检测到发票特征的文件（疑似非发票），并在提示区列出被排除的文件名"><input type="checkbox" id="autoFilter"> 导入后自动排除疑似非发票</label>'
        : '';
    if ($e->{features}{pro}) {
        # 已合并发票跳过为 Pro 及以上能力：本机只保存不可逆指纹，可一键清除
        $filter_opts .= '<label class="import-opt" title="生成拼版后在本机记录已合并发票的不可逆指纹；下次再导入同一批发票时自动跳过，不重复合并打印（不含票面内容，可一键清除）"><input type="checkbox" id="skipMerged" checked> 跳过已合并过的发票</label>'
            . '<button type="button" id="btn-clear-merged" class="linkbtn merged-clear" title="清除本机保存的已合并发票指纹记录">清除已合并记录（<span id="merged-count">0</span>）</button>';
    }
    my $filter_html = $filter_opts ? '<div class="import-opts">' . $filter_opts . '</div>' : '';
    my $pre_html = $e->{pre_html} || '';
    $html =~ s{/\*__WCF_CSS__\*/}{$css};
    $html =~ s{/\*__WCF_JS__\*/}{$lib_js\n$app_js};
    $html =~ s{<!--__WCF_EXTRA_PANELS__-->}{$e->{extra_html}}g;
    $html =~ s{<!--__WCF_OCR_PREP__-->}{$pre_html}g;
    $html =~ s{<!--__WCF_SORT_CONTROL__-->}{$sort_html}g;
    $html =~ s{<!--__WCF_FILTER_CONTROL__-->}{$filter_html}g;
    $html =~ s/__WCF_EDITION__/$e->{label}/g;
    $html =~ s/__WCF_PRICE__/$e->{price}/g;
    $html =~ s/__WCF_VERSION__/$VER/g;
    $html =~ s/__WCF_ACCEPT__/$e->{accept}/g;
    $html =~ s/__WCF_ACCEPT_HINT__/$e->{accept_hint}/g;
    $html =~ s/__WCF_MAXMB__/$e->{limits}{mb}/g;
    $html =~ s/__WCF_MAXFILES__/$e->{limits}{files}/g;
    for my $k (qw(import layout preview finance ocr)) {
        my $n = $e->{steps}{$k} || '';
        $html =~ s/__WCF_STEP_\U$k\E__/$n/g;
    }

    # 发版命名规则：四档 HTML 每次同时发布 2 份——
    # ① 带当日版本号后缀：dist/wangcai-fapiao-batch-print-<版本>-<VER>.html（归档/追溯）
    # ② 不带版本号后缀：dist/wangcai-fapiao-batch-print-<版本>.html（固定文件名，作为最新版覆盖）
    my $out = "dist/wangcai-fapiao-batch-print-$ed-$VER.html";
    my $latest = "dist/wangcai-fapiao-batch-print-$ed.html";
    writef($out, $html);
    writef($latest, $html);
    my $sz = -s "$ROOT/$out";
    my $sha = sha256_hex(slurp($out));
    my $ok = $sz <= $e->{size_limit} ? 'OK' : 'OVER';
    push @lines, sprintf("%-22s %9d bytes  limit=%9d  %-4s  sha256=%s", "$ed-$VER", $sz, $e->{size_limit}, $ok, $sha);
    push @lines, sprintf("%-22s %9d bytes  limit=%9d  %-4s  sha256=%s", "$ed(latest)", -s "$ROOT/$latest", $e->{size_limit}, $ok, sha256_hex(slurp($latest)));
    push @lines, "";
}
# 发版时同步 landing page 上的版本号（badge / 页脚），避免 landing 停留在旧版本
for my $lp (qw(docs/landing/index.html docs/landing/index-b.html docs/landing/index-c.html)) {
    next unless -f "$ROOT/$lp";
    my $s = slurp_lf($lp);
    my $n = ($s =~ s/v1\.0\.\d{4}\.\d{4}/$VER/g);
    if ($n) {
        writef($lp, $s);
        my $name = $lp; $name =~ s{.*/}{};
        push @lines, sprintf("%-22s %d version refs -> %s", "landing/$name", $n, $VER);
    }
}
my ($pack_sz, $pack_sha) = write_ocr_pack();
push @lines, sprintf("%-22s %9d bytes  limit=%9d  %-4s  sha256=%s", 'ocr-pack', $pack_sz, 0, 'OK', $pack_sha);
push @lines, "";
print "构建完成（$VER）：\n", join("\n", @lines), "\n";

sub gz {
    my ($data) = @_;
    my $out;
    # Time => 0 固定 gzip 头里的 mtime，保证同一源码反复构建得到同一 SHA-256
    gzip(\$data => \$out, Level => 9, Time => 0) or die "OCR 资源压缩失败\n";
    return $out;
}

sub write_ocr_pack {
    my @names = qw(manifest.json worker.min.js tesseract-core-simd-lstm.wasm.js tesseract-core-lstm.wasm.js chi_sim.traineddata.gz eng.traineddata.gz);
    my @entries;
    for my $n (@names) {
        my $p = ".build/vendor/ocr/$n";
        next if $n eq 'manifest.json' && !-f "$ROOT/$p";
        die "缺少 OCR 资源：$p\n" unless -f "$ROOT/$p";
        my $data = ($n =~ /\.gz$/) ? slurp($p) : slurp_lf($p);
        my $flag = ($n =~ /\.js$/) ? 1 : 0;  # traineddata.gz 本身已压缩，不重复 gzip
        $data = gz($data) if $flag;
        push @entries, [$n, $data, $flag];
    }
    for my $p (sort glob("$ROOT/.build/vendor/ocr/LICENSE*")) {
        my $n = $p; $n =~ s{.*/}{};
        push @entries, [$n, slurp_lf(".build/vendor/ocr/$n"), 0];
    }
    # pdf.js 与 worker 只在扫描 PDF OCR 时按需要从包内注入，不内联进 Ultra HTML
    for my $n ('pdf.worker.min.js', 'pdf.min.js') {
        push @entries, [$n, gz(slurp_lf(".build/vendor/$n")), 1];
    }
    my $out = 'WCFO' . pack('VV', 2, scalar @entries);
    for my $e (@entries) {
        my ($n, $d, $flag) = @$e;
        $out .= pack('v', length($n)) . $n . pack('C', $flag || 0) . pack('V', length($d)) . $d;
    }
    my $pack = "dist/wcf-ocr-pack-$VER.wcfpack";
    writef($pack, $out);
    return (-s "$ROOT/$pack", sha256_hex(slurp($pack)));
}

sub json_bool {
    my ($f) = @_;
    my @parts = map { "\"$_\":" . ($f->{$_} ? 'true' : 'false') } sort keys %$f;
    return '{' . join(',', @parts) . '}';
}

sub json_str {
    my ($s) = @_;
    $s =~ s/\\/\\\\/g; $s =~ s/"/\\"/g;
    return '"' . $s . '"';
}

sub json_limits {
    my ($l) = @_;
    return sprintf('{"maxFileBytes":%d,"maxFileMB":%d,"maxFiles":%d}',
        $l->{mb} * 1024 * 1024, $l->{mb}, $l->{files});
}
