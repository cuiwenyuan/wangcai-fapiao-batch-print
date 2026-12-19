#!/usr/bin/env perl
# 旺财发票打印助手 · 单文件 HTML 构建脚本
# 把 vendor 库与 src 模块按 feature flag 内联成 Lite/Standard/Pro 三个 HTML。
# 不依赖 Node.js —— 用 Perl 完成拼接、体积门禁与哈希。
use strict;
use warnings;
# 注意：不要 use utf8。本脚本以 :raw 字节方式读写所有文件；
# 若开启 use utf8，脚本内中文字面量会变成字符并与字节流混合，导致产物发生双重 UTF-8 编码（乱码）。
use File::Basename qw(dirname);
use Digest::SHA qw(sha256_hex);
my $ROOT = dirname(__FILE__);
my $VER  = 'v1.0.2026.12.19';

sub slurp {
    my ($p) = @_;
    open my $fh, '<:raw', "$ROOT/$p" or die "无法读取 $p: $!";
    local $/; my $s = <$fh>; close $fh; return $s;
}
sub writef {
    my ($p, $s) = @_;
    open my $fh, '>:raw', "$ROOT/$p" or die "无法写入 $p: $!";
    print $fh $s; close $fh;
}

my $shell = slurp('src/ui/shell.html');
my $css   = slurp('src/ui/style.css');
my $pdflib = slurp('.build/vendor/pdf-lib.min.js');

# 文本提取改为纯 pdf-lib（core/pdftext.js），不再内联 pdf.js 与 worker：
# 此前 Standard/Pro 各内联约 1.4MB 的 pdf.min.js + pdf.worker.min.js，仅用于 getTextContent，
# 剔除后两档体积从 ~2.0MB 降到 ~0.6MB（>50%），同时免去 worker 启动/拷贝开销。

# 各版本内联的模块与 feature flag
# limits：版本限制（单文件 MB / 单批份数），按档注入 util.js 与界面提示
my %EDITIONS = (
    lite => {
        label => 'Lite 轻量版',
        accept => '.pdf',
        features => { extract => 0, formats => 0, pro => 0 },
        limits => { mb => 2, files => 20 },
        extra_html => '',
        js => [qw(core/util.js core/layout.js core/privacy.js core/importer.js core/crop.js core/pdfbox.js core/pdftext.js core/contentbox.js core/pdfengine.js core/export.js core/app.js)],
        libs => ['pdf-lib'],
        size_limit => 2 * 1024 * 1024,
    },
    standard => {
        label => 'Standard 标准版',
        accept => '.pdf,.ofd,.xml,.jpg,.jpeg,.png,.webp',
        features => { extract => 1, formats => 1, pro => 0 },
        limits => { mb => 10, files => 100 },
        extra_html => <<'HTML',
<div class="xpanel">
  <h4>财务交付（Standard）</h4>
  <div class="actions">
    <button type="button" id="btn-csv" class="btn">导出 CSV</button>
    <button type="button" id="btn-excel" class="btn">财务三表 Excel</button>
    <span class="sel-label">排序</span>
    <select id="sort-key"><option value="date">按日期</option><option value="amount">按金额</option><option value="name">按文件名</option></select>
    <span class="sel-label">报销单模板</span>
    <select id="reimburse-tpl"><option value="expense">费用报销单</option><option value="travel">差旅费报销单</option></select>
    <button type="button" id="btn-reimburse" class="btn">生成报销单</button>
  </div>
  <p class="hint">信息提取覆盖金额/号码/日期/销方；火车票发票额外识别乘车人、车次、行程、票价。扫描件无文本层者不做识别，可直接拼版。</p>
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
        accept => '.pdf,.ofd,.xml,.jpg,.jpeg,.png,.webp,.heic',
        features => { extract => 1, formats => 1, pro => 1 },
        limits => { mb => 25, files => 300 },
        extra_html => <<'HTML',
<div class="xpanel">
  <h4>财务交付（Pro）</h4>
  <div class="actions">
    <button type="button" id="btn-csv" class="btn">导出 CSV</button>
    <button type="button" id="btn-excel" class="btn">财务三表 Excel</button>
    <span class="sel-label">排序</span>
    <select id="sort-key"><option value="date">按日期</option><option value="amount">按金额</option><option value="name">按文件名</option></select>
    <span class="sel-label">报销单模板</span>
    <select id="reimburse-tpl"><option value="expense">费用报销单</option><option value="travel">差旅费报销单</option></select>
    <button type="button" id="btn-reimburse" class="btn">生成报销单</button>
  </div>
  <p class="hint">Pro：一式两份、自动裁边、OFD/HEIC 扩展、报销单与发票合并打印。OFD 走页面图像路线，不保留文字层与签章。</p>
</div>
HTML
        js => [qw(core/util.js core/layout.js core/privacy.js core/importer.js core/crop.js core/pdfbox.js core/pdftext.js core/contentbox.js core/pdfengine.js core/export.js
                  p1/extract.js p1/dedup.js p1/csv.js p1/excel.js p1/sortrename.js p1/formats.js p1/reimburse.js
                  core/app.js)],
        libs => ['pdf-lib'],
        size_limit => 10 * 1024 * 1024,
    },
);

my @lines;
for my $ed (qw(lite standard pro)) {
    my $e = $EDITIONS{$ed};
    my $features_js = 'window.__WCF_FEATURES__=' . json_bool($e->{features}) . ';'
        . 'window.__WCF_LIMITS__=' . json_limits($e->{limits}) . ';'
        . 'window.__WCF_ALLOWED_EXTS__=' . json_str($e->{accept}) . ';';
    my $safe_pdflib = $pdflib; $safe_pdflib =~ s{</script}{<\\/script}gi;
    my $lib_js = '';
    $lib_js .= $safe_pdflib . "\n" if grep { $_ eq 'pdf-lib' } @{$e->{libs}};
    my $app_js = "/* __WCF_APP_CODE_START__ */\n" . $features_js . "\n";
    for my $m (@{$e->{js}}) { $app_js .= "/* ==== $m ==== */\n" . slurp("src/$m") . "\n"; }
    $app_js .= "/* __WCF_APP_CODE_END__ */\n";

    my $ed_shell = $shell;
    if (!$e->{features}{pro}) {
        # 一式两份为 Pro 能力：其他档移除控件，避免界面出现无效勾选框
        $ed_shell =~ s/[ \t]*<label><input type="checkbox" id="dup"> 一式两份<\/label>\r?\n//;
    }
    my $html = $ed_shell;
    $html =~ s{/\*__WCF_CSS__\*/}{$css};
    $html =~ s{/\*__WCF_JS__\*/}{$lib_js\n$app_js};
    $html =~ s{<!--__WCF_EXTRA_PANELS__-->}{$e->{extra_html}}g;
    $html =~ s/__WCF_EDITION__/$e->{label}/g;
    $html =~ s/__WCF_VERSION__/$VER/g;
    $html =~ s/__WCF_ACCEPT__/$e->{accept}/g;
    $html =~ s/__WCF_MAXMB__/$e->{limits}{mb}/g;
    $html =~ s/__WCF_MAXFILES__/$e->{limits}{files}/g;

    my $out = "dist/wangcai-fapiao-batch-print-$ed.html";
    writef($out, $html);
    my $sz = -s "$ROOT/$out";
    my $sha = sha256_hex(slurp($out));
    my $ok = $sz <= $e->{size_limit} ? 'OK' : 'OVER';
    push @lines, sprintf("%-10s %9d bytes  limit=%9d  %-4s  sha256=%s", $ed, $sz, $e->{size_limit}, $ok, $sha);
    push @lines, "";
}
print "构建完成（$VER）：\n", join("\n", @lines), "\n";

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
