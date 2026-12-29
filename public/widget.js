(function () {
  'use strict';

  var scriptTag = document.currentScript;
  var widgetKey = scriptTag && scriptTag.getAttribute('data-key');
  if (!widgetKey) {
    console.error('invoices.kz widget: data-key attribute missing on the script tag');
    return;
  }

  // Always the APEX host, never www: www.invoices.kz answers every request
  // (CORS preflight included) with a 308 to the apex, and browsers refuse to
  // follow a redirect on a preflight -- so a www API_BASE meant no visitor
  // message ever left a seller's site (found 15.10.2026). Snippets already
  // pasted on sellers' sites still load www/widget.js; that load follows the
  // redirect to this file, so they pick up this fix without re-pasting.
  var API_BASE = 'https://invoices.kz/api/ai-agent/widget';
  var STORAGE_KEY = 'invoiceskz_widget_visitor_id';
  var POLL_INTERVAL_MS = 5000;

  function generateId() {
    return (typeof crypto !== 'undefined' && crypto.randomUUID) ? crypto.randomUUID() : (String(Date.now()) + Math.random().toString(16).slice(2));
  }

  function getVisitorId() {
    try {
      var id = localStorage.getItem(STORAGE_KEY);
      if (!id) {
        id = generateId();
        localStorage.setItem(STORAGE_KEY, id);
      }
      return id;
    } catch (e) {
      // Sandboxed iframe, strict privacy mode, etc. -- degrade to a
      // session-only id rather than breaking the whole widget.
      return generateId();
    }
  }

  var visitorId = getVisitorId();
  var since = null;
  var shownIds = {};
  var pollTimer = null;
  var isOpen = false;

  var host = document.createElement('div');
  host.style.cssText = 'position:fixed;bottom:20px;right:20px;z-index:2147483000;';
  document.body.appendChild(host);
  var root = host.attachShadow({ mode: 'open' });

  var style = document.createElement('style');
  style.textContent = [
    '.bubble{width:56px;height:56px;border-radius:50%;background:#4f46e5;color:#fff;border:none;cursor:pointer;box-shadow:0 4px 14px rgba(0,0,0,0.25);font-size:26px;display:flex;align-items:center;justify-content:center;}',
    '.panel{display:none;flex-direction:column;width:320px;height:440px;background:#fff;border-radius:14px;box-shadow:0 10px 40px rgba(0,0,0,0.25);position:absolute;bottom:70px;right:0;overflow:hidden;font-family:system-ui,sans-serif;}',
    '.panel.open{display:flex;}',
    '.header{background:#4f46e5;color:#fff;padding:12px 14px;font-size:14px;font-weight:600;}',
    '.messages{flex:1;overflow-y:auto;padding:10px;display:flex;flex-direction:column;gap:8px;}',
    '.msg{max-width:80%;padding:8px 10px;border-radius:10px;font-size:13px;line-height:1.4;white-space:pre-wrap;}',
    '.msg.in{align-self:flex-end;background:#4f46e5;color:#fff;}',
    '.msg.out{align-self:flex-start;background:#f1f1f4;color:#111;}',
    '.photo{max-width:70%;border-radius:12px;margin:2px 0 4px;display:block}.buttons{display:flex;flex-wrap:wrap;gap:6px;margin-top:6px;}',
    '.btn{border:1px solid #4f46e5;color:#4f46e5;background:#fff;border-radius:8px;padding:5px 9px;font-size:12px;cursor:pointer;}',
    '.inputRow{display:flex;border-top:1px solid #eee;padding:8px;gap:6px;}',
    '.inputRow input{flex:1;border:1px solid #ddd;border-radius:8px;padding:8px 10px;font-size:13px;outline:none;}',
    '.inputRow button{background:#4f46e5;color:#fff;border:none;border-radius:8px;padding:8px 12px;font-size:13px;cursor:pointer;}',
  ].join('\n');
  root.appendChild(style);

  var bubble = document.createElement('button');
  bubble.className = 'bubble';
  bubble.textContent = '💬';
  root.appendChild(bubble);

  var panel = document.createElement('div');
  panel.className = 'panel';
  panel.innerHTML =
    '<div class="header">Чат с нами</div>' +
    '<div class="messages"></div>' +
    '<div class="inputRow"><input type="text" placeholder="Напишите сообщение…" /><button>➤</button></div>';
  root.appendChild(panel);

  var messagesEl = panel.querySelector('.messages');
  var inputEl = panel.querySelector('input');
  var sendBtn = panel.querySelector('.inputRow button');

  function renderMessage(m) {
    var row = document.createElement('div');
    row.className = 'msg ' + (m.direction === 'inbound' ? 'in' : 'out');
    row.textContent = m.text;
    messagesEl.appendChild(row);

    // Product photo, when the reply carries one. Appended as its own element
    // rather than inside the bubble so a slow or dead image URL cannot push
    // the answer text around after it has been read. textContent above keeps
    // the text itself inert; this is the only element built from server data.
    if (m.imageUrl) {
      var img = document.createElement('img');
      img.className = 'photo';
      img.src = m.imageUrl;
      img.alt = '';
      img.loading = 'lazy';
      // A broken link leaves the answer intact instead of a broken-image icon.
      img.onerror = function () { img.remove(); };
      messagesEl.appendChild(img);
    }

    if (m.buttons && m.buttons.length > 0) {
      var wrap = document.createElement('div');
      wrap.className = 'buttons';
      m.buttons.forEach(function (b) {
        var btn = document.createElement('button');
        btn.className = 'btn';
        btn.textContent = b.label;
        btn.onclick = function () { send(b.payload, true); };
        wrap.appendChild(btn);
      });
      messagesEl.appendChild(wrap);
    }
    messagesEl.scrollTop = messagesEl.scrollHeight;
  }

  // createdAt has microseconds, which Date drops, so whole seconds are compared
  // through Date and the fraction as digits. Postgres trims trailing zeros of
  // the fraction, hence the padding.
  function isLater(a, b) {
    var re = /^(.+:\d{2}:\d{2})(?:\.(\d+))?(.*)$/;
    var pa = re.exec(a);
    var pb = re.exec(b);
    if (!pa || !pb) return a > b;
    var diff = Date.parse(pa[1] + pa[3]) - Date.parse(pb[1] + pb[3]);
    if (diff !== 0) return diff > 0;
    return ((pa[2] || '') + '000000000').slice(0, 9) > ((pb[2] || '') + '000000000').slice(0, 9);
  }

  // Polls overlap: the timer keeps ticking while send() asks for the reply at
  // once, and a slow response can land after a newer one. Two polls with the
  // same `since` both carry the same message, so each id is drawn only once and
  // `since` only moves forward.
  function poll() {
    var url = API_BASE + '/messages?widgetKey=' + encodeURIComponent(widgetKey) + '&visitorId=' + encodeURIComponent(visitorId) + (since ? '&since=' + encodeURIComponent(since) : '');
    fetch(url).then(function (r) { return r.json(); }).then(function (data) {
      var messages = data.messages || [];
      messages.forEach(function (m) {
        if (!since || isLater(m.createdAt, since)) since = m.createdAt;
        if (m.direction !== 'outbound' || shownIds[m.id]) return;
        shownIds[m.id] = true;
        renderMessage(m);
      });
    }).catch(function () { /* transient network hiccup -- next tick retries */ });
  }

  function startPolling() {
    if (pollTimer) return;
    poll();
    pollTimer = setInterval(poll, POLL_INTERVAL_MS);
  }

  function stopPolling() {
    if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }
  }

  function send(text, isButtonClick, onDone) {
    if (!text) { if (onDone) onDone(); return; }
    if (!isButtonClick) {
      renderMessage({ direction: 'inbound', text: text, buttons: null });
    }
    fetch(API_BASE + '/message', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ widgetKey: widgetKey, visitorId: visitorId, text: text, isButtonClick: !!isButtonClick }),
    }).then(function () { poll(); }).catch(function () { /* the next scheduled poll still runs */ }).then(function () {
      if (onDone) onDone();
    });
  }

  var sending = false;
  sendBtn.onclick = function () {
    // Guards the free-text path specifically -- a flow button click is
    // already self-guarding (a second tap on the same button resolves as
    // stale once the first click has advanced the conversation's own
    // active_step_id), but a plain typed message triggering a real,
    // billable AI reply has no such natural protection against a double
    // click or an accidental double-tap.
    if (sending) return;
    var text = inputEl.value.trim();
    if (!text) return;
    inputEl.value = '';
    sending = true;
    sendBtn.disabled = true;
    send(text, false, function () {
      sending = false;
      sendBtn.disabled = false;
    });
  };
  inputEl.addEventListener('keydown', function (e) {
    if (e.key === 'Enter') sendBtn.onclick();
  });

  bubble.onclick = function () {
    isOpen = !isOpen;
    panel.classList.toggle('open', isOpen);
    if (isOpen) startPolling(); else stopPolling();
  };
})();
