/*
 * Runs before every game, straight from the page. Written in the oldest JavaScript there is, because it has to
 * work when nothing else does: it fills in what older phones lack, and a game that can't start says so
 * (to the player and to the server) instead of leaving a blank page.
 */
(function () {
  'use strict';
  // ---------- what older browsers lack ----------
  function add(on, name, fn) {
    if (on && !on[name]) Object.defineProperty(on, name, { value: fn, writable: true, configurable: true });
  }
  if (typeof globalThis === 'undefined') window.globalThis = window;
  function at(i) {
    i = Math.trunc(i) || 0;
    return this[i < 0 ? this.length + i : i];
  }
  add(Array.prototype, 'at', at);
  add(String.prototype, 'at', at);
  add(Object.getPrototypeOf(Int8Array.prototype), 'at', at);
  add(Array.prototype, 'findLast', function (f, self) {
    for (var i = this.length - 1; i >= 0; i--) if (f.call(self, this[i], i, this)) return this[i];
  });
  add(Array.prototype, 'findLastIndex', function (f, self) {
    for (var i = this.length - 1; i >= 0; i--) if (f.call(self, this[i], i, this)) return i;
    return -1;
  });
  add(Array.prototype, 'flat', function (deep) {
    deep = deep === undefined ? 1 : deep;
    return this.reduce(function (all, x) { return all.concat(deep > 0 && Array.isArray(x) ? x.flat(deep - 1) : [x]); }, []);
  });
  add(Array.prototype, 'flatMap', function (f, self) { return this.map(f, self).flat(); });
  add(Object, 'hasOwn', function (o, k) { return Object.prototype.hasOwnProperty.call(o, k); });
  add(Object, 'fromEntries', function (list) {
    var out = {};
    Array.from(list).forEach(function (e) { out[e[0]] = e[1]; });
    return out;
  });
  add(String.prototype, 'replaceAll', function (from, to) {
    if (from instanceof RegExp) return this.replace(from, to);
    return this.split(String(from)).join(typeof to === 'function' ? to(from) : to);
  });
  add(Promise, 'allSettled', function (list) {
    return Promise.all(Array.from(list).map(function (p) {
      return Promise.resolve(p).then(function (value) { return { status: 'fulfilled', value: value }; }, function (reason) { return { status: 'rejected', reason: reason }; });
    }));
  });
  add(window, 'queueMicrotask', function (f) { Promise.resolve().then(f); });
  // Only ever used on saved games, which are plain data.
  add(window, 'structuredClone', function (x) { return x === undefined ? x : JSON.parse(JSON.stringify(x)); });
  if (window.crypto && crypto.getRandomValues) add(Object.getPrototypeOf(crypto), 'randomUUID', function () {
    var b = Array.from(crypto.getRandomValues(new Uint8Array(16)));
    b[6] = (b[6] & 15) | 64;
    b[8] = (b[8] & 63) | 128;
    return b.map(function (x, i) { return (i === 4 || i === 6 || i === 8 || i === 10 ? '-' : '') + (x + 256).toString(16).slice(1); }).join('');
  });
  function replaceChildren() {
    while (this.lastChild) this.removeChild(this.lastChild);
    this.append.apply(this, arguments);
  }
  add(Element.prototype, 'replaceChildren', replaceChildren);
  add(DocumentFragment.prototype, 'replaceChildren', replaceChildren);
  function roundRect(x, y, w, h, r) {
    if (w < 0) { x += w; w = -w; }
    if (h < 0) { y += h; h = -h; }
    var list = typeof r === 'number' ? [r] : Array.isArray(r) && r.length ? r : [0];
    var a = list[0];
    var b = list.length > 1 ? list[1] : a;
    var c = list.length > 2 ? list[2] : a;
    var d = list.length > 3 ? list[3] : b;
    var k = Math.min(1, w / (a + b || 1), h / (b + c || 1), w / (c + d || 1), h / (d + a || 1));
    a *= k; b *= k; c *= k; d *= k;
    this.moveTo(x + a, y);
    this.arcTo(x + w, y, x + w, y + h, b);
    this.arcTo(x + w, y + h, x, y + h, c);
    this.arcTo(x, y + h, x, y, d);
    this.arcTo(x, y, x + w, y, a);
    this.closePath();
  }
  if (window.CanvasRenderingContext2D) add(CanvasRenderingContext2D.prototype, 'roundRect', roundRect);
  if (window.Path2D) add(Path2D.prototype, 'roundRect', roundRect);

  // The height you can see, for browsers without dvh: their 100vh runs on under the address bar.
  if (!(window.CSS && CSS.supports && CSS.supports('height', '1dvh'))) {
    var tall = function () { document.documentElement.style.setProperty('--vh', innerHeight / 100 + 'px'); };
    tall();
    window.addEventListener('resize', tall);
  }

  // ---------- a game that can't start ----------
  var FLAG = 'boot.fresh';
  var said = '';
  var sent = 0;
  var acted = false;
  function root() { return document.getElementById('root'); }
  function blank() { var r = root(); return !r || !r.childNodes.length; }
  function flag(v) {
    try {
      if (v === undefined) return sessionStorage.getItem(FLAG);
      if (v) sessionStorage.setItem(FLAG, v); else sessionStorage.removeItem(FLAG);
      return v;
    } catch (e) { return 'unknown'; }
  }
  function tell(what, stage) {
    if (sent >= 3 || navigator.onLine === false) return;
    sent++;
    try {
      var x = new XMLHttpRequest();
      x.open('POST', '/glint/api/trouble');
      x.setRequestHeader('content-type', 'application/json');
      x.send(JSON.stringify({ page: location.pathname, stage: stage, what: String(what).slice(0, 600), screen: innerWidth + 'x' + innerHeight + '@' + (window.devicePixelRatio || 1) }));
    } catch (e) { /* nothing more to be done */ }
  }
  /** Drops saved pages and files, but never progress or anything waiting to be sent. */
  function fresh(then) {
    var jobs = [];
    try {
      if (window.caches) jobs.push(caches.keys().then(function (keys) { return Promise.all(keys.filter(function (k) { return /^(pages|assets)-/.test(k); }).map(function (k) { return caches.delete(k); })); }));
      if (navigator.serviceWorker) jobs.push(navigator.serviceWorker.getRegistrations().then(function (all) { return Promise.all(all.map(function (r) { return r.unregister(); })); }));
    } catch (e) { /* no saved copies to drop */ }
    var gone = false;
    function go() { if (!gone) { gone = true; then(); } }
    Promise.all(jobs).then(go, go);
    setTimeout(go, 3000);
  }
  function show(title, text) {
    if (document.getElementById('boot-help')) return;
    var box = document.createElement('div');
    box.id = 'boot-help';
    box.setAttribute('role', 'alert');
    box.style.cssText = 'position:fixed;top:0;right:0;bottom:0;left:0;z-index:999;overflow:auto;padding:48px 24px;background:#1b2224;color:#fff;font:400 18px/1.5 system-ui,sans-serif';
    function put(tag, words, css) {
      var el = document.createElement(tag);
      el.textContent = words;
      el.style.cssText = css;
      box.appendChild(el);
      return el;
    }
    put('h1', title, 'margin:0 0 12px;font:700 30px/1.15 system-ui,sans-serif');
    put('p', text, 'margin:0 0 24px;max-width:32em');
    put('button', 'Try again', 'min-height:52px;padding:0 24px;border:0;border-radius:14px;background:#ffd84d;color:#1b2224;font:700 18px system-ui,sans-serif').onclick = function () {
      fresh(function () { location.reload(); });
    };
    var home = put('a', 'All games', 'display:inline-block;margin-left:20px;color:#fff;font-weight:700');
    home.href = '/';
    if (said) put('p', 'What went wrong: ' + said.slice(0, 200), 'margin:28px 0 0;font-size:14px;color:#b9c4c6;overflow-wrap:anywhere;word-break:break-word');
    document.body.appendChild(box);
  }
  function stuck(why) {
    if (acted || !blank()) return;
    acted = true;
    said = said || why;
    if (navigator.onLine === false) return show('You’re offline', 'This game hasn’t been saved on your phone yet. Connect once and it will open offline after that.');
    // The Long Innings keeps a complete copy of itself: a new version that didn't all arrive falls back to that.
    if (/^\/innings\//.test(location.pathname) && !/[?&]kept/.test(location.search) && window.caches && navigator.serviceWorker && navigator.serviceWorker.controller) {
      var on = function (page) {
        if (page) return location.replace('/innings/?kept' + location.hash);
        again();
      };
      return caches.open('innings-v1').then(function (c) { return c.match('/innings/'); }).then(on, function () { on(null); });
    }
    again();
  }
  function again() {
    var why = said;
    // The first time, it may only be an old saved copy.
    if (!flag()) {
      tell(why, 'retry');
      flag('1');
      return fresh(function () { location.reload(); });
    }
    tell(said, 'failed');
    show('This game couldn’t start', 'Your browser may be too old for it. Update Chrome from the Play Store, or open this page in a different browser. The problem has been reported.');
  }
  window.addEventListener('error', function (e) {
    var t = e.target;
    var file = t && t !== window && (t.tagName === 'SCRIPT' || (t.tagName === 'LINK' && t.rel !== 'icon')) ? t.src || t.href : '';
    if (t && t !== window && !file) return;
    if (file && !/\/assets\//.test(file)) return;
    var what = file ? 'Could not load ' + file.split('/').pop() : (e.message || 'Error') + ' at ' + (e.filename || '').split('/').pop() + ':' + e.lineno + ':' + e.colno;
    said = said || what;
    setTimeout(function () {
      if (blank()) stuck(what); else if (!file && !/ResizeObserver loop/.test(what)) tell(what, 'playing');
    }, 400);
  }, true);
  window.addEventListener('unhandledrejection', function (e) {
    var r = e.reason;
    var what = 'Promise: ' + ((r && (r.message || r.name)) || r);
    if (blank()) { said = said || what; setTimeout(function () { stuck(what); }, 400); }
  });
  window.addEventListener('load', function () {
    setTimeout(function () { if (blank()) stuck('Nothing appeared'); else flag(''); }, 4000);
  });
  if (!('noModule' in document.createElement('script'))) window.addEventListener('load', function () { said = 'This browser can’t run modules'; flag('1'); stuck(said); });
})();
