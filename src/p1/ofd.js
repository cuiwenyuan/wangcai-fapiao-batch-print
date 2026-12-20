/* OFD 字段识别与图片型 OFD 的 OCR 兜底输入提取（纯本地）
 * OFD 本质是 ZIP；本模块只做解析与文本/图片提取，不渲染、不拼版、不导出。 */
(function (global) {
  'use strict';
  var WCF = global.WCF || (global.WCF = {});

  var MAX_ENTRIES = 500;
  var MAX_ENTRY_BYTES = 8 * 1024 * 1024;
  var MAX_TOTAL_BYTES = 32 * 1024 * 1024;
  var MAX_IMAGES = 5;

  var SIG_LOCAL = 0x04034b50;
  var SIG_CENTRAL = 0x02014b50;
  var SIG_EOCD = 0x06054b50;
  var SIG_DD = 0x08074b50;

  function u16(b, p) {
    if (p < 0 || p + 2 > b.length) throw new Error('OFD ZIP 数据越界');
    return b[p] | (b[p + 1] << 8);
  }

  function u32(b, p) {
    if (p < 0 || p + 4 > b.length) throw new Error('OFD ZIP 数据越界');
    return ((b[p] | (b[p + 1] << 8) | (b[p + 2] << 16) | (b[p + 3] << 24)) >>> 0);
  }

  function peek32(b, p) {
    try { return u32(b, p); } catch (e) { return -1; }
  }

  function ignorePromise(p) {
    if (p && typeof p.catch === 'function') p.catch(function () {});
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
    if (input == null) throw new Error('OFD: 缺少输入数据');
    if (input instanceof Uint8Array) return input;
    if (isArrayBuffer(input)) return new Uint8Array(input);
    if (input.buffer && isArrayBuffer(input.buffer) && typeof input.byteLength === 'number') {
      return new Uint8Array(input.buffer, input.byteOffset || 0, input.byteLength);
    }
    throw new Error('OFD: 仅接受本地 ArrayBuffer / Uint8Array / File');
  }

  async function readInputBytes(input) {
    if (input && typeof input.arrayBuffer === 'function') {
      return new Uint8Array(await input.arrayBuffer());
    }
    return toBytes(input);
  }

  /* 中央目录只用于补齐 data descriptor 场景中的真实长度；主体仍按 local file header 读取。 */
  function readCentralDirectory(bytes) {
    try {
      var eocd = -1;
      var lower = Math.max(0, bytes.length - 22 - 65535);
      for (var p = bytes.length - 22; p >= lower; p--) {
        if (u32(bytes, p) === SIG_EOCD) { eocd = p; break; }
      }
      if (eocd < 0) return null;
      var count = u16(bytes, eocd + 10);
      var cdSize = u32(bytes, eocd + 12);
      var cdOffset = u32(bytes, eocd + 16);
      if (count === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff) return null;
      if (cdOffset + cdSize > bytes.length) return null;

      var entries = [];
      var byName = Object.create(null);
      var q = cdOffset;
      for (var i = 0; i < count; i++) {
        if (u32(bytes, q) !== SIG_CENTRAL) return null;
        var flags = u16(bytes, q + 8);
        var method = u16(bytes, q + 10);
        var comp = u32(bytes, q + 20);
        var uncomp = u32(bytes, q + 24);
        var nameLen = u16(bytes, q + 28);
        var extraLen = u16(bytes, q + 30);
        var commentLen = u16(bytes, q + 32);
        var localOffset = u32(bytes, q + 42);
        var nameStart = q + 46;
        if (nameStart + nameLen + extraLen + commentLen > bytes.length) return null;
        var name = decodeUtf8(bytes.subarray(nameStart, nameStart + nameLen));
        var item = {
          name: name, flags: flags, method: method,
          compSize: comp, uncompSize: uncomp, localOffset: localOffset
        };
        entries.push(item);
        byName[name] = item;
        q += 46 + nameLen + extraLen + commentLen;
      }
      return { entries: entries, byName: byName };
    } catch (e) {
      return null;
    }
  }

  function parseLocalHeader(bytes, p) {
    if (u32(bytes, p) !== SIG_LOCAL) throw new Error('OFD ZIP 本地头损坏');
    var flags = u16(bytes, p + 6);
    var method = u16(bytes, p + 8);
    var comp = u32(bytes, p + 18);
    var uncomp = u32(bytes, p + 22);
    var nameLen = u16(bytes, p + 26);
    var extraLen = u16(bytes, p + 28);
    var nameStart = p + 30;
    var dataStart = nameStart + nameLen + extraLen;
    if (dataStart > bytes.length) throw new Error('OFD ZIP 本地头越界');
    return {
      name: decodeUtf8(bytes.subarray(nameStart, nameStart + nameLen)),
      flags: flags, method: method, compSize: comp, uncompSize: uncomp,
      dataStart: dataStart
    };
  }

  function makeEntry(h, compSize, uncompSize, fallbackName) {
    return {
      name: h.name || fallbackName || '',
      flags: h.flags, method: h.method,
      compSize: compSize, uncompSize: uncompSize,
      dataStart: h.dataStart
    };
  }

  function validateEntrySizes(entry) {
    if (entry.compSize === 0xffffffff || entry.uncompSize === 0xffffffff) {
      throw new Error('OFD ZIP 不支持 ZIP64 条目');
    }
    if (entry.flags & 0x0001) throw new Error('OFD ZIP 条目已加密');
  }

  function readZipEntries(bytes) {
    var central = readCentralDirectory(bytes);
    var entries = [];
    var p = 0;
    var h, c, comp, uncomp, dataEnd, dp;

    while (p + 4 <= bytes.length && peek32(bytes, p) === SIG_LOCAL) {
      if (entries.length >= MAX_ENTRIES) throw new Error('OFD ZIP 条目数超过 500');
      h = parseLocalHeader(bytes, p);
      c = central && central.byName[h.name] ? central.byName[h.name] : null;
      comp = h.compSize;
      uncomp = h.uncompSize;
      if ((h.flags & 0x08) && c) { comp = c.compSize; uncomp = c.uncompSize; }
      var candidate = makeEntry(h, comp, uncomp);
      validateEntrySizes(candidate);
      dataEnd = h.dataStart + candidate.compSize;
      if (dataEnd > bytes.length) throw new Error('OFD ZIP 数据区越界');
      entries.push(candidate);

      p = dataEnd;
      if (h.flags & 0x08) {
        dp = p;
        if (peek32(bytes, dp) === SIG_DD) dp += 4;
        p = Math.min(bytes.length, dp + 12);
      }
    }

    if (central && central.entries.length > entries.length) {
      entries = [];
      var sorted = central.entries.slice().sort(function (a, b) {
        return a.localOffset - b.localOffset;
      });
      for (var i = 0; i < sorted.length; i++) {
        if (entries.length >= MAX_ENTRIES) throw new Error('OFD ZIP 条目数超过 500');
        var ce = sorted[i];
        var lh = parseLocalHeader(bytes, ce.localOffset);
        var fallback = makeEntry(lh, ce.compSize, ce.uncompSize, ce.name);
        fallback.flags = ce.flags || lh.flags;
        validateEntrySizes(fallback);
        if (lh.dataStart + fallback.compSize > bytes.length) throw new Error('OFD ZIP 数据区越界');
        entries.push(fallback);
      }
    }

    if (!entries.length) throw new Error('OFD 不是有效的 ZIP 包');
    return entries;
  }

  function concatBytes(chunks, total) {
    var out = new Uint8Array(total);
    var off = 0;
    for (var i = 0; i < chunks.length; i++) {
      out.set(chunks[i], off);
      off += chunks[i].length;
    }
    return out;
  }

  async function inflateRaw(bytes, entry, limit) {
    var comp = bytes.subarray(entry.dataStart, entry.dataStart + entry.compSize);
    if (entry.method === 0) {
      if (entry.compSize !== entry.uncompSize) throw new Error('OFD ZIP stored 长度不一致');
      return comp;
    }
    if (entry.method !== 8) throw new Error('OFD ZIP 压缩方法 ' + entry.method + ' 不支持');

    var DS = global.DecompressionStream ||
      (typeof DecompressionStream !== 'undefined' ? DecompressionStream : null);
    if (!DS) throw new Error('当前环境不支持 DecompressionStream(deflate-raw)');

    var ds;
    try { ds = new DS('deflate-raw'); } catch (e) {
      throw new Error('当前环境不支持 DecompressionStream(deflate-raw)');
    }
    var reader = ds.readable.getReader();
    var writer = ds.writable.getWriter();
    var writeDone = writer.write(comp).then(function () { return writer.close(); });
    ignorePromise(writeDone);

    var chunks = [];
    var total = 0;
    try {
      while (true) {
        var r = await reader.read();
        if (r.done) break;
        var chunk = r.value;
        total += chunk.length;
        if (total > limit) throw new Error('OFD ZIP 单条目解压超限');
        chunks.push(chunk);
      }
      await writeDone;
    } finally {
      ignorePromise(reader.cancel());
      ignorePromise(writer.abort());
      try { reader.releaseLock(); } catch (e) {}
      try { writer.releaseLock(); } catch (e) {}
    }
    return concatBytes(chunks, total);
  }

  function getXmlNodes(xml) {
    var Parser = global.DOMParser || (typeof DOMParser !== 'undefined' ? DOMParser : null);
    if (!Parser) return null;
    try {
      var doc = new Parser().parseFromString(xml, 'application/xml');
      if (!doc || !doc.getElementsByTagName) return null;
      var errs = doc.getElementsByTagName('parsererror');
      if (errs && errs.length) return null;
      return Array.prototype.slice.call(doc.getElementsByTagName('*'));
    } catch (e) {
      return null;
    }
  }

  function localName(node) {
    return String((node && node.localName) || (node && node.nodeName) || '').replace(/^.*:/, '');
  }

  function decodeEntities(s) {
    var map = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
    return String(s).replace(/&(#x[0-9a-fA-F]+|#\d+|amp|lt|gt|quot|apos);/g, function (all, code) {
      if (code.charAt(0) !== '#') return map[code] || all;
      var cp = code.charAt(1) === 'x' || code.charAt(1) === 'X' ?
        parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
      if (!isFinite(cp) || cp < 0 || cp > 0x10ffff) return all;
      if (cp > 0xffff) {
        cp -= 0x10000;
        return String.fromCharCode(0xd800 + (cp >> 10), 0xdc00 + (cp & 0x3ff));
      }
      return String.fromCharCode(cp);
    });
  }

  function nodeText(node) {
    if (!node) return '';
    var v = node.textContent != null ? node.textContent : node.nodeValue;
    return String(v || '').trim();
  }

  function extractTextCode(xml) {
    var out = [];
    var nodes = getXmlNodes(xml);
    var i, v;
    if (nodes) {
      for (i = 0; i < nodes.length; i++) {
        if (localName(nodes[i]) !== 'TextCode') continue;
        v = nodeText(nodes[i]);
        if (v) out.push(v);
      }
      return out.join('\n');
    }
    var re = /<(?:[\w.-]+:)?TextCode\b[^>]*>([\s\S]*?)<\/(?:[\w.-]+:)?TextCode\s*>/gi;
    var m;
    while ((m = re.exec(xml))) {
      v = decodeEntities(m[1]).trim();
      if (v) out.push(v);
    }
    return out.join('\n');
  }

  function countPageNodes(xml) {
    var nodes = getXmlNodes(xml);
    var count = 0;
    var i;
    if (nodes) {
      for (i = 0; i < nodes.length; i++) {
        if (localName(nodes[i]) === 'Page') count++;
      }
      return count;
    }
    var re = /<(?:[\w.-]+:)?Page\b[^>]*>/gi;
    while (re.exec(xml)) count++;
    return count;
  }

  function countPages(xmlDocs) {
    var seen = Object.create(null);
    var i, path, m;
    for (i = 0; i < xmlDocs.length; i++) {
      path = String(xmlDocs[i].name || '').replace(/\\/g, '/');
      m = path.match(/(?:^|\/)Pages\/([^\/]+)\/(?:Content|Page)\.xml$/i);
      if (m) seen[m[1]] = true;
    }
    var names = Object.keys(seen);
    if (names.length) return names.length;

    var max = 0;
    for (i = 0; i < xmlDocs.length; i++) {
      var c = countPageNodes(xmlDocs[i].text);
      if (c > max) max = c;
    }
    return max;
  }

  function imageMime(lowerName) {
    if (/\.png$/.test(lowerName)) return 'image/png';
    if (/\.jpe?g$/.test(lowerName)) return 'image/jpeg';
    if (/\.webp$/.test(lowerName)) return 'image/webp';
    return null;
  }

  function basename(path) {
    var s = String(path || '').replace(/\\/g, '/');
    var i = s.lastIndexOf('/');
    return i >= 0 ? s.slice(i + 1) : s;
  }

  async function inspect(bytes, name) {
    void name;
    var data = await readInputBytes(bytes);
    var entries = readZipEntries(data);
    var xmlDocs = [];
    var imageEntries = [];
    var totalClaimed = 0;
    var i, entry, lower, mime, xmlBytes, xmlText;

    for (i = 0; i < entries.length; i++) {
      entry = entries[i];
      if (/\/$/.test(entry.name)) continue;
      totalClaimed += entry.uncompSize;
      if (totalClaimed > MAX_TOTAL_BYTES) throw new Error('OFD 解压总量超过 32MB');

      lower = entry.name.toLowerCase();
      if (/\.xml$/.test(lower)) {
        if (entry.uncompSize > MAX_ENTRY_BYTES) throw new Error('OFD XML 条目超过 8MB');
        xmlBytes = await inflateRaw(data, entry, MAX_ENTRY_BYTES);
        xmlText = decodeUtf8(xmlBytes);
        xmlDocs.push({ name: entry.name, text: xmlText });
      } else {
        mime = imageMime(lower);
        if (mime) imageEntries.push({ name: entry.name, mime: mime, entry: entry });
      }
    }

    var textParts = [];
    for (i = 0; i < xmlDocs.length; i++) {
      var part = extractTextCode(xmlDocs[i].text);
      if (part) textParts.push(part);
    }
    var text = textParts.join('\n');
    var pageCount = countPages(xmlDocs);

    var imageBytes = [];
    if (!text && imageEntries.length) {
      for (i = 0; i < imageEntries.length && imageBytes.length < MAX_IMAGES; i++) {
        var im = imageEntries[i];
        if (im.entry.uncompSize > MAX_ENTRY_BYTES) throw new Error('OFD 图片条目超过 8MB');
        var imgBytes = await inflateRaw(data, im.entry, MAX_ENTRY_BYTES);
        imageBytes.push({ name: basename(im.name), mime: im.mime, bytes: imgBytes });
      }
    }

    return {
      text: text,
      imageBytes: imageBytes,
      hasText: text.length > 0,
      hasImage: imageBytes.length > 0,
      pageCount: pageCount,
      source: 'ofd'
    };
  }

  WCF.OFD = {
    inspect: inspect,
    MAX_ENTRIES: MAX_ENTRIES,
    MAX_ENTRY_BYTES: MAX_ENTRY_BYTES,
    MAX_TOTAL_BYTES: MAX_TOTAL_BYTES
  };
})(typeof window !== 'undefined' ? window : globalThis);
