(function () {
  /* ---------- cookie consent ---------- */
  var CKEY = 'remotik-consent';
  var banner = document.getElementById('cookieBanner');
  function consentValue() { try { return localStorage.getItem(CKEY); } catch (e) { return null; } }
  if (banner) {
    if (!consentValue()) banner.hidden = false;
    banner.addEventListener('click', function (e) {
      var b = e.target.closest ? e.target.closest('[data-consent]') : null;
      if (!b) return;
      var v = b.getAttribute('data-consent');
      try { localStorage.setItem(CKEY, v); } catch (err) {}
      banner.hidden = true;
      if (v === 'granted' && typeof window.__fbGa === 'function') window.__fbGa();
    });
  }
  var cookieSettings = document.getElementById('cookieSettings');
  if (cookieSettings) {
    cookieSettings.addEventListener('click', function () { if (banner) banner.hidden = false; });
  }

  /* ---------- theme ---------- */
  var KEY = 'remotik-theme';
  var root = document.documentElement;
  var btn = document.querySelector('.theme-toggle');
  var mq = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;

  function stored() {
    try {
      var v = localStorage.getItem(KEY);
      return v === 'light' || v === 'dark' ? v : null;
    } catch (e) { return null; }
  }
  function paint(theme, persist) {
    root.setAttribute('data-theme', theme);
    if (persist) { try { localStorage.setItem(KEY, theme); } catch (e) {} }
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', theme === 'dark' ? '#0B1115' : '#F6FAF8');
    if (btn) {
      var label = theme === 'dark' ? 'تبديل إلى الوضع النهاري' : 'تبديل إلى الوضع الليلي';
      btn.setAttribute('aria-pressed', theme === 'dark' ? 'true' : 'false');
      btn.setAttribute('aria-label', label);
      btn.setAttribute('title', label);
    }
  }
  paint(root.getAttribute('data-theme') === 'dark' ? 'dark' : 'light', false);
  if (btn) {
    btn.addEventListener('click', function () {
      paint(root.getAttribute('data-theme') === 'dark' ? 'light' : 'dark', true);
    });
  }
  if (mq) {
    var onSystem = function (e) { if (!stored()) paint(e.matches ? 'dark' : 'light', false); };
    if (mq.addEventListener) mq.addEventListener('change', onSystem);
    else if (mq.addListener) mq.addListener(onSystem);
  }

  var toggle = document.querySelector('.menu-toggle');
  var mobile = document.getElementById('mobileNav');
  if (toggle && mobile) {
    toggle.addEventListener('click', function () {
      var open = mobile.getAttribute('data-open') === 'true';
      mobile.setAttribute('data-open', open ? 'false' : 'true');
      toggle.setAttribute('aria-expanded', open ? 'false' : 'true');
    });
  }

  var grid = document.getElementById('jobGrid');
  if (!grid) return;
  var form = document.getElementById('filterForm');
  var countLine = document.getElementById('countLine');
  var empty = document.getElementById('emptyState');
  var clearBtn = document.getElementById('clearFilters');
  var items = Array.prototype.slice.call(grid.querySelectorAll('.job-item'));
  var total = items.length;
  var params = new URLSearchParams(location.search);
  var state = {
    q: params.get('q') || '',
    cat: params.get('cat') || '',
    country: params.get('country') || '',
    level: params.get('level') || '',
    type: params.get('type') || '',
    salary: params.get('salary') === '1',
    fresh: params.get('fresh') === '1',
    saved: params.get('saved') === '1'
  };

  var norm = function (s) {
    return (s || '').toString().toLowerCase()
      .replace(/[\u064B-\u0652\u0670\u0640]/g, '')
      .replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').trim();
  };
  var freshCutoff = new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10);

  function apply() {
    var terms = norm(state.q).split(/\s+/).filter(Boolean);
    var shown = 0;
    items.forEach(function (el) {
      var ok = true;
      if (state.cat && el.dataset.cat !== state.cat) ok = false;
      if (ok && state.level && el.dataset.level !== state.level) ok = false;
      if (ok && state.type && el.dataset.type !== state.type) ok = false;
      if (ok && state.salary && el.dataset.salary !== '1') ok = false;
      if (ok && state.fresh && el.dataset.date < freshCutoff) ok = false;
      if (ok && state.saved && savedList().indexOf(el.dataset.slug) === -1) ok = false;
      if (ok && state.country) {
        var list = (el.dataset.country || '').split(' ');
        if (state.country === 'worldwide') { if (list.indexOf('worldwide') === -1) ok = false; }
        else if (list.indexOf(state.country) === -1 && list.indexOf('worldwide') === -1) ok = false;
      }
      if (ok && terms.length) {
        var hay = norm(el.dataset.search);
        ok = terms.every(function (t) { return hay.indexOf(t) !== -1; });
      }
      el.hidden = !ok;
      if (ok) shown++;
    });
    var isEn = (document.documentElement.lang || 'ar').indexOf('en') === 0;
    if (countLine) countLine.textContent = isEn
      ? (shown === total ? shown + ' jobs' : shown + ' of ' + total + ' jobs')
      : (shown === total ? total + ' وظيفة' : shown + ' من ' + total + ' وظيفة');
    var active = !!(state.q || state.cat || state.country || state.level || state.type || state.salary || state.fresh || state.saved);
    if (clearBtn) clearBtn.hidden = !active;
    if (empty) empty.hidden = shown !== 0;
    grid.hidden = shown === 0;
    syncUrl();
    syncControls();
  }

  function syncUrl() {
    var p = new URLSearchParams();
    if (state.q) p.set('q', state.q);
    ['cat', 'country', 'level', 'type'].forEach(function (k) { if (state[k]) p.set(k, state[k]); });
    if (state.salary) p.set('salary', '1');
    if (state.fresh) p.set('fresh', '1');
    if (state.saved) p.set('saved', '1');
    var qs = p.toString();
    history.replaceState(null, '', qs ? '/jobs/?' + qs : '/jobs/');
  }

  function syncControls() {
    if (!form) return;
    var map = { cat: 'f-cat', country: 'f-country', level: 'f-level', type: 'f-type' };
    Object.keys(map).forEach(function (k) {
      var el = document.getElementById(map[k]);
      if (el) el.value = state[k];
    });
    var qEl = document.getElementById('f-q');
    if (qEl && qEl.value !== state.q) qEl.value = state.q;
    Array.prototype.forEach.call(form.querySelectorAll('[data-toggle]'), function (btn) {
      btn.setAttribute('aria-pressed', state[btn.dataset.toggle] ? 'true' : 'false');
    });
  }

  var filtersToggle = document.getElementById('filtersToggle');
  var filterFields = document.getElementById('filterFields');
  if (filtersToggle && filterFields) {
    filtersToggle.addEventListener('click', function () {
      var open = filterFields.getAttribute('data-open') === 'true';
      filterFields.setAttribute('data-open', open ? 'false' : 'true');
      filtersToggle.setAttribute('aria-expanded', open ? 'false' : 'true');
    });
    if (state.cat || state.country || state.level || state.type || state.salary || state.fresh) {
      filterFields.setAttribute('data-open', 'true');
      filtersToggle.setAttribute('aria-expanded', 'true');
    }
  }

  if (form) {
    form.addEventListener('submit', function (e) { e.preventDefault(); });
    form.addEventListener('input', function (e) {
      var t = e.target;
      if (t.id === 'f-q') state.q = t.value;
      else if (t.name && t.name in state) state[t.name] = t.value;
      apply();
    });
    form.addEventListener('change', function (e) {
      var t = e.target;
      if (t.name && t.name in state) { state[t.name] = t.value; apply(); }
    });
    Array.prototype.forEach.call(form.querySelectorAll('[data-toggle]'), function (btn) {
      btn.addEventListener('click', function () {
        state[btn.dataset.toggle] = !state[btn.dataset.toggle];
        apply();
      });
    });
  }
  if (clearBtn) {
    clearBtn.addEventListener('click', function () {
      Object.keys(state).forEach(function (k) { state[k] = (k === 'salary' || k === 'fresh') ? false : ''; });
      if (form) {
        Array.prototype.forEach.call(form.querySelectorAll('input, select'), function (el) {
          if (el.type === 'checkbox' || el.type === 'radio') el.checked = false;
          else if (el.tagName === 'SELECT') el.selectedIndex = 0;
          else el.value = '';
        });
        Array.prototype.forEach.call(form.querySelectorAll('[data-toggle]'), function (btn) { btn.setAttribute('aria-pressed', 'false'); btn.classList.remove('is-on'); });
      }
      if (location.search) history.replaceState(null, '', location.pathname);
      apply();
    });
  }
  apply();

  /* ---------- saved jobs (localStorage only) ---------- */
  var SKEY = 'remotik-saved';
  function savedList() {
    try { var v = JSON.parse(localStorage.getItem(SKEY) || '[]'); return Array.isArray(v) ? v : []; } catch (e) { return []; }
  }
  function storeSaved(a) { try { localStorage.setItem(SKEY, JSON.stringify(a)); } catch (e) {} }
  function paintSave(btn, on) {
    btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    btn.classList.toggle('is-on', on);
    btn.setAttribute('aria-label', on ? 'إزالة من المحفوظة' : 'حفظ الوظيفة');
    btn.setAttribute('title', on ? 'إزالة من المحفوظة' : 'حفظ الوظيفة');
  }
  var saveBtns = document.querySelectorAll('[data-save]');
  if (saveBtns.length) {
    var initial = savedList();
    Array.prototype.forEach.call(saveBtns, function (b) { paintSave(b, initial.indexOf(b.dataset.save) > -1); });
  }
  document.addEventListener('click', function (e) {
    var b = e.target.closest ? e.target.closest('[data-save]') : null;
    if (!b) return;
    e.preventDefault();
    e.stopPropagation();
    var slug = b.dataset.save, list = savedList(), i = list.indexOf(slug);
    if (i > -1) list.splice(i, 1); else list.push(slug);
    storeSaved(list);
    paintSave(b, i === -1);
  });
})();
