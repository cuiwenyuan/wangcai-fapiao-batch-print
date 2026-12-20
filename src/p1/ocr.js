/* 本地 OCR 资源包与 Tesseract.js worker（零网络，全部来自用户选择的本地包） */
(function (global) {
  'use strict';
  var WCF = global.WCF || (global.WCF = {});

  var PACK_VERSION = 1;
  var MAX_PACK_ENTRIES = 50;
  var MAX_PACK_BYTES = 60 * 1024 * 1024;
  var MAX_PACK_ENTRY_BYTES = 20 * 1024 * 1024;
  var REQUIRED_FILES = [
    'worker.min.js',
    'tesseract-core-simd-lstm.wasm.js',
    'tesseract-core-lstm.wasm.js',
    'chi_sim.traineddata.gz',
    'eng.traineddata.gz'
  ];

  /* wasm-feature-detect 的最小 SIMD 探针：validate 为 true 才选 SIMD core。 */
  var SIMD_PROBE = new Uint8Array([
    0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00,
    0x01, 0x04, 0x01, 0x60, 0x00, 0x00,
    0x03, 0x02, 0x01, 0x00,
    0x0a, 0x09, 0x01, 0x07, 0x00, 0x41, 0x00, 0xfd, 0x0f, 0x1a, 0x0b
  ]);

  var packMap = null;
  var packVersion = null;
  var worker = null;
  var workerPromise = null;
  var blobUrls = [];
  var pdfWorkerUrl = null;
  var generation = 0;

  function u16(b, p) {
    if (p < 0 || p + 2 > b.length) throw new Error('OCR 资源包数据越界');
    return b[p] | (b[p + 1] << 8);
  }

  function u32(b, p) {
    if (p < 0 || p + 4 > b.length) throw new Error('OCR 资源包数据越界');
    return ((b[p] | (b[p + 1] << 8) | (b[p + 2] << 16) | (b[p + 3] << 24)) >>> 0);
  }

  function decodeUtf8(bytes) {
    var TD = global.TextDecoder || (typeof TextDecoder !== 'undefined' ? TextDecoder : null);
    if (TD) {
      try { return new TD('utf-8').decode(bytes); } catch (e) { /* 回退到手写解码 */ }
    }
    var out = '';
    var i = 0;
    var c, c2, c3, c4, cp;
    while (i < bytes.length) {
      c = bytes[i++];
      if (c < 0x80) { out += String.fromCharCode(c); continue; }
      if ((c & 0xe0) === 0xc0 && i < bytes.length) {
        c2 = bytes[i++] & 0x3f;
        cp = ((c & 0x1f) << 6) | c2;
      } else if ((c & 0xf0) === 0xe0 && i + 1 < bytes.length) {
        c2 = bytes[i++] & 0x3f; c3 = bytes[i++] & 0x3f;
        cp = ((c & 0x0f) << 12) | (c2 << 6) | c3;
      } else if ((c & 0xf8) === 0xf0 && i + 2 < bytes.length) {
        c2 = bytes[i++] & 0x3f; c3 = bytes[i++] & 0x3f; c4 = bytes[i++] & 0x3f;
        cp = ((c & 0x07) << 18) | (c2 << 12) | (c3 << 6) | c4;
        cp -= 0x10000;
        out += String.fromCharCode(0xd800 + (cp >> 10), 0xdc00 + (cp & 0x3ff));
        continue;
      } else {
        out += '\uFFFD';
        continue;
      }
      out += String.fromCharCode(cp);
    }
    return out;
  }

  function isArrayBuffer(v) {
    return !!v && Object.prototype.toString.call(v) === '[object ArrayBuffer]';
  }

  function toBytes(input) {
    if (input == null) throw new Error('OCR: 缺少输入数据');
    if (input instanceof Uint8Array) return input;
    if (isArrayBuffer(input)) return new Uint8Array(input);
    if (input.buffer && isArrayBuffer(input.buffer) && typeof input.byteLength === 'number') {
      return new Uint8Array(input.buffer, input.byteOffset || 0, input.byteLength);
    }
    throw new Error('OCR: 仅接受本地 ArrayBuffer / Uint8Array / File');
  }

  async function readBytes(input) {
    if (input && typeof input.arrayBuffer === 'function') {
      return new Uint8Array(await input.arrayBuffer());
    }
    return toBytes(input);
  }

  function mapSet(map, key, value) {
    if (map && typeof map.set === 'function') map.set(key, value);
    else map[key] = value;
  }

  function mapGet(map, key) {
    if (!map) return null;
    if (typeof map.get === 'function') {
      var v = map.get(key);
      return v === undefined ? null : v;
    }
    return map[key] || null;
  }

  function mapToObject(map) {
    var out = Object.create(null);
    if (!map) return out;
    if (typeof map.forEach === 'function') {
      map.forEach(function (value, key) { out[key] = value; });
    } else {
      Object.keys(map).forEach(function (key) { out[key] = map[key]; });
    }
    return out;
  }

  function parsePack(bytes) {
    if (bytes.length < 12) throw new Error('OCR 资源包损坏');
    if (bytes[0] !== 0x57 || bytes[1] !== 0x43 || bytes[2] !== 0x46 || bytes[3] !== 0x4f) {
      throw new Error('OCR 资源包 magic 错误');
    }
    var version = u32(bytes, 4);
    var count = u32(bytes, 8);
    if (version !== PACK_VERSION) throw new Error('OCR 资源包版本不支持: ' + version);
    if (count > MAX_PACK_ENTRIES) throw new Error('OCR 资源包条目过多');

    var map = typeof Map === 'function' ? new Map() : Object.create(null);
    var p = 12;
    for (var i = 0; i < count; i++) {
      var nameLen = u16(bytes, p);
      p += 2;
      if (p + nameLen > bytes.length) throw new Error('OCR 资源包名称越界');
      var name = decodeUtf8(bytes.subarray(p, p + nameLen));
      p += nameLen;

      var dataLen = u32(bytes, p);
      p += 4;
      if (dataLen > MAX_PACK_ENTRY_BYTES) throw new Error('OCR 资源包单条目超过 20MB');
      if (p + dataLen > bytes.length) throw new Error('OCR 资源包数据越界');
      mapSet(map, name, bytes.subarray(p, p + dataLen));
      p += dataLen;
    }
    return { version: String(version), map: map };
  }

  function getTesseract() {
    return global.Tesseract || (typeof Tesseract !== 'undefined' ? Tesseract : null);
  }

  function getUrlCtor() {
    return global.URL || (typeof URL !== 'undefined' ? URL : null);
  }

  function hasSimd() {
    var W = global.WebAssembly || (typeof WebAssembly !== 'undefined' ? WebAssembly : null);
    if (!W || typeof W.validate !== 'function') return false;
    try { return W.validate(SIMD_PROBE); } catch (e) { return false; }
  }

  function bytesToText(bytes) {
    var TD = global.TextDecoder || (typeof TextDecoder !== 'undefined' ? TextDecoder : null);
    if (TD) {
      try { return new TD('utf-8').decode(bytes); } catch (e) { /* 回退到 Latin-1 */ }
    }
    var out = '';
    for (var i = 0; i < bytes.length; i++) out += String.fromCharCode(bytes[i]);
    return out;
  }

  function makeBlobUrl(part, type) {
    var BlobCtor = global.Blob || (typeof Blob !== 'undefined' ? Blob : null);
    var URLCtor = getUrlCtor();
    if (!BlobCtor || !URLCtor || typeof URLCtor.createObjectURL !== 'function') {
      throw new Error('OCR: 当前环境不支持 Blob URL');
    }
    var url = URLCtor.createObjectURL(new BlobCtor([part], {
      type: type || 'application/octet-stream'
    }));
    blobUrls.push(url);
    return url;
  }

  function configurePdfWorker() {
    var pdf = global.pdfjsLib;
    if (!pdf || !pdf.GlobalWorkerOptions || !packMap) return;
    var src = mapGet(packMap, 'pdf.worker.min.js');
    if (!src) return;
    if (!pdfWorkerUrl) pdfWorkerUrl = makeBlobUrl(src, 'application/javascript');
    pdf.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
  }

  async function ensureWorker() {
    if (workerPromise) return workerPromise;
    var gen = generation;

    workerPromise = (async function () {
      var T = getTesseract();
      if (!T || typeof T.createWorker !== 'function') throw new Error('OCR: Tesseract.js 未加载');
      if (!packMap) throw new Error('OCR: 请先加载本地资源包');
      configurePdfWorker();

      var workerSrc = mapGet(packMap, 'worker.min.js');
      if (!workerSrc) throw new Error('OCR: 资源包缺少 worker.min.js');
      var coreName = hasSimd() ?
        'tesseract-core-simd-lstm.wasm.js' : 'tesseract-core-lstm.wasm.js';
      var coreSrc = mapGet(packMap, coreName);
      if (!coreSrc) throw new Error('OCR: 资源包缺少 ' + coreName);
      var chi = mapGet(packMap, 'chi_sim.traineddata.gz');
      var eng = mapGet(packMap, 'eng.traineddata.gz');
      if (!chi || !eng) throw new Error('OCR: 资源包缺少中英语言数据');

      /* 把 core wrapper 直接拼在 worker 前面：Tesseract worker 见到全局 TesseractCore
         就跳过 importScripts(corePath)。这样 file:// 的 opaque origin 下也没有
         blob:null 二次加载，且不需要 corePath / 额外网络或文件请求。
         另外 tesseract.js 5.1.1 的 initialize() 用对象语言项的 data 拼接语言名，
         但本地包里 data 是 traineddata 字节；这里改为用 code，避免把字节数组
         当成语言文件名导致初始化失败。 */
      var workerText = bytesToText(coreSrc) +
        '\n;self.TesseractCore=TesseractCore;globalThis.TesseractCore=TesseractCore;\n' +
        bytesToText(workerSrc)
          .replace(/r\.g\.TesseractCore(?!WASM)/g, 'TesseractCore')
          .replace('a.map((function(t){return"string"==typeof t?t:t.data})).join("+")',
            'a.map((function(t){return"string"==typeof t?t:t.code})).join("+")');
      var workerPath = makeBlobUrl(workerText, 'application/javascript');
      var languages = [
        { code: 'chi_sim', data: chi },
        { code: 'eng', data: eng }
      ];
      var options = {
        workerPath: workerPath,
        workerBlobURL: false,
        cacheMethod: 'none',
        gzip: true,
        logger: function () {}
      };

      var created = await T.createWorker(languages, 1, options);
      try {
        if (created && typeof created.setParameters === 'function') {
          await created.setParameters({ tessedit_pageseg_mode: 6, preserve_interword_spaces: '1' });
        }
      } catch (e) { /* 老版本 core 不支持时保持默认参数 */ }
      if (gen !== generation) {
        try { if (created && typeof created.terminate === 'function') await created.terminate(); } catch (e) {}
        throw new Error('OCR: 资源包已释放');
      }
      worker = created;
      return created;
    })();

    workerPromise.catch(function () { workerPromise = null; });
    return workerPromise;
  }

  async function loadPack(arrayBuffer) {
    if (arrayBuffer && typeof arrayBuffer.size === 'number' && arrayBuffer.size > MAX_PACK_BYTES) {
      throw new Error('OCR 资源包超过 60MB');
    }
    var bytes = await readBytes(arrayBuffer);
    if (bytes.length > MAX_PACK_BYTES) throw new Error('OCR 资源包超过 60MB');
    var parsed = parsePack(bytes);
    await dispose();
    packMap = parsed.map;
    packVersion = parsed.version;
    configurePdfWorker();
    return { files: mapToObject(packMap), version: packVersion };
  }

  function isReady() {
    var T = getTesseract();
    if (!T || typeof T.createWorker !== 'function' || !packMap) return false;
    for (var i = 0; i < REQUIRED_FILES.length; i++) {
      if (!mapGet(packMap, REQUIRED_FILES[i])) return false;
    }
    return true;
  }

  async function recognizeImageBytes(bytes, mime) {
    void mime;
    var data = await readBytes(bytes);
    var w = await ensureWorker();
    if (!w || typeof w.recognize !== 'function') throw new Error('OCR: worker 不可用');
    var result = await w.recognize(data);
    var text;
    if (typeof result === 'string') text = result;
    else text = result && result.data && result.data.text ? String(result.data.text) : '';
    return String(text || '').trim();
  }

  async function recognizeImages(items) {
    if (!items || !items.length) return '';
    var texts = [];
    var firstError = null;
    for (var i = 0; i < items.length; i++) {
      var item = items[i] || {};
      if (!item.bytes) continue;
      try {
        var text = await recognizeImageBytes(item.bytes, item.mime);
        if (text) texts.push(text);
      } catch (e) {
        if (!firstError) firstError = e;
      }
    }
    if (!texts.length && firstError) throw firstError;
    return texts.join('\n');
  }

  async function dispose() {
    generation++;
    var current = worker;
    worker = null;
    workerPromise = null;
    if (current && typeof current.terminate === 'function') {
      try { await current.terminate(); } catch (e) {}
    }
    var URLCtor = getUrlCtor();
    for (var i = 0; i < blobUrls.length; i++) {
      try {
        if (URLCtor && typeof URLCtor.revokeObjectURL === 'function') {
          URLCtor.revokeObjectURL(blobUrls[i]);
        }
      } catch (e) {}
    }
    blobUrls = [];
    pdfWorkerUrl = null;
    packMap = null;
    packVersion = null;
  }

  WCF.OCR = {
    loadPack: loadPack,
    isReady: isReady,
    recognizeImageBytes: recognizeImageBytes,
    recognizeImages: recognizeImages,
    dispose: dispose,
    PACK_VERSION: PACK_VERSION
  };
})(typeof window !== 'undefined' ? window : globalThis);
