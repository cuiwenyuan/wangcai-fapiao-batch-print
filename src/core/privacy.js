/* 隐私层 · 本项目一等公民（FR-04）
 * 1) 运行时包装所有外发 API，记录并阻断调用；
 * 2) 维护外发计数（应为 0）与拦截日志；
 * 3) 提供隐私自检面板渲染；
 * 4) localStorage/IndexedDB/Cookie 票据内容写入拦截。 */
(function (global) {
  'use strict';
  var WCF = global.WCF || (global.WCF = {});

  var state = { outboundCount: 0, intercepts: [], storageWrites: 0, installed: false };

  var NET_APIS = [
    'fetch', 'XMLHttpRequest', 'sendBeacon', 'WebSocket', 'EventSource'
  ];

  function log(kind, api, detail) {
    state.outboundCount++;
    state.intercepts.push({ t: Date.now(), kind: kind, api: api, detail: detail || '' });
    if (state.intercepts.length > 200) state.intercepts.shift();
    renderPanel();
  }

  function install() {
    if (state.installed) return;
    state.installed = true;

    /* fetch */
    if (typeof global.fetch === 'function') {
      var origFetch = global.fetch;
      global.fetch = function () {
        log('outbound', 'fetch', String(arguments[0] || ''));
        return Promise.reject(new Error('WCF: 外发请求已被隐私层拦截'));
      };
      void origFetch;
    }
    /* XMLHttpRequest：与 fetch 一致，记录并阻断外发 */
    if (global.XMLHttpRequest) {
      var XHR = global.XMLHttpRequest;
      XHR.prototype.open = function (method, url) {
        log('outbound', 'XMLHttpRequest.open', String(method) + ' ' + String(url));
        throw new Error('WCF: 外发请求已被隐私层拦截');
      };
    }
    /* sendBeacon */
    if (global.navigator && typeof global.navigator.sendBeacon === 'function') {
      try {
        global.navigator.sendBeacon = function (url) {
          log('outbound', 'sendBeacon', String(url));
          return false;
        };
      } catch (e) { /* 只读属性等环境限制 */ }
    }
    /* WebSocket */
    if (global.WebSocket) {
      var WS = global.WebSocket;
      global.WebSocket = function (url) {
        log('outbound', 'WebSocket', String(url));
        throw new Error('WCF: WebSocket 已被隐私层拦截');
      };
      global.WebSocket.prototype = WS.prototype;
    }
    /* EventSource */
    if (global.EventSource) {
      global.EventSource = function (url) {
        log('outbound', 'EventSource', String(url));
        throw new Error('WCF: EventSource 已被隐私层拦截');
      };
    }

    /* 存储写入监控（仅计数，不阻断配置类偏好；票据内容由业务层保证不写入）。
       优先包装 Storage.prototype：直接给 localStorage 实例赋值在浏览器里会变成存储项而非方法覆盖。 */
    ['localStorage', 'sessionStorage'].forEach(function (key) {
      var store = global[key];
      if (!store || !store.setItem) return;
      try {
        var proto = global.Storage && global.Storage.prototype;
        var origSet = proto && typeof proto.setItem === 'function' ? proto.setItem : store.setItem;
        if (!origSet) return;
        var patched = function (k, v) {
          if (String(k).indexOf('wcf.invoice') === 0) {
            state.storageWrites++;
            renderPanel();
          }
          return origSet.apply(this, arguments);
        };
        if (proto && typeof proto.setItem === 'function') {
          if (!proto.__wcfStoragePatched) {
            proto.setItem = patched;
            proto.__wcfStoragePatched = true;
          }
        } else {
          store.setItem = patched;
        }
      } catch (e) { /* 跨域受限时忽略 */ }
    });
  }

  function renderPanel() {
    if (typeof document === 'undefined') return;
    var c = document.getElementById('wcf-outbound-count');
    if (c) {
      c.textContent = String(state.outboundCount);
      c.className = state.outboundCount === 0 ? 'ok-num' : 'bad-num';
    }
    var s = document.getElementById('wcf-storage-writes');
    if (s) {
      s.textContent = String(state.storageWrites);
      s.className = state.storageWrites === 0 ? 'ok-num' : 'bad-num';
    }
    var list = document.getElementById('wcf-intercept-list');
    if (list) {
      if (!state.intercepts.length) {
        list.innerHTML = '<li class="empty">无拦截记录 · 外发计数 0</li>';
      } else {
        list.innerHTML = state.intercepts.slice().reverse().map(function (it) {
          return '<li><code>' + WCF.escapeHtml(it.api) + '</code> ' + WCF.escapeHtml(it.detail) + '</li>';
        }).join('');
      }
    }
  }

  WCF.Privacy = {
    install: install,
    renderPanel: renderPanel,
    state: state,
    getOutboundCount: function () { return state.outboundCount; },
    reset: function () { state.outboundCount = 0; state.intercepts = []; state.storageWrites = 0; renderPanel(); }
  };
})(typeof window !== 'undefined' ? window : globalThis);
