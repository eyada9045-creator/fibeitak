/* ===== MASAR career tools: CV builder, resume checker, cover letter, interview prep =====
   All four run in the browser. No AI service, no server call, nothing leaves the device.
   Every check is a stated rule, and every generated sentence is a template the reader can
   edit - nothing claims experience the person did not type. */
(function () {
  var EN = (document.documentElement.lang || 'ar') === 'en';
  var S = EN ? {
    saved: 'Saved in this browser.', cleared: 'Cleared.', copied: 'Copied.', copyFail: 'Copy failed - select the text and copy it yourself.',
    noName: 'Add your name first.', sheetTitle: 'CV', exp: 'Experience', edu: 'Education', skills: 'Skills', langs: 'Languages', contact: 'Contact', summary: 'Summary',
    print: 'Print or save as PDF',
    rcEmpty: 'Paste your CV text first.',
    rcScore: 'Score', rcGood: 'good', rcWarn: 'worth fixing', rcBad: 'fix this',
    clNeed: 'Fill in your name and the role first.',
    ivPick: 'Choose a job to see its questions.',
  } : {
    saved: 'حُفظ في المتصفح.', cleared: 'مُسح.', copied: 'نُسخ.', copyFail: 'النسخ لا يعمل — حدد النص وانسخه بنفسك.',
    noName: 'اكتب اسمك الأول.', sheetTitle: 'السيرة الذاتية', exp: 'الخبرة', edu: 'التعليم', skills: 'المهارات', langs: 'اللغات', contact: 'بيانات التواصل', summary: 'نبذة',
    print: 'اطبع أو احفظ PDF',
    rcEmpty: 'الصق نص سيرتك الأول.',
    rcScore: 'النتيجة', rcGood: 'تمام', rcWarn: 'محتاج تحسين', rcBad: 'لازم يتصلح',
    clNeed: 'اكتب اسمك والوظيفة الأول.',
    ivPick: 'اختر وظيفة لترى أسئلتها.',
  };
  function $(id) { return document.getElementById(id); }
  function val(id) { var e = $(id); return e ? e.value.trim() : ''; }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]; }); }
  function flash(el, text) { if (!el) return; el.textContent = text; setTimeout(function () { if (el.textContent === text) el.textContent = ''; }, 4000); }
  function copyText(text, msgEl) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () { flash(msgEl, S.copied); }).catch(function () { flash(msgEl, S.copyFail); });
    } else { flash(msgEl, S.copyFail); }
  }

  /* ---------------- CV builder ---------------- */
  var cv = $('cvForm');
  if (cv) {
    var SHEET = $('cvSheet');
    var msg = $('cvMsg');
    function lines(id) { return val(id).split('\n').map(function (x) { return x.trim(); }).filter(Boolean); }
    function renderCv() {
      var name = val('cvName'), role = val('cvRole');
      var contact = [val('cvEmail'), val('cvPhone'), val('cvCity'), val('cvLinks')].filter(Boolean);
      var expRows = Array.prototype.map.call(document.querySelectorAll('.cv-exp-row'), function (row) {
        var t = row.querySelector('[data-f="title"]').value.trim();
        var c = row.querySelector('[data-f="company"]').value.trim();
        var d = row.querySelector('[data-f="dates"]').value.trim();
        var b = row.querySelector('[data-f="bullets"]').value.split('\n').map(function (x) { return x.trim(); }).filter(Boolean);
        if (!t && !c && !b.length) return '';
        return '<div class="cv-item"><div class="cv-item-head"><b>' + esc(t) + '</b>' + (c ? ' — ' + esc(c) : '') + (d ? '<span class="cv-dates">' + esc(d) + '</span>' : '') + '</div>' +
          (b.length ? '<ul>' + b.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul>' : '') + '</div>';
      }).join('');
      var eduRows = Array.prototype.map.call(document.querySelectorAll('.cv-edu-row'), function (row) {
        var d = row.querySelector('[data-f="degree"]').value.trim();
        var s = row.querySelector('[data-f="school"]').value.trim();
        var y = row.querySelector('[data-f="year"]').value.trim();
        if (!d && !s) return '';
        return '<div class="cv-item"><div class="cv-item-head"><b>' + esc(d) + '</b>' + (s ? ' — ' + esc(s) : '') + (y ? '<span class="cv-dates">' + esc(y) + '</span>' : '') + '</div></div>';
      }).join('');
      var skills = val('cvSkills').split(',').map(function (x) { return x.trim(); }).filter(Boolean);
      var html = '';
      if (name) html += '<h1 class="cv-name">' + esc(name) + '</h1>';
      if (role) html += '<p class="cv-role">' + esc(role) + '</p>';
      if (contact.length) html += '<p class="cv-contact">' + contact.map(esc).join(' · ') + '</p>';
      if (val('cvSummary')) html += '<section class="cv-sec"><h2>' + S.summary + '</h2><p>' + esc(val('cvSummary')).replace(/\n/g, '<br>') + '</p></section>';
      if (expRows) html += '<section class="cv-sec"><h2>' + S.exp + '</h2>' + expRows + '</section>';
      if (eduRows) html += '<section class="cv-sec"><h2>' + S.edu + '</h2>' + eduRows + '</section>';
      if (skills.length) html += '<section class="cv-sec"><h2>' + S.skills + '</h2><p>' + skills.map(esc).join(' · ') + '</p></section>';
      if (val('cvLangs')) html += '<section class="cv-sec"><h2>' + S.langs + '</h2><p>' + esc(val('cvLangs')) + '</p></section>';
      if (!html) html = '<p class="muted-note">' + (EN ? 'Start typing on the left and your CV appears here.' : 'ابدأ الكتابة على الشمال وسيرتك هتظهر هنا.') + '</p>';
      SHEET.innerHTML = html;
    }
    function addRow(kind) {
      var wrap = kind === 'exp' ? $('cvExpRows') : $('cvEduRows');
      var tpl = document.createElement('div');
      tpl.className = kind === 'exp' ? 'cv-exp-row tool-row' : 'cv-edu-row tool-row';
      tpl.innerHTML = kind === 'exp'
        ? '<input data-f="title" placeholder="' + (EN ? 'Job title' : 'المسمى الوظيفي') + '"><input data-f="company" placeholder="' + (EN ? 'Company' : 'الشركة') + '"><input data-f="dates" placeholder="' + (EN ? '2024 - now' : '2024 - الآن') + '"><textarea data-f="bullets" rows="3" placeholder="' + (EN ? 'One achievement per line, with a number where you can' : 'إنجاز في كل سطر، ورقم لو تقدر') + '"></textarea><button type="button" class="btn btn-ghost" data-remove="1">' + (EN ? 'Remove' : 'احذف') + '</button>'
        : '<input data-f="degree" placeholder="' + (EN ? 'Degree' : 'الشهادة') + '"><input data-f="school" placeholder="' + (EN ? 'School' : 'الجهة') + '"><input data-f="year" placeholder="' + (EN ? 'Year' : 'السنة') + '"><button type="button" class="btn btn-ghost" data-remove="1">' + (EN ? 'Remove' : 'احذف') + '</button>';
      wrap.appendChild(tpl);
      renderCv();
    }
    cv.addEventListener('input', renderCv);
    cv.addEventListener('click', function (e) {
      var add = e.target.closest('[data-add]');
      if (add) { addRow(add.getAttribute('data-add')); return; }
      var rem = e.target.closest('[data-remove]');
      if (rem) { rem.closest('.tool-row').remove(); renderCv(); }
    });
    var saveBtn = $('cvSave');
    if (saveBtn) saveBtn.addEventListener('click', function () {
      if (!val('cvName')) { flash(msg, S.noName); return; }
      var data = { name: val('cvName'), role: val('cvRole'), email: val('cvEmail'), phone: val('cvPhone'), city: val('cvCity'), links: val('cvLinks'), summary: val('cvSummary'), skills: val('cvSkills'), langs: val('cvLangs'), exp: [], edu: [] };
      Array.prototype.forEach.call(document.querySelectorAll('.cv-exp-row'), function (r) { data.exp.push({ title: r.querySelector('[data-f="title"]').value, company: r.querySelector('[data-f="company"]').value, dates: r.querySelector('[data-f="dates"]').value, bullets: r.querySelector('[data-f="bullets"]').value }); });
      Array.prototype.forEach.call(document.querySelectorAll('.cv-edu-row'), function (r) { data.edu.push({ degree: r.querySelector('[data-f="degree"]').value, school: r.querySelector('[data-f="school"]').value, year: r.querySelector('[data-f="year"]').value }); });
      try { localStorage.setItem('masar-cv', JSON.stringify(data)); flash(msg, S.saved); } catch (err) { flash(msg, S.copyFail); }
    });
    var printBtn = $('cvPrint');
    if (printBtn) printBtn.addEventListener('click', function () { window.print(); });
    var copyBtn = $('cvCopy');
    if (copyBtn) copyBtn.addEventListener('click', function () { copyText(SHEET.innerText, msg); });
    var clearBtn = $('cvClear');
    if (clearBtn) clearBtn.addEventListener('click', function () {
      try { localStorage.removeItem('masar-cv'); } catch (err) {}
      cv.reset(); document.querySelectorAll('.cv-exp-row, .cv-edu-row').forEach(function (r, i) { if (i > 0) r.remove(); });
      renderCv(); flash(msg, S.cleared);
    });
    try {
      var saved = JSON.parse(localStorage.getItem('masar-cv') || 'null');
      if (saved) {
        ['name:cvName', 'role:cvRole', 'email:cvEmail', 'phone:cvPhone', 'city:cvCity', 'links:cvLinks', 'summary:cvSummary', 'skills:cvSkills', 'langs:cvLangs'].forEach(function (pair) {
          var p = pair.split(':'); if ($(p[1])) $(p[1]).value = saved[p[0]] || '';
        });
        (saved.exp || []).forEach(function (e, i) { if (i > 0) addRow('exp'); var row = document.querySelectorAll('.cv-exp-row')[i]; if (!row) return; row.querySelector('[data-f="title"]').value = e.title || ''; row.querySelector('[data-f="company"]').value = e.company || ''; row.querySelector('[data-f="dates"]').value = e.dates || ''; row.querySelector('[data-f="bullets"]').value = e.bullets || ''; });
        (saved.edu || []).forEach(function (e, i) { if (i > 0) addRow('edu'); var row = document.querySelectorAll('.cv-edu-row')[i]; if (!row) return; row.querySelector('[data-f="degree"]').value = e.degree || ''; row.querySelector('[data-f="school"]').value = e.school || ''; row.querySelector('[data-f="year"]').value = e.year || ''; });
      }
    } catch (err) {}
    renderCv();
  }

  /* ---------------- resume checker: stated rules, no hidden scoring ---------------- */
  var rc = $('rcRun');
  if (rc) {
    var rcOut = $('rcOut'), rcMsg = $('rcMsg');
    var LOAD = $('rcLoad');
    if (LOAD) LOAD.addEventListener('click', function () {
      try { var d = JSON.parse(localStorage.getItem('masar-cv') || 'null'); if (!d) { flash(rcMsg, EN ? 'No saved CV in this browser yet.' : 'لا توجد سيرة محفوظة في هذا المتصفح بعد.'); return; } $('rcText').value = [$('rcName') ? '' : '', d.name, d.role, [d.email, d.phone, d.city].filter(Boolean).join(' · '), '', d.summary, '', d.skills, '', (d.exp || []).map(function (e) { return [e.title, e.company, e.dates].filter(Boolean).join(' — ') + '\n' + (e.bullets || ''); }).join('\n'), '', (d.edu || []).map(function (e) { return [e.degree, e.school, e.year].filter(Boolean).join(' — '); }).join('\n')].filter(function (x) { return x !== undefined; }).join('\n'); } catch (err) {}
    });
    rc.addEventListener('click', function () {
      var text = val('rcText');
      if (!text) { flash(rcMsg, S.rcEmpty); return; }
      var words = text.split(/\s+/).filter(Boolean).length;
      var lines = text.split('\n').map(function (x) { return x.trim(); }).filter(Boolean);
      var checks = [];
      function add(state, title, detail) { checks.push({ state: state, title: title, detail: detail }); }
      /* length */
      if (words < 150) add('bad', EN ? 'Too short' : 'قصيرة جداً', EN ? 'Under 150 words. A CV that says nothing gets skipped; aim for 250-600 words.' : 'أقل من 150 كلمة. السيرة الفاضية بتترمي؛ خليها 250-600 كلمة.');
      else if (words > 900) add('warn', EN ? 'Long' : 'طويلة', EN ? words + ' words. Most readers spend under a minute; cut to what supports the role.' : words + ' كلمة. القارئ يصرف أقل من دقيقة؛ اختصر إلى ما يخدم الوظيفة.');
      else add('good', EN ? 'Length is workable' : 'الطول مناسب', (EN ? words + ' words.' : words + ' كلمة.'));
      /* contact */
      var hasEmail = /[\w.+-]+@[\w-]+\.[\w.]+/.test(text);
      var hasPhone = /(\+?\d[\d\s-]{7,})/.test(text);
      if (hasEmail || hasPhone) add('good', EN ? 'Contact details present' : 'بيانات التواصل موجودة', EN ? 'A reader can reach you from the CV itself.' : 'يستطيع القارئ الوصول إليك من السيرة نفسها.');
      else add('bad', EN ? 'No email or phone' : 'لا بريد إلكتروني ولا رقم', EN ? 'Add one email and one phone number at the top.' : 'ضع بريداً إلكترونياً ورقم هاتف في أول السيرة.');
      /* sections */
      var secWords = EN ? ['experience', 'education', 'skills'] : ['خبرة', 'خبرات', 'تعليم', 'دراسة', 'مهارات'];
      var found = secWords.filter(function (w) { return text.toLowerCase().indexOf(w) >= 0; });
      if (found.length >= 3) add('good', EN ? 'Main sections found' : 'الأقسام الأساسية موجودة', EN ? 'Experience, education and skills are named.' : 'الخبرة والتعليم والمهارات مكتوبين بعنوان.');
      else add('warn', EN ? 'Sections are not named' : 'الأقسام غير معنونة', EN ? 'Name your sections (Experience, Education, Skills) so a reader can find them in seconds.' : 'عنون الأقسام (الخبرة، التعليم، المهارات) ليجدها القارئ في ثوانٍ.');
      /* numbers */
      var numberLines = lines.filter(function (l) { return /\d/.test(l) && l.length > 25; }).length;
      var ratio = lines.length ? numberLines / lines.length : 0;
      if (ratio >= 0.25) add('good', EN ? 'Results carry numbers' : 'النتائج فيها أرقام', EN ? Math.round(ratio * 100) + '% of lines carry a number.' : Math.round(ratio * 100) + '% من السطور فيها رقم.');
      else add('warn', EN ? 'Few numbers' : 'أرقام قليلة', EN ? 'Only ' + Math.round(ratio * 100) + '% of lines carry a number. Say how many, how much, how fast.' : Math.round(ratio * 100) + '% فقط من السطور فيها رقم. اكتب كم وبأي نسبة وفي أي مدة.');
      /* verbs at line start */
      var verbs = EN ? ['built', 'led', 'ran', 'wrote', 'shipped', 'cut', 'grew', 'fixed', 'designed', 'managed', 'trained', 'launched', 'reduced', 'increased'] : ['بنيت', 'قدت', 'أدرت', 'كتبت', 'طورت', 'قللت', 'زودت', 'صلحت', 'صممت', 'دربت', 'أطلقت', 'نظمت'];
      var verbLines = lines.filter(function (l) { var f = l.split(/\s+/)[0].replace(/[^\u0600-\u06FFa-zA-Z]/g, '').toLowerCase(); return verbs.some(function (v) { return f.indexOf(v) === 0; }); }).length;
      if (verbLines >= 3) add('good', EN ? 'Action verbs lead your lines' : 'أفعال الشغل بادئة السطور', EN ? verbLines + ' lines start with a verb.' : verbLines + ' سطر بيبدأ بفعل.');
      else add('warn', EN ? 'Few action verbs' : 'أفعال قليلة', EN ? 'Start achievement lines with a verb (built, cut, led) instead of "responsible for".' : 'ابدأ سطور الإنجاز بفعل (بنيت، قللت، قدت) بدل «مسؤول عن».');
      /* filler */
      var filler = EN ? ['team player', 'hard worker', 'passionate', 'dynamic', 'synergy', 'go-getter', 'think outside the box'] : ['متحمس', 'شغوف', 'قادر على العمل تحت ضغط', 'روح الفريق', 'متفاني', 'مبدع'];
      var hits = filler.filter(function (w) { return text.toLowerCase().indexOf(w) >= 0; });
      if (hits.length) add('warn', EN ? 'Filler phrases' : 'عبارات محفوظة', (EN ? 'Found: ' : 'موجود: ') + hits.join(', ') + (EN ? '. Replace each with something you actually did.' : '. استبدل كل واحدة بحاجة عملتها فعلًا.'));
      else add('good', EN ? 'No filler phrases' : 'لا عبارات محفوظة', EN ? 'Nothing generic from the usual list.' : 'لا عبارة من القائمة المعتادة.');
      /* structure */
      var longLines = lines.filter(function (l) { return l.split(/\s+/).length > 40; }).length;
      if (longLines) add('warn', EN ? 'Very long lines' : 'سطور طويلة', EN ? longLines + ' lines are over 40 words; split them into bullets.' : longLines + ' سطر أطول من 40 كلمة؛ قسّمهم نقاط.');
      else add('good', EN ? 'Lines are readable' : 'السطور مقروءة', EN ? 'No line runs past 40 words.' : 'لا سطر أطول من 40 كلمة.');
      /* score */
      var score = checks.reduce(function (a, c) { return a + (c.state === 'good' ? 1 : c.state === 'warn' ? 0.5 : 0); }, 0);
      var pct = Math.round((score / checks.length) * 100);
      rcOut.innerHTML = '<div class="rc-head"><b>' + S.rcScore + ': ' + pct + '/100</b><span class="muted-note">' + (EN ? 'counting the rules below, nothing else' : 'محسوبة من القواعد أدناه، ولا شيء غيرها') + '</span></div>' +
        '<ul class="rc-list">' + checks.map(function (c) {
          var label = c.state === 'good' ? S.rcGood : c.state === 'warn' ? S.rcWarn : S.rcBad;
          return '<li class="rc-' + c.state + '"><b>' + esc(c.title) + '</b> <span class="rc-tag">' + label + '</span><p>' + esc(c.detail) + '</p></li>';
        }).join('') + '</ul>';
      rcOut.hidden = false;
    });
  }

  /* ---------------- cover letter ---------------- */
  var cl = $('clBuild');
  if (cl) {
    var clOut = $('clOut'), clMsg = $('clMsg'), clJob = $('clJob'), clCo = $('clCompany');
    if (clJob && clCo) clJob.addEventListener('change', function () {
      var o = clJob.options[clJob.selectedIndex];
      if (o && o.getAttribute('data-co')) clCo.value = o.getAttribute('data-co');
    });
    cl.addEventListener('click', function () {
      var name = val('clName'), job = clJob ? clJob.value : '', co = val('clCompany');
      if (!name || !job) { flash(clMsg, S.clNeed); return; }
      var years = val('clYears'), win = val('clWin'), why = val('clWhy');
      var today = new Date().toISOString().slice(0, 10);
      var body = EN
        ? 'Dear hiring team at ' + co + ',\n\nI am writing to apply for the ' + job + ' role.\n\n' +
          (years ? 'I have ' + years + ' of experience in this kind of work. ' : '') +
          (win ? 'Most recently, ' + win.replace(/\.$/, '') + '. ' : '') +
          (why ? 'I am interested in ' + co + ' because ' + why.replace(/\.$/, '') + '. ' : '') +
          '\n\nMy CV is attached and I am available for an interview at your convenience.\n\nRegards,\n' + name + '\n' + today
        : 'تحية طيبة لفريق ' + co + '،\n\nأتقدّم للوظيفة: ' + job + '.\n\n' +
          (years ? 'لديّ ' + years + ' خبرة في هذا النوع من العمل. ' : '') +
          (win ? 'وآخر ما قمت به: ' + win.replace(/\.$/, '') + '. ' : '') +
          (why ? 'ويهمني العمل في ' + co + ' لأن ' + why.replace(/\.$/, '') + '. ' : '') +
          '\n\nسيرتي الذاتية مرفقة، وأنا متاح لمقابلة في الوقت الذي يناسبكم.\n\nمع التحية،\n' + name + '\n' + today;
      clOut.innerHTML = '<div class="cl-sheet" id="clSheet">' + esc(body).replace(/\n/g, '<br>') + '</div>' +
        '<p class="muted-note">' + (EN ? 'This is a template with your own words in it. Read it once before sending and change anything that does not sound like you.' : 'هذه صيغة فيها كلامك أنت. اقرأها مرة قبل الإرسال وعدّل أي شيء لا يشبهك.') + '</p>' +
        '<div class="tool-actions"><button type="button" class="btn btn-ghost" id="clCopy">' + (EN ? 'Copy' : 'انسخ') + '</button><button type="button" class="btn btn-ghost" id="clPrint">' + (EN ? 'Print' : 'اطبع') + '</button></div>';
      clOut.hidden = false;
      $('clCopy').addEventListener('click', function () { copyText(body, clMsg); });
      $('clPrint').addEventListener('click', function () { window.print(); });
    });
  }

  /* ---------------- interview prep: questions built from the ad itself ---------------- */
  var iv = $('ivJob');
  if (iv && window.__MASAR_INTERVIEW) {
    var ivOut = $('ivOut'), ivMsg = $('ivMsg');
    var general = EN ? [
      'Tell me about yourself in two minutes, aimed at this role.',
      'Why this company, and why now?',
      'Describe a time a task went wrong. What did you do?',
      'How do you organise a week when three things are urgent?',
      'What do you want to learn in the first three months?',
    ] : [
      'تحدث عن نفسك في دقيقتين، موجهاً للوظيفة هذه.',
      'لماذا هذه الشركة، ولماذا الآن؟',
      'تحدث عن مرة سار العمل فيها على غير ما أردت. ماذا فعلت؟',
      'كيف تنظم أسبوعك عندما تكون لديك ثلاثة أمور عاجلة؟',
      'ما الذي تريد تعلمه في أول ثلاثة أشهر؟',
    ];
    function notesKey(job, i) { return 'masar-iv-' + job + '-' + i; }
    function renderIv() {
      var job = iv.value;
      var rec = (window.__MASAR_INTERVIEW || []).filter(function (j) { return j.s === job; })[0];
      if (!job || !rec) { ivOut.hidden = true; flash(ivMsg, S.ivPick); return; }
      var qs = [];
      (rec.req || []).slice(0, 4).forEach(function (r) { qs.push((EN ? 'The ad asks for: ' : 'يطلب الإعلان: ') + r + (EN ? ' — tell me how you have done that.' : ' — تحدث عن كيف فعلتها.')); });
      (rec.resp || []).slice(0, 2).forEach(function (r) { qs.push((EN ? 'The role includes: ' : 'تشمل الوظيفة: ') + r + (EN ? ' — walk me through how you would handle it.' : ' — اشرح كيف ستتعامل معها.')); });
      general.forEach(function (g) { qs.push(g); });
      ivOut.innerHTML = '<p class="count-line">' + (EN ? qs.length + ' questions for ' + rec.t : qs.length + ' سؤال لوظيفة ' + rec.t) + '</p>' +
        '<ol class="iv-list">' + qs.map(function (q, i) {
          var saved = ''; try { saved = localStorage.getItem(notesKey(job, i)) || ''; } catch (e) {}
          return '<li><p class="iv-q">' + esc(q) + '</p><textarea class="iv-note" data-i="' + i + '" rows="3" placeholder="' + (EN ? 'Your answer notes (kept in this browser)' : 'ملاحظات إجابتك (تُحفظ في هذا المتصفح)') + '">' + esc(saved) + '</textarea></li>';
        }).join('') + '</ol>' +
        '<section class="doc"><h2>' + (EN ? 'Answer shape' : 'شكل الإجابة') + '</h2><p>' + (EN
          ? 'Situation, what you did, and the result with a number. Two sentences for the first two, one for the result. If you have no example, say what you would do and why - do not invent one.'
          : 'الموقف، وما فعلته أنت، والنتيجة برقم. جملتان للأول والثاني وجملة للنتيجة. وإن لم يكن لديك مثال، فقل ما ستفعله ولماذا — ولا تؤلف مثالاً.') + '</p></section>';
      ivOut.hidden = false;
      ivOut.querySelectorAll('.iv-note').forEach(function (t) {
        t.addEventListener('input', function () { try { localStorage.setItem(notesKey(job, t.getAttribute('data-i')), t.value); } catch (e) {} });
      });
    }
    iv.addEventListener('change', renderIv);
  }
})();
