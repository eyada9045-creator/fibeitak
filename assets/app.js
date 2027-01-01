(function () {
  var DICT = (window.MASAR_I18N || { ar: {}, en: {} });
  var LKEY = 'masar-lang';
  var root = document.documentElement;

  function lang() {
    return root.getAttribute('data-lang') === 'en' ? 'en' : 'ar';
  }

  /* the page's English strings, written by the build into one JSON block */
  var _swap = null;
  function swapDict() {
    if (_swap) return _swap;
    _swap = {};
    var el = document.getElementById('i18nEn');
    if (el) { try { _swap = JSON.parse(el.textContent) || {}; } catch (e) { _swap = {}; } }
    return _swap;
  }

  /* ---------- language toggle ---------- */
  function applyLang(l) {
    var dict = DICT[l] || DICT.ar;
    root.setAttribute('data-lang', l);
    root.setAttribute('lang', l);
    root.setAttribute('dir', l === 'en' ? 'ltr' : 'rtl');
    Array.prototype.forEach.call(document.querySelectorAll('[data-i18n]'), function (el) {
      var v = dict[el.getAttribute('data-i18n')];
      if (v != null) el.textContent = v;
    });
    Array.prototype.forEach.call(document.querySelectorAll('[data-i18n-ph]'), function (el) {
      var v = dict[el.getAttribute('data-i18n-ph')];
      if (v != null) el.setAttribute('placeholder', v);
    });
    Array.prototype.forEach.call(document.querySelectorAll('[data-i18n-aria]'), function (el) {
      var v = dict[el.getAttribute('data-i18n-aria')];
      if (v != null) el.setAttribute('aria-label', v);
    });
    /* Values that exist in both languages: the Arabic is the page's own text and the English
       lives in this page's JSON block, so the Arabic document carries no English at all. */
    Array.prototype.forEach.call(document.querySelectorAll('[data-swap]'), function (el) {
      if (!el.__arText) el.__arText = el.textContent;
      var key = el.getAttribute('data-swap');
      var v = l === 'en' ? swapDict()[key] : null;
      el.textContent = (v != null) ? v : el.__arText;
    });
    /* Blocks that carry markup (the static pages' bodies): English lives in a JSON script. */
    Array.prototype.forEach.call(document.querySelectorAll('[data-en-html]'), function (el) {
      if (!el.getAttribute('data-ar-html')) el.setAttribute('data-ar-html', el.innerHTML);
      if (l === 'en') {
        var src = document.getElementById(el.getAttribute('data-en-html'));
        if (src) { try { el.innerHTML = JSON.parse(src.textContent); } catch (e) {} }
      } else {
        el.innerHTML = el.getAttribute('data-ar-html');
      }
    });
    Array.prototype.forEach.call(document.querySelectorAll('[data-i18n-title]'), function (el) {
      var v = dict[el.getAttribute('data-i18n-title')];
      if (v != null) el.setAttribute('title', v);
    });
    var lt = document.getElementById('langToggle');
    var lbl = document.getElementById('langToggleLabel');
    if (lt && lbl) {
      lbl.textContent = l === 'en' ? 'عربي' : 'EN';
      lt.setAttribute('aria-pressed', l === 'en' ? 'true' : 'false');
      var nextLabel = l === 'en' ? (dict.langToAr || 'Switch to Arabic') : (dict.langToEn || 'Switch to English');
      lt.setAttribute('aria-label', nextLabel);
      lt.setAttribute('title', nextLabel);
    }
    if (typeof window.__masarRepaint === 'function') window.__masarRepaint();
  }

  var langToggle = document.getElementById('langToggle');
  if (langToggle) {
    langToggle.addEventListener('click', function () {
      var next = lang() === 'en' ? 'ar' : 'en';
      try { localStorage.setItem(LKEY, next); } catch (e) {}
      applyLang(next);
    });
  }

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
    if (meta) meta.setAttribute('content', theme === 'dark' ? '#0B1115' : '#0B7C5E');
    if (btn) {
      var dict = DICT[lang()] || DICT.ar;
      var label = theme === 'dark' ? (dict.themeToDay || '') : (dict.themeToNight || '');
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

  var menuToggle = document.querySelector('.menu-toggle');
  var mobile = document.getElementById('mobileNav');
  if (menuToggle && mobile) {
    menuToggle.addEventListener('click', function () {
      var open = mobile.getAttribute('data-open') === 'true';
      mobile.setAttribute('data-open', open ? 'false' : 'true');
      menuToggle.setAttribute('aria-expanded', open ? 'false' : 'true');
    });
  }

  /* ---------- jobs filters (search bar + side rail share one state) ---------- */
  var grid = document.getElementById('jobGrid');
  var form = document.getElementById('filterForm');
  var countLine = document.getElementById('countLine');
  var empty = document.getElementById('emptyState');
  var clearBtn = document.getElementById('clearFilters');
  var items = grid ? Array.prototype.slice.call(grid.querySelectorAll('.job-item')) : [];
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
    if (!grid) return;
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
    var isEn = lang() === 'en';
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
    /* keep the page we are on: the English tree filters at /en/jobs/ and must not lose its prefix */
    var base = location.pathname || '/jobs/';
    history.replaceState(null, '', qs ? base + '?' + qs : base);
  }

  function syncControls() {
    var map = { cat: 'f-cat', country: 'f-country', level: 'f-level', type: 'f-type' };
    Object.keys(map).forEach(function (k) {
      var el = document.getElementById(map[k]);
      if (el) el.value = state[k];
    });
    var qEl = document.getElementById('f-q');
    if (qEl && qEl.value !== state.q) qEl.value = state.q;
    Array.prototype.forEach.call(document.querySelectorAll('[data-toggle]'), function (b) {
      b.setAttribute('aria-pressed', state[b.dataset.toggle] ? 'true' : 'false');
    });
  }

  var filtersToggle = document.getElementById('filtersToggle');
  var filterFields = document.getElementById('filterFields');
  function setDrawer(open) {
    if (!filterFields) return;
    filterFields.setAttribute('data-open', open ? 'true' : 'false');
    if (filtersToggle) filtersToggle.setAttribute('aria-expanded', open ? 'true' : 'false');
  }
  if (filtersToggle && filterFields) {
    filtersToggle.addEventListener('click', function () {
      setDrawer(filterFields.getAttribute('data-open') !== 'true');
    });
  }
  var filtersClose = document.getElementById('filtersClose');
  if (filtersClose) filtersClose.addEventListener('click', function () { setDrawer(false); });
  if (filterFields && (state.cat || state.country || state.level || state.type || state.salary || state.fresh)) setDrawer(true);

  if (grid) {
    document.addEventListener('input', function (e) {
      var t = e.target;
      if (t.id === 'f-q') { state.q = t.value; apply(); }
    });
    document.addEventListener('change', function (e) {
      var t = e.target;
      if (t.name && t.name in state && t.closest && t.closest('.filters-rail, #filterForm')) { state[t.name] = t.value; apply(); }
    });
    document.addEventListener('click', function (e) {
      var b = e.target.closest ? e.target.closest('[data-toggle]') : null;
      if (!b || !b.dataset.toggle) return;
      e.preventDefault();
      state[b.dataset.toggle] = !state[b.dataset.toggle];
      apply();
    });
    if (form) form.addEventListener('submit', function (e) { e.preventDefault(); apply(); });
    if (clearBtn) {
      clearBtn.addEventListener('click', function () {
        Object.keys(state).forEach(function (k) { state[k] = (k === 'salary' || k === 'fresh' || k === 'saved') ? false : ''; });
        Array.prototype.forEach.call(document.querySelectorAll('#filterForm input, #filterForm select, .filters-rail input, .filters-rail select'), function (el) {
          if (el.tagName === 'SELECT') el.selectedIndex = 0; else el.value = '';
        });
        Array.prototype.forEach.call(document.querySelectorAll('[data-toggle]'), function (b) { b.setAttribute('aria-pressed', 'false'); });
        if (location.search) history.replaceState(null, '', location.pathname);
        apply();
      });
    }
  }

  /* ---------- saved jobs (localStorage only) ---------- */
  var SKEY = 'remotik-saved';
  function savedList() {
    try { var v = JSON.parse(localStorage.getItem(SKEY) || '[]'); return Array.isArray(v) ? v : []; } catch (e) { return []; }
  }
  function storeSaved(a) { try { localStorage.setItem(SKEY, JSON.stringify(a)); } catch (e) {} }
  function paintSave(b, on) {
    var dict = DICT[lang()] || DICT.ar;
    var label = on ? (dict.cardSaved || '') : (dict.cardSave || '');
    b.setAttribute('aria-pressed', on ? 'true' : 'false');
    b.classList.toggle('is-on', on);
    b.setAttribute('aria-label', label);
    b.setAttribute('title', label);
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
    if (state.saved) apply();
  });

  /* ---------- companies directory search ---------- */
  var coGrid = document.getElementById('companyGrid');
  if (coGrid) {
    var coInput = document.getElementById('coSearch');
    var coEmpty = document.getElementById('coEmpty');
    var coCount = document.getElementById('coCountLine');
    var cards = Array.prototype.slice.call(coGrid.querySelectorAll('.company-card'));
    var coApply = function () {
      var q = norm(coInput ? coInput.value : '');
      var shown = 0;
      cards.forEach(function (c) {
        var ok = !q || norm(c.dataset.name).indexOf(q) !== -1;
        c.hidden = !ok;
        if (ok) shown++;
      });
      if (coEmpty) coEmpty.hidden = shown !== 0;
      if (coCount) coCount.textContent = lang() === 'en' ? shown + ' companies' : shown + ' شركة';
    };
    if (coInput) coInput.addEventListener('input', coApply);
    window.__masarCoApply = coApply;
  }

  /* ---------- repaint hooks for the language toggle ---------- */
  window.__masarRepaint = function () {
    if (grid) apply();
    if (window.__masarCoApply) window.__masarCoApply();
    Array.prototype.forEach.call(document.querySelectorAll('[data-save]'), function (b) {
      paintSave(b, b.getAttribute('aria-pressed') === 'true');
    });
    paint(root.getAttribute('data-theme') === 'dark' ? 'dark' : 'light', false);
  };

  /* ---------- apply button and search loading states ---------- */
  Array.prototype.forEach.call(document.querySelectorAll('[data-loading-label]'), function (a) {
    a.addEventListener('click', function () {
      if (a.classList.contains('is-loading')) return;
      var label = a.querySelector('span') || a;
      if (!a.__orig) a.__orig = label.textContent;
      a.classList.add('is-loading');
      label.textContent = a.getAttribute('data-loading-label');
      setTimeout(function () {
        a.classList.remove('is-loading');
        label.textContent = a.__orig;
      }, 6000);
    });
  });
  Array.prototype.forEach.call(document.querySelectorAll('form.hero-search, form#filterForm'), function (f) {
    f.addEventListener('submit', function () {
      var b = f.querySelector('button[type=submit], .btn');
      if (!b) return;
      var t = b.querySelector('span') || b;
      if (!b.__orig) b.__orig = t.textContent;
      b.classList.add('is-loading');
      t.textContent = lang() === 'en' ? 'Searching…' : 'بندوّر…';
      setTimeout(function () { b.classList.remove('is-loading'); t.textContent = b.__orig; }, 2500);
    });
  });

  applyLang(lang());
  if (grid) apply();
  if (window.__masarCoApply) window.__masarCoApply();
})();

/* ---------- saved jobs page: renders the local list from window.__MASAR_JOBS ---------- */
(function () {
  var grid = document.getElementById('savedGrid');
  if (!grid || !window.__MASAR_JOBS) return;
  var SKEY = 'remotik-saved';
  var wrap = document.getElementById('savedWrap');
  var empty = document.getElementById('savedEmpty');
  var countEl = document.getElementById('savedCount');
  var byslug = {};
  window.__MASAR_JOBS.forEach(function (j) { byslug[j.s] = j; });
  function list() {
    try { var v = JSON.parse(localStorage.getItem(SKEY) || '[]'); return Array.isArray(v) ? v : []; } catch (e) { return []; }
  }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]; }); }
  function card(j) {
    return '<article class="job-card saved-card"><div class="job-card-top"><div class="jc-head">' +
      '<h3><a href="/jobs/' + esc(j.s) + '/">' + esc(j.t) + '</a></h3>' +
      '<span class="company">' + esc(j.c) + '</span></div></div>' +
      '<div class="tags"><span class="chip chip-accent">' + esc(j.k) + '</span><span class="chip">' + esc(j.ty) + '</span><span class="chip">' + esc(j.lv) + '</span></div>' +
      '<div class="foot"><span class="foot-loc">' + esc(j.loc) + '</span>' +
      '<button type="button" class="save-btn" data-save="' + esc(j.s) + '" aria-pressed="true" aria-label="إزالة من المحفوظة" title="إزالة من المحفوظة"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 4h12v16l-6-4-6 4z"/></svg></button></div>' +
      '<a class="card-cta" href="/jobs/' + esc(j.s) + '/">عرض الوظيفة</a></article>';
  }
  function render() {
    var slugs = list().filter(function (s) { return byslug[s]; });
    grid.innerHTML = slugs.map(function (s) { return card(byslug[s]); }).join('');
    if (countEl) countEl.textContent = slugs.length ? slugs.length + ' وظيفة محفوظة' : '';
    if (wrap) wrap.hidden = slugs.length === 0;
    if (empty) empty.hidden = slugs.length > 0;
    Array.prototype.forEach.call(grid.querySelectorAll('[data-save]'), function (b) {
      b.classList.add('is-on');
    });
  }
  document.addEventListener('click', function (e) {
    var b = e.target.closest ? e.target.closest('[data-save]') : null;
    if (!b) return;
    setTimeout(render, 0);
  });
  render();
})();

/* ---------- job matcher page: rule-based, no account, nothing stored ---------- */
(function () {
  var form = document.getElementById('matchForm');
  if (!form || !window.__MASAR_MATCH) return;
  var EN = (document.documentElement.lang || 'ar') === 'en';
  var DATA = window.__MASAR_MATCH;
  var ORD = { none: 0, junior: 1, mid: 2, senior: 3 };
  var out = document.getElementById('matchOut');
  var grid = document.getElementById('matchGrid');
  var cnt = document.getElementById('matchCount');
  var more = document.getElementById('matchMore');
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]; }); }
  function base() { return EN ? '/en' : ''; }
  function card(j, why) {
    return '<article class="job-card"><div class="job-card-top"><div class="jc-head"><h3><a href="' + base() + '/jobs/' + esc(j.s) + '/">' + esc(j.t) + '</a></h3><span class="company">' + esc(j.c) + '</span></div></div>' +
      '<div class="tags"><span class="chip chip-accent">' + esc(j.k) + '</span><span class="chip">' + esc(j.ty) + '</span><span class="chip">' + esc(j.lv) + '</span>' + (j.sal ? '<span class="chip">' + (EN ? 'pay stated' : 'الراتب معلن') + '</span>' : '') + '</div>' +
      '<p class="muted-note" style="margin:8px 0 0">' + esc(why) + '</p>' +
      '<a class="card-cta" href="' + base() + '/jobs/' + esc(j.s) + '/">' + (EN ? 'View job' : 'عرض الوظيفة') + '</a></article>';
  }
  form.addEventListener('submit', function (e) {
    e.preventDefault();
    var k = document.getElementById('mField').value;
    var l = document.getElementById('mLevel').value;
    var c = document.getElementById('mCountry').value;
    var t = document.getElementById('mType').value;
    var res = DATA.filter(function (j) {
      if (k && j.ck !== k) return false;
      if (l) { var want = ORD[l], have = ORD[j.lvk] === undefined ? 2 : ORD[j.lvk]; if (have !== want && !(l === 'junior' && j.lvk === 'none')) return false; }
      if (c && !j.ww && j.co.indexOf(c) < 0) return false;
      if (t && j.ty !== t) return false;
      return true;
    }).sort(function (a, b) { return a.dp < b.dp ? 1 : -1; });
    grid.innerHTML = res.slice(0, 12).map(function (j) {
      var why = [];
      if (k) why.push(EN ? 'field' : 'المجال');
      if (l) why.push(EN ? 'experience' : 'الخبرة');
      if (c) why.push(j.ww ? (EN ? 'open worldwide' : 'متاحة من أي مكان') : (EN ? 'open to your country' : 'متاحة من بلدك'));
      if (t) why.push(EN ? 'contract type' : 'نوع التعاقد');
      return card(j, (EN ? 'Matches: ' : 'مطابق: ') + (why.join(EN ? ', ' : '، ') || (EN ? 'any open ad' : 'أي إعلان مفتوح')));
    }).join('');
    cnt.textContent = res.length ? (EN ? res.length + ' matching open jobs' : 'في ' + res.length + ' وظيفة مفتوحة مطابقة') : '';
    more.hidden = res.length <= 12;
    if (res.length > 12) more.textContent = EN ? ('Showing the newest 12 of ' + res.length + '. Narrow the field to see closer matches.') : ('معروض أحدث 12 من ' + res.length + '. ضيّق المجال عشان تشوف نتائج أقرب.');
    out.hidden = false;
    var msg = document.getElementById('matchMsg');
    if (msg) msg.textContent = '';
    out.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });
})();

/* ---------- application tracker: localStorage only ---------- */
(function () {
  var form = document.getElementById('trForm');
  if (!form || !window.__MASAR_TRACKER) return;
  var CFG = window.__MASAR_TRACKER;
  var EN = CFG.lang === 'en';
  var KEY = 'masar-apps';
  var list = document.getElementById('trList');
  var wrap = document.getElementById('trWrap');
  var empty = document.getElementById('trEmpty');
  var count = document.getElementById('trCount');
  var msg = document.getElementById('trMsg');
  var LABEL = {};
  CFG.statuses.forEach(function (p) { LABEL[p[0]] = p[1]; });
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]; }); }
  function read() { try { var v = JSON.parse(localStorage.getItem(KEY) || '[]'); return Array.isArray(v) ? v : []; } catch (e) { return []; } }
  function write(v) { try { localStorage.setItem(KEY, JSON.stringify(v)); } catch (e) {} }
  function flash(t) { msg.textContent = t; setTimeout(function () { if (msg.textContent === t) msg.textContent = ''; }, 3500); }
  function render() {
    var rows = read().sort(function (a, b) { return (a.date || '') < (b.date || '') ? 1 : -1; });
    wrap.hidden = rows.length === 0;
    empty.hidden = rows.length > 0;
    count.textContent = rows.length ? (EN ? rows.length + ' applications recorded' : rows.length + ' تقديم متسجل') : '';
    list.innerHTML = rows.map(function (r) {
      var opts = CFG.statuses.map(function (p) { return '<option value="' + p[0] + '"' + (p[0] === r.status ? ' selected' : '') + '>' + esc(p[1]) + '</option>'; }).join('');
      return '<article class="tr-row" data-id="' + esc(r.id) + '"><div class="tr-head"><b>' + esc(r.title || '—') + '</b><span class="tr-co">' + esc(r.company || '') + '</span>' +
        '<select class="tr-status" data-set="1" aria-label="' + (EN ? 'Status' : 'الحالة') + '">' + opts + '</select></div>' +
        '<p class="tr-meta">' + (EN ? 'Applied ' : 'اتقدم في ') + esc(r.date || '—') + (r.follow ? ' · ' + (EN ? 'follow up ' : 'متابعة ') + esc(r.follow) : '') + (r.job ? ' · <a class="inline-link" href="' + (EN ? '/en' : '') + '/jobs/' + esc(r.job) + '/">' + (EN ? 'job page' : 'صفحة الوظيفة') + '</a>' : '') + '</p>' +
        (r.notes ? '<p class="tr-notes">' + esc(r.notes) + '</p>' : '') +
        '<button type="button" class="btn btn-ghost" data-del="1">' + (EN ? 'Delete' : 'احذف') + '</button></article>';
    }).join('');
  }
  document.getElementById('trJob').addEventListener('change', function () {
    var o = this.options[this.selectedIndex];
    if (o && o.getAttribute('data-t')) {
      document.getElementById('trTitle').value = o.getAttribute('data-t');
      document.getElementById('trCompany').value = o.getAttribute('data-c') || '';
    }
  });
  document.getElementById('trAdd').addEventListener('click', function () {
    var title = document.getElementById('trTitle').value.trim();
    var company = document.getElementById('trCompany').value.trim();
    if (!title) { flash(EN ? 'Add the job title first.' : 'اكتب المسمى الوظيفي الأول.'); return; }
    var rows = read();
    rows.push({
      id: 'a' + Date.now(),
      job: document.getElementById('trJob').value || '',
      title: title, company: company,
      date: document.getElementById('trDate').value || new Date().toISOString().slice(0, 10),
      status: document.getElementById('trStatus').value,
      follow: document.getElementById('trFollow').value || '',
      notes: document.getElementById('trNotes').value.trim(),
    });
    write(rows);
    form.reset();
    document.getElementById('trDate').value = new Date().toISOString().slice(0, 10);
    render();
    flash(EN ? 'Added.' : 'اتضاف.');
  });
  list.addEventListener('click', function (e) {
    var del = e.target.closest('[data-del]');
    if (!del) return;
    var id = del.closest('.tr-row').getAttribute('data-id');
    write(read().filter(function (r) { return r.id !== id; }));
    render();
  });
  list.addEventListener('change', function (e) {
    var sel = e.target.closest('[data-set]');
    if (!sel) return;
    var id = sel.closest('.tr-row').getAttribute('data-id');
    var rows = read();
    rows.forEach(function (r) { if (r.id === id) r.status = sel.value; });
    write(rows);
    flash(EN ? 'Status updated.' : 'الحالة اتحدثت.');
  });
  document.getElementById('trExport').addEventListener('click', function () {
    var rows = read();
    if (!rows.length) { flash(EN ? 'Nothing to copy yet.' : 'مفيش حاجة تنسخها لسه.'); return; }
    var text = rows.map(function (r) { return [r.title, r.company, r.date, LABEL[r.status] || r.status, r.follow, r.notes].filter(Boolean).join(' | '); }).join('\n');
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () { flash(EN ? 'Copied.' : 'اتنسخ.'); }).catch(function () { flash(EN ? 'Copy failed.' : 'النسخ مش شغال.'); });
    } else { flash(EN ? 'Copy failed.' : 'النسخ مش شغال.'); }
  });
  document.getElementById('trDate').value = new Date().toISOString().slice(0, 10);
  render();
})();
