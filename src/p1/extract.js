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
    number: [/(?:发票号码|票号)[^\d]{0,6}(\d{8,20})/, /(?:^|[^\d])(\d{20})/],
    code: [/发票代码[^\d]{0,6}(\d{10,12})/],
    date: [
      /(开票日期|日期)[^\d]{0,6}(\d{4})[-年/](\d{1,2})[-月/](\d{1,2})/,
      /(20\d{2})年(\d{1,2})月(\d{1,2})日/,
      /\b(20\d{2})\s{1,4}(\d{1,2})\s{1,4}(\d{1,2})\b/
    ],
    /* 角色名称截到下一个标签/空白，避免把「统一社会信用代码/纳税人识别号」一并吞进名称；
       角色标签与「名称」之间不再允许跨过另一角色标签，避免把对方公司名误认成销方/购买方 */
    seller: [
      /* 先锚定公司后缀，避免把紧随其后的「通行费/住宿费/办公用品」吞进销方名；
         贪婪回溯取最长合法公司名（如「中国移动通信集团北京有限公司」不被「集团」截断），
         否定前瞻限制不跨过另一角色/信用代码标签 */
      /销售方(?:信息)?名称[：:]\s*((?:(?!销售方|购买方|销方|购方|名称|统一社会信用代码|纳税人识别号|地址|电话|开户行).){2,40}(?:股份有限公司|有限责任公司|有限公司|事务所|合作社|医院|酒店|宾馆|集团|公司|工厂|商店|中心))/,
      /销方(?:名称)?[：:]\s*((?:(?!销售方|购买方|销方|购方|名称|统一社会信用代码|纳税人识别号|地址|电话|开户行).){2,40}(?:股份有限公司|有限责任公司|有限公司|事务所|合作社|医院|酒店|宾馆|集团|公司|工厂|商店|中心))/,
      /销售方(?:信息)?名称[：:]\s*([^\s\n]{2,40}?)(?=统一社会信用代码|纳税人识别号|名称[：:]|销售方|购买方|销方|购方|地址|电话|开户行|项目名称|货物或应税劳务|商品名称|价税合计|合计金额|发票号码|开票日期|税额|金额|[¥￥\d]|\s|$)/,
      /销方(?:名称)?[：:]\s*([^\s\n]{2,40}?)(?=统一社会信用代码|纳税人识别号|名称[：:]|销售方|购买方|销方|购方|地址|电话|开户行|项目名称|货物或应税劳务|商品名称|价税合计|合计金额|发票号码|开票日期|税额|金额|[¥￥\d]|\s|$)/
    ],
    buyer: [
      /* 先锚定企业/机构后缀，避免把紧随其后的「办公用品/餐饮费」吞进购买方名；
         用否定前瞻逐字推进，绝不跨过下一角色标签或信用代码标签 */
      /购买方(?:信息)?名称[：:]\s*((?:(?!销售方|购买方|销方|购方|名称|统一社会信用代码|纳税人识别号|地址|电话|开户行).){2,40}(?:股份有限公司|有限责任公司|有限公司|旅行社|航空公司|事务所|合作社|医院|酒店|宾馆|集团|公司|工厂|商店|中心|大学|学院|研究院|银行|分行|支行|学校))/,
      /购方(?:名称)?[：:]\s*((?:(?!销售方|购买方|销方|购方|名称|统一社会信用代码|纳税人识别号|地址|电话|开户行).){2,40}(?:股份有限公司|有限责任公司|有限公司|旅行社|航空公司|事务所|合作社|医院|酒店|宾馆|集团|公司|工厂|商店|中心|大学|学院|研究院|银行|分行|支行|学校))/,
      /购买方(?:信息)?名称[：:]\s*([^\s\n]{2,40}?)(?=统一社会信用代码|纳税人识别号|名称[：:]|销售方|购买方|销方|购方|地址|电话|开户行|项目名称|货物或应税劳务|商品名称|价税合计|合计金额|发票号码|开票日期|税额|金额|[¥￥\d]|\s|$)/,
      /购方(?:名称)?[：:]\s*([^\s\n]{2,40}?)(?=统一社会信用代码|纳税人识别号|名称[：:]|销售方|购买方|销方|购方|地址|电话|开户行|项目名称|货物或应税劳务|商品名称|价税合计|合计金额|发票号码|开票日期|税额|金额|[¥￥\d]|\s|$)/
    ],
    /* 懒惰截取 + 关键词前瞻：CJK 压缩后「乘车人张三车次」连写，防止人名多吃「车次」 */
    passenger: [/(?:乘车人|旅客姓名|旅客|出行人)[：:\s]*([^\s\n]{2,20}?)(?=$|[\s\n]|车次|航班|行程|区间|票价|座位|身份证|日期)/],
    train: [/(?:车次|车次号)[：:\s]*([A-Za-z0-9]{2,6})/, /\b([GDCZTK]\d{1,4})\b/],
    flight: [/(?:航班号|航班)[：:\s]*([A-Z0-9]{2,6})/, /\b(?:[A-Z]{2}\d{2,4}|\d[A-Z]\d{3,4})\b/],
    route: [/(?:行程|区间|航线)[：:\s]*([^\s\n]{2,40}?[-—→至][^\s\n]{2,40})/],
    fare: [/(?:票价|金额)[：:¥￥\s]*([\d,]+\.\d{2})/],
    fuelFee: [/(?:燃油附加费|燃油费)[：:¥￥\s]*([\d,]+\.\d{2})/],
    civilFund: [/(?:民航发展基金)[：:¥￥\s]*([\d,]+\.\d{2})/],
    tax: [/(?:增值税税额|税额)[：:¥￥\s]*([\d,]+\.\d{2})/],
    vin: [/(?:车辆识别代号|车架号码)[：:\s]*([A-Z0-9]{17})/]
  };

  /* ══ 双分类体系 ══
     口径一「报销用途」REIMBURSE_CATEGORIES：按企业费用科目精细分类（34 类），供 CSV/Excel/报销单归集。
     口径二「报税用途」TAX_CATEGORIES：按《商品和服务税收分类编码》六大类 + 2026 年
       「生产生活服务」合并后的细分口径归类（财政部 税务总局公告 2026 年第 9 号）。
     判据优先级：票面项目名称（*税收分类简称*具体品名）→ 票面正文（剔除销购方）→ 销方名称强绑定兜底。
     绝不让「餐饮/酒店/医院/百货」等销方行业词压过票面实际品名。 */

  var REIMBURSE_CATEGORIES = {
    TRAIN: '交通-铁路', RAIL: '交通-铁路', RIDE: '交通-打车', FLIGHT: '交通-飞机',
    BUS: '交通-公交客运', FUEL: '交通-加油', TOLL: '交通-通行费', FREIGHT: '交通-货运',
    VEHICLE: '车辆-停车维保',
    LODGING: '住宿费', DINING: '餐饮费', DRINK: '酒水饮料',
    TRAVEL: '旅游/娱乐', ENTERTAIN: '业务招待/礼品',
    OFFICE: '办公/采购', TELECOM: '通讯费', EXPRESS: '快递物流',
    UTILITY: '水电燃气/物业', PRINTING: '印刷/广告/设计', MEETING: '会议/展览',
    CLEANING: '保洁/绿化/家政',
    IT: '技术服务/软件', CONSULT: '咨询/鉴证/审计', RENT: '租赁费',
    HR: '人力资源/培训', FINANCE: '金融/保险',
    MOTOR: '车辆-机动车', USEDCAR: '车辆-二手车',
    CONSTRUCTION: '建筑服务', PROPERTY: '不动产', AGRICULTURE: '农产品',
    MEDICAL: '医疗', WELFARE: '职工福利',
    OTHER: '其他'
  };
  var CATEGORIES = REIMBURSE_CATEGORIES; /* 兼容旧调用名 */

  /* 规则顺序即优先级：具体品名在前，泛用词在后；仅作用于项目名称与正文，不含销方名。 */
  var REIMBURSE_RULES = [
    { category: REIMBURSE_CATEGORIES.FLIGHT, label: '航空运输发票', re: /机票|航空|民航|航班|飞机|客票行程单|电子客票行程单/ },
    { category: REIMBURSE_CATEGORIES.RAIL, label: '铁路电子客票发票', re: /铁路电子客票|中国铁路|铁路旅客|检票口|火车票|车次/ },
    { category: REIMBURSE_CATEGORIES.RIDE, label: '打车发票', re: /滴滴|出租车|网约车|交通运输服务|出行人/ },
    { category: REIMBURSE_CATEGORIES.DRINK, label: '酒水饮料发票', re: /酒水|白酒|啤酒|红酒|葡萄酒|黄酒|洋酒|酒类|饮料|矿泉水|纯净水|苏打水|果汁|碳酸饮料|茶饮料|咖啡|茶叶|卷烟|香烟/ },
    { category: REIMBURSE_CATEGORIES.DINING, label: '餐饮费发票', re: /餐饮|餐费|伙食|宴会|用餐|外卖|小吃|糕点|面包|食品/ },
    { category: REIMBURSE_CATEGORIES.LODGING, label: '住宿费发票', re: /住宿|客房|房费|宾馆|酒店住宿/ },
    { category: REIMBURSE_CATEGORIES.BUS, label: '公交客运发票', re: /公交|地铁|轻轨|轮渡|长途汽车|班车|一卡通|旅客运输服务/ },
    { category: REIMBURSE_CATEGORIES.FUEL, label: '加油发票', re: /加油|汽油|柴油|成品油|燃油|润滑油/ },
    { category: REIMBURSE_CATEGORIES.TOLL, label: '通行费发票', re: /通行费|过路费|过桥费|高速公路|ETC|收费站/ },
    { category: REIMBURSE_CATEGORIES.FREIGHT, label: '货物运输发票', re: /货物运输|货运|物流服务|运输服务|运费/ },
    { category: REIMBURSE_CATEGORIES.VEHICLE, label: '车辆停车维保发票', re: /停车|车位|洗车|保养|维修|修理|汽车美容|救援|拖车|代驾|车险/ },
    { category: REIMBURSE_CATEGORIES.USEDCAR, label: '二手车发票', re: /二手车|旧机动车/ },
    { category: REIMBURSE_CATEGORIES.MOTOR, label: '机动车发票', re: /机动车|车辆识别代号|车架号码|汽车销售/ },
    { category: REIMBURSE_CATEGORIES.EXPRESS, label: '快递物流发票', re: /快递|收派|仓储|装卸|搬运|邮政/ },
    { category: REIMBURSE_CATEGORIES.TELECOM, label: '通讯费发票', re: /通信服务|电信服务|话费|宽带|手机费|流量费|蜂窝移动/ },
    { category: REIMBURSE_CATEGORIES.UTILITY, label: '水电燃气/物业发票', re: /水费|电费|燃气|天然气|取暖|供暖|物业|水电/ },
    { category: REIMBURSE_CATEGORIES.PRINTING, label: '印刷广告设计发票', re: /印刷|打印服务|打印费|复印|广告|设计|制作|宣传|灯箱|喷绘/ },
    { category: REIMBURSE_CATEGORIES.MEETING, label: '会议展览发票', re: /会议|会展|会务|展览|展厅/ },
    { category: REIMBURSE_CATEGORIES.CLEANING, label: '保洁绿化家政发票', re: /保洁|绿化|家政|垃圾清运|保安|清扫/ },
    { category: REIMBURSE_CATEGORIES.IT, label: '技术服务/软件发票', re: /技术服务|技术开发|研发|软件|信息系统|信息技术|数据处理|云服务/ },
    { category: REIMBURSE_CATEGORIES.CONSULT, label: '咨询鉴证审计发票', re: /咨询|鉴证|审计|评估|验资|法律|税务服务|顾问|代理服务/ },
    { category: REIMBURSE_CATEGORIES.HR, label: '人力资源/培训发票', re: /人力资源|劳务派遣|招聘|培训|教育|考试/ },
    { category: REIMBURSE_CATEGORIES.FINANCE, label: '金融保险发票', re: /金融服务|手续费|利息|保险费|担保/ },
    { category: REIMBURSE_CATEGORIES.PROPERTY, label: '不动产发票', re: /不动产|房屋租赁|物业费|房租|销售不动产|土地使用权/ },
    { category: REIMBURSE_CATEGORIES.RENT, label: '租赁费发票', re: /租赁|租金|租车|设备租赁/ },
    { category: REIMBURSE_CATEGORIES.CONSTRUCTION, label: '建筑服务发票', re: /建筑服务|工程施工|建筑装饰|工程款|安装服务|修缮服务/ },
    { category: REIMBURSE_CATEGORIES.AGRICULTURE, label: '农产品发票', re: /农产品|粮食|蔬菜|水果|畜禽|自产农产品/ },
    { category: REIMBURSE_CATEGORIES.MEDICAL, label: '医疗发票', re: /医疗|医院|门诊|挂号|药品|药店|诊疗|体检/ },
    { category: REIMBURSE_CATEGORIES.WELFARE, label: '职工福利发票', re: /职工福利|福利品|工会|节日礼品|慰问/ },
    { category: REIMBURSE_CATEGORIES.ENTERTAIN, label: '业务招待/礼品发票', re: /业务招待|礼品|礼盒|招待|馈赠/ },
    { category: REIMBURSE_CATEGORIES.TRAVEL, label: '旅游娱乐发票', re: /旅游|娱乐|KTV|棋牌|门票|游乐|团建/ },
    { category: REIMBURSE_CATEGORIES.OFFICE, label: '办公采购发票', re: /办公用品|文具|打印纸|耗材|电脑|计算机|电子设备|家具|日用品|超市|百货|采购|网络购物/ }
  ];
  var CATEGORY_RULES = REIMBURSE_RULES;

  /* 销方兜底：仅保留与业务强绑定的企业词，绝不把「餐饮/酒店/医院/百货/超市」当分类依据 */
  var SELLER_FALLBACK = [
    { category: REIMBURSE_CATEGORIES.FUEL, re: /中国石化|中石化|中国石油|中石油|壳牌|shell|\bbp\b|加油站/i },
    { category: REIMBURSE_CATEGORIES.TELECOM, re: /中国移动|中国联通|中国电信|中国广电/ },
    { category: REIMBURSE_CATEGORIES.MEDICAL, re: /医院|诊所|药房|药店/ }
  ];

  /* ══ 报税用途：商品和服务税收分类编码口径（六大类 + 2026 生产生活服务细分） ══ */
  var TAX_CATEGORIES = {
    GOODS: '货物', LABOR: '劳务', SERVICE: '销售服务',
    INTANGIBLE: '无形资产', REALTY: '不动产', NONTAX: '不征税项目'
  };
  var TAX_SHORTHAND = [
    { re: /生产生活服务|现代服务|生活服务/, major: TAX_CATEGORIES.SERVICE, minor: '生产生活服务' },
    { re: /交通运输服务/, major: TAX_CATEGORIES.SERVICE, minor: '交通运输服务' },
    { re: /邮政服务/, major: TAX_CATEGORIES.SERVICE, minor: '邮政服务' },
    { re: /电信服务/, major: TAX_CATEGORIES.SERVICE, minor: '电信服务' },
    { re: /建筑服务/, major: TAX_CATEGORIES.SERVICE, minor: '建筑服务' },
    { re: /金融服务/, major: TAX_CATEGORIES.SERVICE, minor: '金融服务' },
    { re: /研发和技术服务|信息技术服务|文化创意服务|物流辅助服务|租赁服务|鉴证咨询服务|广播影视服务|商务辅助服务|文化体育服务|教育医疗服务|旅游娱乐服务|餐饮住宿服务|居民日常服务|加工修理修配服务/,
      major: TAX_CATEGORIES.SERVICE, minor: '生产生活服务' },
    { re: /加工修理修配劳务|劳务/, major: TAX_CATEGORIES.LABOR, minor: '加工修理修配劳务' },
    { re: /无形资产/, major: TAX_CATEGORIES.INTANGIBLE, minor: '无形资产' },
    { re: /不动产|销售不动产/, major: TAX_CATEGORIES.REALTY, minor: '不动产' },
    { re: /不征税|未发生销售行为/, major: TAX_CATEGORIES.NONTAX, minor: '不征税项目' }
  ];
  /* 2026 起票面简称统一为「生产生活服务」，细分须由具体品名判断 */
  var TAX_DETAIL_RULES = [
    { re: /餐饮|住宿|餐费|住宿费|客房/, detail: '餐饮住宿服务' },
    { re: /研发|技术开发|技术服务/, detail: '研发和技术服务' },
    { re: /软件|信息技术|信息系统|数据处理/, detail: '信息技术服务' },
    { re: /广告|设计|文化创意|会展|会议展览|摄影/, detail: '文化创意服务' },
    { re: /物流|仓储|装卸|收派/, detail: '物流辅助服务' },
    { re: /租赁|房租/, detail: '租赁服务' },
    { re: /咨询|鉴证|审计|评估|法律/, detail: '鉴证咨询服务' },
    { re: /广播|影视/, detail: '广播影视服务' },
    { re: /人力资源|劳务派遣|经纪代理|商务辅助/, detail: '商务辅助服务' },
    { re: /体育|健身|文化/, detail: '文化体育服务' },
    { re: /教育|培训|医疗|诊疗|医院/, detail: '教育医疗服务' },
    { re: /旅游|娱乐|KTV|门票/, detail: '旅游娱乐服务' },
    { re: /保洁|家政|绿化|居民日常|垃圾清运/, detail: '居民日常服务' },
    { re: /加工|修理|修配|维修/, detail: '加工修理修配服务' }
  ];
  var TAX_GOODS_RULES = [
    { re: /酒|饮料|矿泉水|果汁|茶叶|咖啡|食品|糕点/, detail: '食品饮料烟酒' },
    { re: /汽油|柴油|成品油|润滑油/, detail: '成品油' },
    { re: /农产品|蔬菜|水果|粮食|畜禽/, detail: '农产品' },
    { re: /办公用品|文具|打印纸|耗材|电脑|计算机|电子设备/, detail: '办公用品及电子设备' },
    { re: /机动车|汽车|零配件|二手车/, detail: '汽车及零配件' },
    { re: /建材|水泥|钢材|砂石/, detail: '建筑材料' }
  ];

  /* 抽取数电票「*税收分类简称*具体品名」；兼容 XML / 标签式 / 纯文本 */
  function parseItem(text, xmlItem) {
    var s = stripCjkSpaces(String(text || ''));
    var shorthands = [], names = [], raws = [];
    var re = /\*([^*\n]{1,24})\*([^\n*]{1,80})/g, m;
    while ((m = re.exec(s))) {
      shorthands.push(m[1].trim()); names.push(m[2].trim());
      raws.push('*' + m[1] + '*' + m[2]);
    }
    if (!names.length && xmlItem) {
      var xi = String(xmlItem || '').trim();
      var xm = xi.match(/^\*([^*]+)\*(.+)$/);
      if (xm) { shorthands.push(xm[1].trim()); names.push(xm[2].trim()); }
      else names.push(xi);
    }
    if (!names.length) {
      var labeled = s.match(/(?:项目名称|货物或应税劳务、服务名称|商品名称)[：:\s]*([^\n]{1,80})/);
      if (labeled) names.push(labeled[1].trim());
    }
    return { item: names.join('；'), shorthand: shorthands[0] || '',
      shorthands: shorthands, raw: raws.join('；') };
  }

  function matchFirst(rules, text) {
    for (var i = 0; i < rules.length; i++) {
      if (rules[i].re.test(text)) return rules[i];
    }
    return null;
  }

  /* 报税分类：优先票面简称 → 具体品名 → 正文 */
  function classifyTax(parsed, text, rec) {
    rec = rec || {};
    var item = String((parsed && parsed.item) || rec.item || '');
    var shorthand = String((parsed && parsed.shorthand) || rec.taxShorthand || '');
    var body = stripCjkSpaces(String(text || ''));
    var sRule = shorthand ? matchFirst(TAX_SHORTHAND, shorthand) : null;
    if (sRule) {
      var detail = matchFirst(TAX_DETAIL_RULES, item + ' ' + body);
      if (detail) return sRule.major + '-' + sRule.minor + '-' + detail.detail;
      var g = matchFirst(TAX_GOODS_RULES, item + ' ' + body);
      if (g) return sRule.major + '-' + g.detail;
      return sRule.major + '-' + sRule.minor;
    }
    var g1 = matchFirst(TAX_GOODS_RULES, item || body);
    if (g1) return TAX_CATEGORIES.GOODS + '-' + g1.detail;
    if (!item) {
      var d = matchFirst(TAX_DETAIL_RULES, body);
      if (d) return TAX_CATEGORIES.SERVICE + '-生产生活服务-' + d.detail;
    }
    if (rec.isTrain || rec.isFlight || rec.isRide) return TAX_CATEGORIES.SERVICE + '-交通运输服务';
    return TAX_CATEGORIES.SERVICE + '-生产生活服务';
  }

  function categoryOf(rec) {
    rec = rec || {};
    if (rec.isTrain) return REIMBURSE_CATEGORIES.TRAIN;
    if (rec.isRide) return REIMBURSE_CATEGORIES.RIDE;
    if (rec.isFlight) return REIMBURSE_CATEGORIES.FLIGHT;
    return rec.category || REIMBURSE_CATEGORIES.OTHER;
  }

  function categoryLabel(rec) {
    rec = rec || {};
    var cat = categoryOf(rec);
    if (cat === REIMBURSE_CATEGORIES.TRAIN) return '铁路电子客票' + (rec.train ? '/' + rec.train : '');
    if (cat === REIMBURSE_CATEGORIES.RIDE) return '打车发票';
    if (cat === REIMBURSE_CATEGORIES.FLIGHT) return '航空运输发票';
    for (var i = 0; i < REIMBURSE_RULES.length; i++) {
      if (REIMBURSE_RULES[i].category === cat) return REIMBURSE_RULES[i].label;
    }
    return cat === REIMBURSE_CATEGORIES.OTHER ? '增值税数电票' : cat;
  }

  /* 报销分类：项目名优先，正文其次（剔除销购方），销方名只做强绑定兜底 */
  function classify(text, seller, buyer, item) {
    var v = function (s) { return stripCjkSpaces(String(s || '')); };
    var it = v(item);
    var hit = it ? matchFirst(REIMBURSE_RULES, it) : null;
    if (hit) return hit.category;
    var body = v(text);
    if (buyer) body = body.split(v(buyer)).join(' ');
    if (seller) body = body.split(v(seller)).join(' ');
    hit = matchFirst(REIMBURSE_RULES, body);
    if (hit) return hit.category;
    hit = seller ? matchFirst(SELLER_FALLBACK, v(seller)) : null;
    return hit ? hit.category : REIMBURSE_CATEGORIES.OTHER;
  }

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

  function pad2(n) { return String(n).padStart(2, '0'); }

  /* 金额回退：数电票常把「金额/税额/价税合计」连续列出但中文标签与数值分离，
     优先带「价税合计/小写」的数值；取不到时取所有 ¥ 金额中的最大值（合计必然最大）。 */
  function parseAmount(text) {
    var m = text.match(PATTERNS.amount[0]);
    if (m) return num(m[1]);
    var all = text.match(/[¥￥]\s*([\d,]+\.\d{2})/g) || [];
    var vals = [];
    for (var i = 0; i < all.length; i++) vals.push(num(all[i].replace(/[¥￥\s]/g, '')));
    vals = vals.filter(function (v) { return v != null && isFinite(v); });
    if (vals.length) return Math.max.apply(null, vals);
    m = text.match(PATTERNS.amount[1]);
    return m ? num(m[1]) : null;
  }

  function parseDate(text) {
    var m = text.match(PATTERNS.date[0]);
    if (m) return m[2] + '-' + pad2(m[3]) + '-' + pad2(m[4]);
    m = text.match(PATTERNS.date[1]);
    if (m) return m[1] + '-' + pad2(m[2]) + '-' + pad2(m[3]);
    m = text.match(PATTERNS.date[2]);
    if (m) return m[1] + '-' + pad2(m[2]) + '-' + pad2(m[3]);
    return null;
  }

  /* 标签集中、值集中的版式：角色表头（购买方信息 / 销售方信息）先于「名称：值」出现，
     二者相邻时不能按字符距离把首个名称配给“离得近”的角色，改按值顺序（购买方在前、销售方在后）。
     无值紧跟标签时也由这里按公司名顺序补齐缺失角色。 */
  function companyNames(text) {
    /* 先剔除日期、统一社会信用代码/发票号与角色标签，避免把标签或日期吞进公司名 */
    var cleaned = String(text || '')
      .replace(/\d{4}年\d{1,2}月\d{1,2}日/g, ' ')
      .replace(/\b\d{15,20}[A-Z0-9]?\b/g, ' ')
      .replace(/销售方信息|购买方信息|销售方名称|购买方名称|销方名称|购方名称|销售方|购买方|销方|购方|名称/g, ' ');
    var re = /(?:^|[\s：:，,；;。、])([\u4e00-\u9fff（）()·A-Za-z]{4,40}(?:股份有限公司|有限责任公司|有限公司|旅行社|航空公司|事务所|合作社|医院|酒店|宾馆|集团|公司|工厂|商店|中心))/g;
    var out = [], m;
    while ((m = re.exec(cleaned)) && out.length < 4) out.push(m[1]);
    return out;
  }
  /* 角色表头集中出现（两个角色标签都在首个「名称：」之前）时，内联标签正则不可靠 */
  function partiesGrouped(text) {
    var s = stripCjkSpaces(String(text || ''));
    var m = s.match(/名称[：:]/);
    var head = s.slice(0, m ? m.index : s.length);
    return /购买方|购方/.test(head) && /销售方|销方/.test(head);
  }
  function fallbackRoles(out, text) {
    if (out.seller && out.buyer) return;
    var s = stripCjkSpaces(String(text || ''));
    var start = s.search(/销售方|销方|购买方|购方/);
    if (start < 0) return;
    var cs = companyNames(s.slice(start)).filter(function (c, i, a) { return a.indexOf(c) === i; });
    if (!cs.length) return;
    var known = out.seller || out.buyer || '';
    var other = null;
    for (var i = 0; i < cs.length; i++) {
      var c = cs[i];
      if (!known || (c !== known && c.indexOf(known) < 0 && known.indexOf(c) < 0)) { other = c; break; }
    }
    if (out.seller && !out.buyer) {
      out.buyer = other || null;
    } else if (out.buyer && !out.seller) {
      out.seller = other || null;
    } else if (!out.seller && !out.buyer) {
      if (cs.length >= 2) {
        out.buyer = cs[0];
        out.seller = cs[1];
      } else if (/销售方|销方/.test(s) && !/购买方|购方/.test(s)) {
        out.seller = cs[0];
      } else if (/购买方|购方/.test(s) && !/销售方|销方/.test(s)) {
        out.buyer = cs[0];
      }
    }
  }

  function categoryFromText(text) {
    return classify(text, null, null, parseItem(text).item);
  }

  /* 票种（专票/普票）：只看票面标题/票种字段；两种字样并存取更早出现的标题 */
  function invoiceType(text, rec) {
    rec = rec || {};
    var s = stripCjkSpaces(String(text || ''));
    var mS = s.match(/增值税(?:电子)?专用发票|电子发票[（(]\s*(?:增值税)?专用发票\s*[）)]|数电票?[（(](?:增值税)?专用发票[）)]|(?:发票类型|发票种类|票种|票据类型)[：:>\s]*(?:增值税)?(?:专用发票|专票)/);
    var mG = s.match(/增值税(?:电子)?普通发票|电子发票[（(]\s*(?:增值税)?普通发票\s*[）)]|数电票?[（(](?:增值税)?普通发票[）)]|(?:发票类型|发票种类|票种|票据类型)[：:>\s]*(?:增值税)?(?:普通发票|普票)/);
    if (mS && (!mG || mS.index <= mG.index)) return '增值税专用发票';
    if (mG) return '增值税普通发票';
    if (rec.isTrain || /铁路电子客票/.test(s)) return '铁路电子客票';
    if (rec.isFlight || /航空运输电子客票行程单|电子行程单/.test(s)) return '航空运输电子客票行程单';
    return '';
  }
  function invoiceTypeLabel(rec) {
    rec = rec || {};
    return rec.invoiceType || (rec.isTrain ? '铁路电子客票' : (rec.isFlight ? '航空运输电子客票行程单' : '未识别'));
  }

    /* 文件名兜底：扫描件文本层可能乱码，但文件名常带发票代码_号码与业务类型。 */
  function applyFilenameHints(rec, name) {
    rec = rec || {};
    var base = String(name || '');
    if (!rec.invoiceType) {
      if (/专票/.test(base)) rec.invoiceType = '增值税专用发票';
      else if (/普票|普通发票/.test(base)) rec.invoiceType = '增值税普通发票';
    }
    if (!rec.number) {
      var m = base.match(/(?:^|[^\d])(\d{20})(?=\D|$)/) ||
        base.match(/_(\d{8})(?=\D|$)/) ||
        base.match(/(?:^|[^\d])(\d{8})(?=\D|$)/);
      if (m) rec.number = m[1];
    }
    if (!rec.code) {
      var c = base.match(/(?:^|[^\d])(\d{10,12})[_-]/);
      if (c) rec.code = c[1];
    }
    /* 强票种（机票/火车票/打车）文件名提示可覆盖弱分类；普通词仅兜底 OTHER */
    var cat = categoryFromText(base);
    if (cat !== CATEGORIES.OTHER &&
        (!rec.category || rec.category === CATEGORIES.OTHER ||
         cat === CATEGORIES.FLIGHT || cat === CATEGORIES.RAIL || cat === CATEGORIES.RIDE)) {
      rec.category = cat;
    }
    return rec;
  }

  /* 数电票文本层常把中文逐字加空格（如「价 税 合 计」「销 售 方 信 息」），
     导致所有含中文关键字的正则失效（滴滴发票金额曾因此提不出）。
     匹配前把「CJK/CJK标点 空格 CJK/CJK标点」之间的空格压缩掉；
     数字、拉丁字母旁的空格照常保留，不影响 车次 G101 / ¥1,234.56 类匹配。
     部分票种（如曹操出行）连数字/小数点也逐字加空格（「2 6 5 1 7…」「¥ 1 4 . 7 7」），
     仅在这种逐字加空格特征明显时压缩数字/小数点/逗号之间的空格，保留字段分隔。 */
  function hasGlyphSpacedNumbers(s) {
    return /(?:\d[ \t]+){4,}\d/.test(s) || /[¥￥][ \t]*\d[ \t]+\d[ \t]*[.,]/.test(s);
  }
  function stripCjkSpaces(s) {
    s = String(s || '');
    s = s.replace(/([\u4e00-\u9fff\u3000-\u303f\uff00-\uffef])\s+(?=[\u4e00-\u9fff\u3000-\u303f\uff00-\uffef])/g, '$1');
    if (hasGlyphSpacedNumbers(s)) {
      s = s.replace(/([0-9.,])\s+(?=[0-9.,年月日])/g, '$1')
        .replace(/([年月日])\s+(?=[0-9])/g, '$1');
    }
    return s;
  }

  /**
   * 从文本解析发票字段。
   * @param {string} text PDF 文本层
   * @returns {object} {...,isTrain,isRide,isFlight,flight,fuelFee,civilFund,tax,vin,category}
   */
  function parseText(text) {
    text = stripCjkSpaces(String(text || ''));
    var out = {
      amount: null, number: null, code: null, date: null, seller: null, buyer: null,
      isTrain: false, isRide: false, isFlight: false, category: CATEGORIES.OTHER,
      passenger: null, train: null, route: null, fare: null,
      flight: null, fuelFee: null, civilFund: null, tax: null, vin: null,
      item: '', taxShorthand: '', taxCategory: '', invoiceType: ''
    };
    var m;
    out.amount = parseAmount(text);
    if ((m = first(text, ['number']))) out.number = m[1];
    if ((m = first(text, ['code']))) out.code = m[1];
    out.date = parseDate(text);

    /* 打车/网约车（滴滴等）：数电普票标题为「旅客运输服务」，行程含 出租车/出行人，
       必须先于火车票判定，避免宽泛词误判（用户滴滴发票曾被判为火车票）。 */
    /* 只认打车专属强特征；「交通运输服务/旅客运输服务」是行业大类，
       公交客运、货运、通行费、航空行程单都会出现，不能据此判为打车 */
    var isRide = /滴滴|出租车|网约车|出行人|打车|代驾/.test(text);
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
    /* 航空运输电子客票行程单：票据强特征 + 航班号，专属字段单独抽取 */
    var isFlight = !isTrain && !isRide &&
      (/航空运输电子客票行程单|电子行程单|航班|民航|机票|机场/.test(text) || !!first(text, ['flight']));
    if (isFlight) {
      out.isFlight = true;
      if ((m = first(text, ['passenger']))) out.passenger = m[1];
      if ((m = first(text, ['flight']))) out.flight = m[1];
      if ((m = first(text, ['route']))) out.route = m[1];
      if ((m = first(text, ['fare']))) out.fare = num(m[1]);
      if ((m = first(text, ['fuelFee']))) out.fuelFee = num(m[1]);
      if ((m = first(text, ['civilFund']))) out.civilFund = num(m[1]);
      if ((m = first(text, ['tax']))) out.tax = num(m[1]);
      if (out.amount == null) {
        var parts = [out.fare, out.fuelFee, out.civilFund, out.tax].filter(function (v) { return v != null; });
        if (parts.length) out.amount = Number(parts.reduce(function (a, b) { return a + b; }, 0).toFixed(2));
      }
    }
    out.invoiceType = invoiceType(text, out);
    if (!isTrain) {
      if (!partiesGrouped(text)) {
        if ((m = first(text, ['seller']))) out.seller = m[1];
        if ((m = first(text, ['buyer']))) out.buyer = m[1];
      }
      fallbackRoles(out, text);
      if ((m = first(text, ['vin']))) out.vin = m[1];
    }
    var parsed = parseItem(text);
    out.item = parsed.item;
    out.taxShorthand = parsed.shorthand;
    out.category = isTrain ? CATEGORIES.TRAIN :
      (isRide ? CATEGORIES.RIDE : (isFlight ? CATEGORIES.FLIGHT :
        classify(text, out.seller, out.buyer, parsed.item)));
    out.taxCategory = classifyTax(parsed, text, out);
    return out;
  }

  /* 发票特征评估：区分「发票 / 疑似非发票 / 无法判定」，只提示不阻断。
     必须基于文本中的强特征（标题、号码、价税合计、开票日期、销购方、信用代码），
     避免把 ¥ 金额或普通日期误当作发票证据；文件名仅作弱线索，不单独定罪。 */
  function assess(rec, text, name) {
    rec = rec || {};
    var s = stripCjkSpaces(String(text || ''));
    var base = String(name || '');
    var reasons = [];
    var weak = [];
    if (/发票|电子客票|行程单|invoice|fapiao/i.test(base)) weak.push('文件名含票据字样');
    if (/\d{20}/.test(base) || /_\d{8}_/.test(base)) weak.push('文件名含票号模式');
    if (s.trim().length < 8) {
      /* OCR 图片/扫描件基本没识别出文字：明显不是可入账发票，直接判疑似；
         普通 PDF 无文本层无法判断，仍保留为 unknown。文件名带票据弱线索时不误杀 */
      if (rec.source === 'ocr' && !weak.length) {
        return { status: 'suspect', isInvoice: false, confidence: 0,
          reasons: ['OCR 未识别到有效文字'], weak: [] };
      }
      return { status: 'unknown', isInvoice: null, confidence: 0,
        reasons: ['无可识别文本'], weak: weak };
    }
    var inText = function (v) { return v != null && s.indexOf(String(v)) >= 0; };
    var strong = [];
    if (/发票|电子客票|行程单|旅客运输服务|铁路旅客运输|网约车/i.test(s)) { reasons.push('票据标题'); strong.push('票据标题'); }
    if (rec.number && inText(rec.number)) { reasons.push('发票号码'); strong.push('发票号码'); }
    if (rec.code && inText(rec.code)) { reasons.push('发票代码'); strong.push('发票代码'); }
    if (rec.amount != null && /价税合计|合计金额|小写|税额|票价/.test(s)) { reasons.push('合计金额'); strong.push('合计金额'); }
    if (rec.date && /开票日期|开票时间|开具日期/.test(s)) reasons.push('开票日期');
    if (rec.seller || rec.buyer) reasons.push('销方/购买方');
    var isIdNumber = /(?:公民身份号码|身份证号?|身份号码)[：:\s]*\d{17}[\dXx]/i.test(s);
    if (!isIdNumber && /[0-9A-HJ-NPQRTUWXY]{18}/.test(s)) reasons.push('统一社会信用代码');
    if (rec.source === 'xml' || rec.source === 'ofd') { reasons.push('结构化票据'); strong.push('结构化票据'); }

    var n = reasons.length;
    var status, isInvoice, confidence;
    /* OCR 来源的核心票面证据：号码/代码/带标签合计金额，或标题+金额；
       只有「发票」字样（菜单/截图/说明文档常见）不算发票 */
    var ocrCore = strong.indexOf('发票号码') >= 0 || strong.indexOf('发票代码') >= 0
      || strong.indexOf('合计金额') >= 0 || strong.indexOf('结构化票据') >= 0
      || (strong.indexOf('票据标题') >= 0 && rec.amount != null);
    if (rec.source === 'ocr' && !ocrCore && !weak.length) {
      /* 图片/扫描件 OCR 未识别出发票号码/金额等核心票面特征，
         即使出现「发票」字样、信用代码或公司名，也判为疑似非发票 */
      status = 'suspect'; isInvoice = false; confidence = 0;
      reasons.push('OCR 未识别到发票号码/金额等核心特征');
    } else if (n >= 2) {
      status = 'invoice'; isInvoice = true;
      confidence = n >= 4 ? 95 : (n === 3 ? 85 : 70);
    } else if (n === 1) {
      status = 'unknown'; isInvoice = null;
      confidence = weak.length ? 55 : 40;
    } else {
      status = weak.length ? 'unknown' : 'suspect';
      isInvoice = status === 'suspect' ? false : null;
      confidence = weak.length ? 30 : 0;
    }
    return { status: status, isInvoice: isInvoice, confidence: confidence,
      reasons: reasons, weak: weak };
  }

  WCF.Extract = {
    parseText: parseText, parseItem: parseItem, PATTERNS: PATTERNS,
    CATEGORIES: CATEGORIES, REIMBURSE_CATEGORIES: REIMBURSE_CATEGORIES,
    REIMBURSE_RULES: REIMBURSE_RULES,
    TAX_CATEGORIES: TAX_CATEGORIES, TAX_SHORTHAND: TAX_SHORTHAND,
    TAX_DETAIL_RULES: TAX_DETAIL_RULES, TAX_GOODS_RULES: TAX_GOODS_RULES,
    classifyTax: classifyTax,
    categoryOf: categoryOf, categoryLabel: categoryLabel,
    invoiceType: invoiceType, invoiceTypeLabel: invoiceTypeLabel,
    categoryFromText: categoryFromText, applyFilenameHints: applyFilenameHints,
    assess: assess
  };
})(typeof window !== 'undefined' ? window : globalThis);
