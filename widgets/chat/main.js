// The packs' shared widget kit, put in front of every widget's own main.js when a pack is built.
// It sits on Lightair's widget bridge (window.lightair, /lightair.js) and gives each widget:
//   - its settings applied live: every field as a CSS variable on <html> (--accent, --textSize)
//     and as a data attribute (data-palette="aqua", data-reduce-motion="true"), on load and
//     whenever the streamer changes one (Lightair sends new values without reloading the page);
//   - small helpers for names, amounts, chat lines, time and storage;
//   - Kit.alerts(): the alert flow for a skin of Lightair's alert box (one alert at a time from
//     Lightair's queue, per-kind on/off and minimums, read-aloud, Skip).
var Kit = (function () {
  var root = document.documentElement;
  var listeners = [];
  var fields = {};

  function kebab(k) { return String(k).replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase(); }

  function apply(f) {
    fields = f || {};
    Object.keys(fields).forEach(function (k) {
      var v = fields[k];
      if (typeof v === 'number') root.style.setProperty('--' + k, String(v));
      else if (typeof v === 'string' && /^(#[0-9a-f]{3,8}|rgba?\(|hsla?\()/i.test(v.trim())) root.style.setProperty('--' + k, v.trim());
      if (typeof v === 'boolean' || (typeof v === 'string' && v.length <= 40 && !/[\n<>"]/.test(v))) {
        root.setAttribute('data-' + kebab(k), String(v));
      }
    });
    var reduce = fields.reduceMotion === true ||
      (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    root.classList.toggle('reduce-motion', !!reduce);
    listeners.forEach(function (fn) { try { fn(fields); } catch (e) { console.error(e); } });
  }

  if (window.lightair) {
    lightair.on('load', function (api) { apply(api.fields); });
    lightair.on('reload', function (api) { apply(api.fields); });
    lightair.on('fields', apply);
  }

  function esc(s) { return window.lightair ? lightair.escape(s) : String(s == null ? '' : s); }

  // what kind of event: follow, sub, paid, cheer, raid, redeem, message, deletion, notice
  function kind(e) {
    if (!e) return '';
    if (e.kind && e.kind.type === 'notice' && e.paid && e.paid.currency === 'CHANNEL_POINTS') return 'redeem';
    if (e.kind && e.kind.type === 'deletion') return 'deletion';
    return window.lightair ? lightair.kindOf(e) : (e.kind && e.kind.type) || '';
  }

  function name(e) { return (e && e.user && (e.user.display_name || e.user.login)) || (e && e.name) || ''; }

  // an event's amount as shown: "$25.00", "500 bits", "84 viewers", "7 months"
  function amount(e) {
    var k = kind(e);
    if (k === 'raid') return (e.kind.viewers || 0) + ' viewers';
    if (e.paid && e.paid.display) return e.paid.display;
    if (k === 'sub' && e.headline) {
      var m = /(\d+)\s*months?/i.exec(e.headline);
      if (m) return m[1] + (m[1] === '1' ? ' month' : ' months');
    }
    return '';
  }

  // the roles Lightair gives a user: broadcaster, moderator, vip, subscriber, member, verified
  function roles(e) { return (e && e.user && e.user.roles || []).map(function (r) { return String(r).toLowerCase(); }); }

  // the most important role, for a badge: broadcaster, mod, vip, sub, or ''
  function badge(e) {
    var r = roles(e);
    if (r.indexOf('broadcaster') >= 0) return 'host';
    if (r.indexOf('moderator') >= 0) return 'mod';
    if (r.indexOf('vip') >= 0) return 'vip';
    if (r.indexOf('subscriber') >= 0 || r.indexOf('member') >= 0) return 'sub';
    return '';
  }

  // a message as safe HTML: text, emotes as pictures, never the sender's own HTML
  function message(e, emoteSize) { return window.lightair ? lightair.render(e, emoteSize) : esc(e && e.text); }

  function icon(platform) { return window.lightair ? lightair.icon(platform) : ''; }

  // "{name} gave {amount}" with an event's values
  function format(template, e) { return window.lightair ? lightair.format(template, e) : String(template || ''); }

  // "2m", "1h", "now"
  function ago(ts, now) {
    var s = Math.max(0, Math.round(((now || Date.now()) - ts) / 1000));
    if (s < 45) return 'now';
    if (s < 3600) return Math.round(s / 60) + 'm';
    if (s < 86400) return Math.round(s / 3600) + 'h';
    return Math.round(s / 86400) + 'd';
  }

  // 3725 s -> "1:02:05"; 125 s -> "2:05"
  function clock(totalSeconds, alwaysHours) {
    var t = Math.max(0, Math.floor(totalSeconds));
    var h = Math.floor(t / 3600), m = Math.floor(t % 3600 / 60), s = t % 60;
    var mm = (h || alwaysHours) && m < 10 ? '0' + m : String(m);
    return (h || alwaysHours ? h + ':' : '') + mm + ':' + (s < 10 ? '0' + s : s);
  }

  function get(k, fallback) {
    var v = window.lightair && lightair.storage ? lightair.storage[k] : undefined;
    return v === undefined || v === null ? fallback : v;
  }
  function put(k, v) { if (window.lightair) lightair.store(k, v); }

  // every event Lightair has sent so far (the recent ones first given on load, then live),
  // oldest first, without repeats; fn(list, newest) runs each time it changes
  function history(fn, max) {
    var list = [], seen = {};
    max = max || 100;
    function add(e) {
      if (!e || seen[e.id]) return false;
      seen[e.id] = true;
      if (kind(e) === 'deletion') {
        var k = e.kind;
        list = list.filter(function (x) {
          return !((k.native_id && x.native_id === k.native_id) || (k.user_id && x.user && x.user.id === k.user_id));
        });
        return true;
      }
      list.push(e);
      if (list.length > max) list.shift();
      return true;
    }
    if (window.lightair) {
      lightair.on('load', function (api) { (api.recents || []).forEach(add); fn(list, null); });
      lightair.on('event', function (e) { if (add(e)) fn(list, e); });
    }
    return { list: function () { return list; } };
  }

  // The alert flow for a skin of Lightair's alert box. opts:
  //   show(e, kind, fields): put the alert on screen (return nothing)
  //   hide(): start taking it off
  //   outMs: how long hide's exit takes (default 500)
  // Fields it reads (the built-in alert box's names): duration, speak, <kind>Enabled, paidMin,
  // cheerMin, <kind>Text, <kind>Sound, volume.
  function alerts(opts) {
    var timer = null, showing = false, audio = new Audio();
    function end() {
      if (!showing) return;
      showing = false;
      clearTimeout(timer);
      try { opts.hide(); } catch (err) { console.error(err); }
      setTimeout(function () { lightair.done(); }, opts.outMs == null ? 500 : opts.outMs);
    }
    if (!window.lightair) return;
    lightair.on('skip', end);
    lightair.on('sound', function (m) {
      var a = new Audio(lightair.file(m.file));
      a.volume = Math.min(1, (+m.volume || 100) / 100);
      a.play().catch(function () {});
    });
    lightair.on('alert', function (e) {
      var f = fields, k = kind(e);
      var min = k === 'paid' ? +f.paidMin || 0 : k === 'cheer' ? +f.cheerMin || 0 : 0;
      if (f[k + 'Enabled'] === false || (e.paid && e.paid.amount < min)) return lightair.done();
      showing = true;
      try { opts.show(e, k, f); } catch (err) { console.error(err); }
      var snd = f[k + 'Sound'];
      if (snd) {
        audio.src = lightair.file(snd);
        audio.volume = Math.min(1, (+f.volume || 0) / 100);
        audio.play().catch(function () {});
      }
      if (f.speak && e.text && (k === 'paid' || k === 'cheer')) lightair.speak(e.text);
      clearTimeout(timer);
      timer = setTimeout(end, Math.max(1, +f.duration || 8) * 1000);
    });
  }

  return {
    onFields: function (fn) { listeners.push(fn); if (window.lightair && lightair.loaded) fn(fields); },
    fields: function () { return fields; },
    esc: esc, kind: kind, name: name, amount: amount, roles: roles, badge: badge, message: message,
    icon: icon, format: format, ago: ago, clock: clock, get: get, put: put, history: history, alerts: alerts
  };
})();

// Round One's theme and icons, shared by every widget in the pack.
var RO = (function () {
  var root = document.documentElement;
  var PAL = { yellow: '#FFE53B', blue: '#2E9CFF', orange: '#FF8A1F', mint: '#35E0A1' };
  function theme(f) {
    var ac = f.palette === 'custom' ? (f.accent || PAL.yellow) : (PAL[f.palette] || PAL.yellow);
    var set = function (k, v) { root.style.setProperty(k, v); };
    set('--ac', ac);
    set('--pl', String((+f.plateOpacity || 90) / 100));
    set('--k', String((+f.textSize || 100) / 100));
  }
  Kit.onFields(theme);

  var G = {
    follow: 'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM2.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6M19 8v6M16 11h6',
    sub: 'M12 2.5l2.9 6 6.6.9-4.8 4.6 1.2 6.5L12 17.4 6.1 20.5l1.2-6.5L2.5 9.4l6.6-.9z',
    paid: 'M12 2.5l8 4.5v10l-8 4.5-8-4.5V7zM12 6.5v11M9.5 9.5h3.8a1.8 1.8 0 0 1 0 3.5h-2.6a1.8 1.8 0 0 0 0 3.5h3.8',
    cheer: 'M12 2.5l9.5 9.5-9.5 9.5L2.5 12zM12 8l4 4-4 4-4-4z',
    raid: 'M4 5l8 7-8 7M12 5l8 7-8 7',
    redeem: 'M3 8h18v3a2 2 0 0 0 0 4v3H3v-3a2 2 0 0 0 0-4zM14 8v10',
    host: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z',
    mod: 'M12 3l8 3v6c0 4.5-3.2 7.6-8 9-4.8-1.4-8-4.5-8-9V6z', vip: 'M12 3l9 9-9 9-9-9z', none: 'M8 12h8',
    chat: 'M4 5h16v11H11l-5 4v-4H4z M8 9h8M8 12h5'
  };
  var ROLE = { host: '#ffe53b', mod: '#35e0a1', vip: '#ff8a1f', sub: '#b46cff', none: '#5a5e7a' };
  // follow blue, sub violet, donation the accent, cheer mint, raid orange, redeem white
  var COL = { follow: '#2e9cff', sub: '#b46cff', paid: 'var(--ac)', cheer: '#35e0a1', raid: '#ff8a1f', redeem: '#ffffff' };
  function icon(name, size, sw, col, style) {
    return '<svg class="ic" width="' + size + '" height="' + size + '" viewBox="0 0 24 24" style="stroke:' + col + ';stroke-width:' + sw + ';' + (style || '') + '" aria-hidden="true"><path d="' + (G[name === 'sub_role' ? 'sub' : name] || '') + '"/></svg>';
  }
  var NAMES = ['#ffe53b', '#35e0a1', '#c9a3ff', '#ff9d3d', '#7cc4ff', '#ffb36b'];
  function nameColour(n) {
    var h = 0;
    for (var i = 0; i < n.length; i++) h = (h * 31 + n.charCodeAt(i)) >>> 0;
    return NAMES[h % NAMES.length];
  }
  function months(e) { var m = /(\d+)\s*months?/i.exec(e.headline || ''); return m ? +m[1] : 0; }
  function detail(e) {
    var k = Kit.kind(e), a = Kit.amount(e);
    switch (k) {
      case 'follow': return 'FOLLOW';
      case 'sub': return months(e) ? 'SUB ' + months(e) + ' MO' : 'SUB';
      case 'paid': return a || 'DONATION';
      case 'cheer': return (e.paid && e.paid.amount != null ? e.paid.amount + ' BITS' : a).toUpperCase();
      case 'raid': return 'RAID ' + ((e.kind && e.kind.viewers) || 0);
      case 'redeem': return 'REDEEM';
      default: return '';
    }
  }
  // shrink a name that doesn't fit its line (base: its size in px at normal text size)
  function fit(el, base) {
    if (!el) return;
    el.style.fontSize = '';
    var run = function () {
      el.style.fontSize = '';
      if (el.clientWidth > 0 && el.scrollWidth > el.clientWidth + 1) {
        var r = Math.max(0.55, el.clientWidth / el.scrollWidth - 0.01);
        el.style.fontSize = 'calc(' + base + 'px * var(--k) * ' + r.toFixed(3) + ')';
      }
    };
    run();
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(run);
  }
  return { fit: fit, icon: icon, ROLE: ROLE, COL: COL, nameColour: nameColour, detail: detail, months: months };
})();

// Round One chat: "Lobby chat", one line per message with a platform icon, a role glyph and a
// coloured name, newest at the bottom; the oldest scroll off the top.
var list = document.getElementById('list');
function shown(e, f) {
  if (Kit.kind(e) !== 'message' || !e.user) return false;
  if (f.hideCommands !== false && /^\s*!/.test(e.text || '')) return false;
  var hidden = String(f.hideUsers || '').toLowerCase().split(',').map(function (s) { return s.trim(); }).filter(Boolean);
  return hidden.indexOf(Kit.name(e).toLowerCase()) < 0 && hidden.indexOf((e.user.login || '').toLowerCase()) < 0;
}
function row(e, f) {
  var d = document.createElement('div');
  d.className = 'm';
  d.dataset.id = e.native_id || e.id;
  d.dataset.user = e.user.id;
  var b = Kit.badge(e) || 'none', html = '';
  if (f.showPlatform !== false && e.platform) html += '<img class="pf" alt="" src="' + Kit.icon(e.platform) + '">';
  if (f.showBadges !== false) html += RO.icon(b === 'sub' ? 'sub_role' : b, 20, 2, RO.ROLE[b]).replace('class="ic"', 'class="ic g"');
  var colour = f.ownColours && e.user.color ? Kit.esc(e.user.color) : RO.nameColour(Kit.name(e));
  d.innerHTML = html + '<b style="color:' + colour + '">' + Kit.esc(Kit.name(e)) + '</b>  ' + Kit.message(e, '1.3em');
  return d;
}
function links() {
  var u = {};
  Array.prototype.forEach.call(list.children, function (d) { u[d.dataset.user] = 1; });
  var n = Object.keys(u).length;
  document.getElementById('links').textContent = n + (n === 1 ? ' link' : ' links');
}
function trim() {
  var max = Math.max(1, +Kit.fields().maxMessages || 8);
  while (list.children.length > max) list.removeChild(list.firstChild);
  while (list.children.length > 1 && list.scrollHeight > list.clientHeight + 1) list.removeChild(list.firstChild);
  links();
}
function add(e, animate) {
  var f = Kit.fields();
  if (!shown(e, f)) return;
  var d = row(e, f);
  if (animate) d.classList.add('new');
  list.appendChild(d);
  if (animate) requestAnimationFrame(function () { requestAnimationFrame(function () { d.classList.remove('new'); }); });
  trim();
  var life = +f.lifetime || 0;
  if (life > 0) setTimeout(function () { d.classList.add('gone'); setTimeout(function () { d.remove(); links(); }, 450); }, life * 1000);
}
function remove(e) {
  var k = e.kind || {};
  Array.prototype.slice.call(list.children).forEach(function (d) {
    if ((k.native_id && d.dataset.id === k.native_id) || (k.user_id && d.dataset.user === k.user_id)) d.remove();
  });
  links();
}
Kit.onFields(function (f) { document.getElementById('title').textContent = f.title || 'Lobby chat'; links(); });
lightair.on('load', function (api) {
  list.innerHTML = '';
  if (!(+Kit.fields().lifetime > 0)) (api.recents || []).forEach(function (e) { add(e, false); });
  links();
});
lightair.on('event', function (e) {
  if (Kit.kind(e) === 'deletion') remove(e);
  else add(e, true);
});
