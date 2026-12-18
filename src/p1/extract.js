/* 信息提取（FR-06）
 * 从 PDF 文本层提取：金额、发票号码、日期、销方；
 * 火车票发票（铁路电子客票发票）额外提取：乘车人、车次、行程区间、票价。
 * 打车/网约车发票（滴滴等旅客运输服务数电普票）仅标记 isRide，不与火车票混判。
 * 说明：无文本层时返回空并在 UI 提示（Lite 不做识别）。 */
(function (global) {
  'use strict';
  var WCF = global.WCF || (global.WCF = {});

  var PATTERNS = {
    amount: [/(?:价税合计|合计金额|小写)[^\d]{0,12}([\d,]+\.\d{2})/, /[¥￥]\s*([\d,]+\.\d{2})/],
    number: [/(?:发票号码|票号)[^\d]{0,6}(\d{8,20})/, /\b(\d{20})\b/],
    code: [/发票代码[^\d]{0,6}(\d{10,12})/],
    date: [/(开票日期|日期)[^\d]{0,6}(\d{4})[-年/](\d{1,2})[-月/](\d{1,2})/],
    /* 角色名称截到下一个标签/空白，避免把「统一社会信用代码/纳税人识别号」一并吞进名称 */
    seller: [
      /销售方[^\n]{0,4}名称[：:]\s*([^\s\n]{2,40}?)(?=统一社会信用代码|纳税人识别号|名称[：:]|地址|电话|开户行|\s|$)/,
      /销方[：:]\s*([^\s\n]{2,40}?)(?=统一社会信用代码|纳税人识别号|名称[：:]|地址|电话|开户行|\s|$)/
    ],
    buyer: [
      /购买方[^\n]{0,4}名称[：:]\s*([^\s\n]{2,40}?)(?=统一社会信用代码|纳税人识别号|名称[：:]|地址|电话|开户行|\s|$)/,
      /购方[：:]\s*([^\s\n]{2,40}?)(?=统一社会信用代码|纳税人识别号|名称[：:]|地址|电话|开户行|\s|$)/
    ],
    /* 懒惰截取 + 关键词前瞻：CJK 压缩后「乘车人张三车次」连写，防止人名多吃「车次」 */
    passenger: [/(?:乘车人|旅客姓名|出行人)[：:\s]*([^\s\n]{2,20}?)(?=$|[\s\n]|车次|车次号|行程|区间|票价|座位|身份证|日期)/],
    train: [/(?:车次|车次号)[：:\s]*([A-Za-z0-9]{2,6})/, /\b([GDCZTK]\d{1,4})\b/],
    route: [/(?:行程|区间)[：:\s]*([^\s\n]{2,40}?[-—→至][^\s\n]{2,40})/],
    fare: [/(?:票价|金额)[：:¥￥\s]*([\d,]+\.\d{2})/]
  };

  function first(text, keys) {
    for (var i = 0; i < keys.length; i++) {
      var pats = PATTERNS[keys[i]] || [];
      for (var j = 0; j < pats.length; j++) {
        var m = text.match(pats[j]);
        if (m) return m;
      }
    }
    return null;
  }

  function num(str) { return str ? parseFloat(String(str).replace(/,/g, '')) : null; }

  /* 数电票文本层常把中文逐字加空格（如「价 税 合 计」「销 售 方 信 息」），
     导致所有含中文关键字的正则失效（滴滴发票金额曾因此提不出）。
     匹配前把「CJK/CJK标点 空格 CJK/CJK标点」之间的空格压缩掉；
     数字、拉丁字母旁的空格保留，不影响 车次 G101 / ¥1,234.56 类匹配。 */
  function stripCjkSpaces(s) {
    return s.replace(/([\u4e00-\u9fff\u3000-\u303f\uff00-\uffef])\s+(?=[\u4e00-\u9fff\u3000-\u303f\uff00-\uffef])/g, '$1');
  }

  /**
   * 从文本解析发票字段。
   * @param {string} text PDF 文本层
   * @returns {object} {amount,number,code,date,seller,buyer,passenger,train,route,fare,isTrain,isRide}
   */
  function parseText(text) {
    text = stripCjkSpaces(String(text || ''));
    var out = {
      amount: null, number: null, code: null, date: null, seller: null, buyer: null,
      isTrain: false, isRide: false, passenger: null, train: null, route: null, fare: null
    };
    var m;
    if ((m = first(text, ['amount']))) out.amount = num(m[1]);
    if ((m = first(text, ['number']))) out.number = m[1];
    if ((m = first(text, ['code']))) out.code = m[1];
    if ((m = first(text, ['date']))) out.date = m[2] + '-' + String(m[3]).padStart(2, '0') + '-' + String(m[4]).padStart(2, '0');

    /* 打车/网约车（滴滴等）：数电普票标题为「旅客运输服务」，行程含 出租车/出行人，
       必须先于火车票判定，避免宽泛词误判（用户滴滴发票曾被判为火车票）。 */
    var isRide = /滴滴|出租车|网约车|交通运输服务|出行人/.test(text);
    /* 火车票只认铁路模板强特征（铁路电子客票/中国铁路/检票口/火车票/车次），
       不再用 乘车人/旅客运输 等泛词判定。 */
    var isTrain = !isRide &&
      (/铁路电子客票|中国铁路|铁路旅客|检票口|火车票/.test(text) || /车次/.test(text));
    if (isTrain) {
      out.isTrain = true;
      if ((m = first(text, ['passenger']))) out.passenger = m[1];
      if ((m = first(text, ['train']))) out.train = m[1];
      if ((m = first(text, ['route']))) out.route = m[1];
      if ((m = first(text, ['fare']))) out.fare = num(m[1]);
      if (out.amount == null) out.amount = out.fare;
    }
    if (isRide) out.isRide = true;
    if (!isTrain) {
      if ((m = first(text, ['seller']))) out.seller = m[1];
      if ((m = first(text, ['buyer']))) out.buyer = m[1];
    }
    return out;
  }

  WCF.Extract = { parseText: parseText, PATTERNS: PATTERNS };
})(typeof window !== 'undefined' ? window : globalThis);
