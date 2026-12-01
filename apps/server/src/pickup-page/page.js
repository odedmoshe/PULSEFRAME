/* The phone's pickup page (ADR-0035). ES2017 only, no imports, no external request: it talks to the door that served it.
   Wire: POST /hello {"token"} → { ticket, name, ext, mimeType, bytes, seconds, … }; then the save link GET /f/<ticket>.
   The token is read from the address bar's fragment and the address bar is reset to "/" BEFORE anything else (C2); the tab's
   title never changes; the film's name is only ever put into an element's textContent. */
(function () {
  'use strict';
  var STR = {
    he: {
      langBtn: 'English', heading: 'קובץ מהמחשב', claiming: 'מתחברים למחשב…', save: 'שמירה לטלפון',
      noToken: 'סרקו את הקוד שעל המסך של המחשב כדי לפתוח את הדף הזה.',
      iphone: 'באייפון: הקובץ נשמר באפליקציה "קבצים", בתיקיית ההורדות. כדי שיופיע בתמונות, פותחים אותו שם, לוחצים על כפתור השיתוף ובוחרים לשמור את הסרטון.',
      android: 'באנדרואיד: הקובץ נשמר בתיקיית ההורדות. אם הוא לא מופיע בגלריה, מחפשים אותו באפליקציית הקבצים, בתיקיית ההורדות.',
      guidance: 'אלה הנחיות כלליות; בכל טלפון זה עשוי להיראות קצת אחרת.',
      insecure: 'אם הדפדפן מזהיר שההורדה לא מאובטחת, זה בגלל שהחיבור ברשת הביתית אינו מוצפן. ההחלטה אם לשמור היא שלכם.',
      notEncrypted: 'החיבור ברשת הביתית אינו מוצפן: מי שמחובר לאותה רשת יכול להעתיק את הקובץ בזמן שהוא עובר.',
      footer: 'הקוד נסגר אוטומטית.', mb: 'מ״ב', kb: 'ק״ב',
      'e.code_invalid': 'הקוד לא מוכר. סרקו שוב את הקוד שעל המסך של המחשב.',
      'e.link_used': 'הקוד כבר נוצל במכשיר אחר. אפשר ליצור קוד חדש במחשב.',
      'e.link_closed': 'הקוד נסגר. אפשר ליצור קוד חדש במחשב.',
      'e.ticket_replaced': 'הדף נפתח מחדש, והקישור הקודם הוחלף. לחצו שוב «שמירה לטלפון».',
      'e.ticket_invalid': 'הקישור לא מוכר. סרקו שוב את הקוד שעל המסך של המחשב.',
      'e.file_gone': 'הקובץ כבר לא שמור במחשב.',
      'e.budget_spent': 'הקובץ כבר נשלח לטלפון הזה כמה פעמים. אפשר ליצור קוד חדש במחשב.',
      'e.locked': 'הטלפון הזה שלח קוד שגוי כמה פעמים, ולכן הוא לא יכול להשתמש בקוד הזה. אפשר ליצור קוד חדש במחשב.',
      'e.forbidden': 'הדף נפתח בדרך שהמחשב לא מקבל. סרקו שוב את הקוד שעל המסך של המחשב.',
      'e.rate_limited': 'יותר מדי ניסיונות בזמן קצר. נסו שוב בעוד רגע.',
      'e.invalid_request': 'משהו בבקשה לא נקרא כראוי. סרקו שוב את הקוד שעל המסך של המחשב.',
      'e.internal_error': 'תקלה במחשב. אפשר לנסות שוב.',
      'e.network': 'אין חיבור למחשב. בדקו שהטלפון באותה רשת Wi-Fi ושהקוד עדיין פתוח.'
    },
    en: {
      langBtn: 'עברית', heading: 'A file from the computer', claiming: 'Connecting to the computer…', save: 'Save to phone',
      noToken: 'Scan the code on the computer\'s screen to open this page.',
      iphone: 'On an iPhone: the file is saved in the Files app, in Downloads. To have it in Photos, open it there, press the share button and choose to save the video.',
      android: 'On Android: the file is saved in the Downloads folder. If it does not appear in the gallery, look for it in the Files app, in Downloads.',
      guidance: 'These are general directions; each phone may look a little different.',
      insecure: 'If the browser warns that the download is not secure, that is because the connection on the home network is not encrypted. Whether to save it is your decision.',
      notEncrypted: 'The connection on the home network is not encrypted: anyone connected to the same network can copy the file while it travels.',
      footer: 'The code closes by itself.', mb: 'MB', kb: 'KB',
      'e.code_invalid': 'The code is not recognised. Scan the code on the computer\'s screen again.',
      'e.link_used': 'The code was already used on another device. You can make a new code on the computer.',
      'e.link_closed': 'The code has closed. You can make a new code on the computer.',
      'e.ticket_replaced': 'The page was opened again and the earlier link was replaced. Press «Save to phone» again.',
      'e.ticket_invalid': 'The link is not recognised. Scan the code on the computer\'s screen again.',
      'e.file_gone': 'The file is no longer stored on the computer.',
      'e.budget_spent': 'The file was already sent to this phone several times. You can make a new code on the computer.',
      'e.locked': 'This phone sent a wrong code several times, so it cannot use this code. You can make a new code on the computer.',
      'e.forbidden': 'The page was opened in a way the computer does not accept. Scan the code on the computer\'s screen again.',
      'e.rate_limited': 'Too many tries in a short time. Try again in a moment.',
      'e.invalid_request': 'Something in the request could not be read. Scan the code on the computer\'s screen again.',
      'e.internal_error': 'A fault on the computer. You can try again.',
      'e.network': 'No connection to the computer. Check that the phone is on the same Wi-Fi and that the code is still open.'
    }
  };
  // C2: read the token, then clean the address bar at once (before any request)
  var hash = location.hash ? location.hash.slice(1) : '';
  try { history.replaceState(null, '', '/'); } catch (e) { /* keep going */ }
  var token = /^[A-Za-z0-9_-]{22}$/.test(hash) ? hash : '';
  try {
    if (token) sessionStorage.setItem('pf-pickup', token);
    else token = sessionStorage.getItem('pf-pickup') || '';
  } catch (e) { /* storage off: a reload needs a new scan */ }

  var lang = 'he';
  var state = { key: '', file: null };
  var $ = function (id) { return document.getElementById(id); };
  function mmss(s) { var m = Math.floor(s / 60), r = s % 60; return m + ':' + (r < 10 ? '0' : '') + r; }
  function render() {
    var d = STR[lang];
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === 'he' ? 'rtl' : 'ltr';
    var nodes = document.querySelectorAll('[data-i]');
    for (var i = 0; i < nodes.length; i++) nodes[i].textContent = d[nodes[i].getAttribute('data-i')];
    $('lang').textContent = d.langBtn;
    $('status').textContent = state.key ? d[state.key] || '' : '';
    var f = state.file;
    if (f) {
      $('name').textContent = f.name;
      var size = f.bytes >= 1e6 ? (f.bytes / 1e6).toFixed(1) + ' ' + d.mb : Math.max(1, Math.round(f.bytes / 1e3)) + ' ' + d.kb;
      var parts = [String(f.ext).toUpperCase(), size];
      if (typeof f.seconds === 'number') parts.push(mmss(f.seconds));
      // each part isolated (U+2068 … U+2069), so a number beside a Hebrew unit keeps its order in either direction
      $('facts').textContent = parts.map(function (x) { return '\u2068' + x + '\u2069'; }).join(' · ');
    }
  }
  $('lang').addEventListener('click', function () { lang = lang === 'he' ? 'en' : 'he'; render(); });
  function show(key) { state.key = key; render(); }

  if (!token) { $('notoken').hidden = false; render(); return; }
  show('claiming');
  fetch('/hello', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ token: token }), credentials: 'omit', cache: 'no-store' })
    .then(function (r) {
      return r.json().catch(function () { return null; }).then(function (body) {
        if (r.ok && body && typeof body.ticket === 'string') {
          state.file = body;
          $('save').setAttribute('href', '/f/' + body.ticket);
          $('file').hidden = false;
          show('');
          return;
        }
        var code = body && body.error && body.error.code;
        if (code === 'link_closed' || code === 'link_used' || code === 'code_invalid') { try { sessionStorage.removeItem('pf-pickup'); } catch (e) { /* off */ } }
        show(STR.he['e.' + code] ? 'e.' + code : 'e.internal_error');
      });
    }, function () { show('e.network'); });
})();
