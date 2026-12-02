/* Каталог услуг: вкладки + синхронизация цен с Google Sheets.
   HTML — основа: все услуги и цены уже есть в разметке, без JS видно всё. */

/* ---------- Вкладки ----------
   Без JS это обычные ссылки на якоря, все разделы видны подряд.
   Аккордеоны — нативные <details>, скрипт им не нужен. */
(function () {
  'use strict';

  var list = document.querySelector('[data-tabs]');
  if (!list) return;

  var tabs = Array.prototype.slice.call(list.querySelectorAll('a.tab'));
  var ids = tabs.map(function (t) { return t.getAttribute('href').slice(1); });
  var panels = ids.map(function (id) { return document.getElementById(id); });
  var fallback = Math.max(0, ids.indexOf(list.getAttribute('data-tabs')));

  list.setAttribute('role', 'tablist');
  tabs.forEach(function (tab, i) {
    tab.setAttribute('role', 'tab');
    tab.id = 'tab-' + ids[i];
    tab.setAttribute('aria-controls', ids[i]);
    panels[i].setAttribute('role', 'tabpanel');
    panels[i].setAttribute('aria-labelledby', tab.id);
  });
  list.parentNode.classList.add('tabs-ready');

  function select(index) {
    tabs.forEach(function (tab, i) {
      var on = i === index;
      tab.setAttribute('aria-selected', String(on));
      tab.tabIndex = on ? 0 : -1;
      panels[i].hidden = !on;
    });
  }

  function choose(index) {
    select(index);
    try { history.replaceState(null, '', '#' + ids[index]); } catch (e) { /* без изменения адреса */ }
  }

  list.addEventListener('click', function (event) {
    var tab = event.target.closest('a.tab');
    if (!tab) return;
    event.preventDefault();
    choose(tabs.indexOf(tab));
  });

  list.addEventListener('keydown', function (event) {
    var i = tabs.indexOf(document.activeElement);
    if (i < 0) return;
    var next = null;
    if (event.key === 'ArrowRight') next = (i + 1) % tabs.length;
    else if (event.key === 'ArrowLeft') next = (i - 1 + tabs.length) % tabs.length;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = tabs.length - 1;
    else if (event.key === ' ') next = i;
    if (next === null) return;
    event.preventDefault();
    choose(next);
    tabs[next].focus();
  });

  // Якорь в адресе (например, cosmetology.html#injections) открывает нужную вкладку
  function fromHash(scroll) {
    var index = ids.indexOf(location.hash.slice(1));
    select(index < 0 ? fallback : index);
    if (index >= 0 && scroll) list.scrollIntoView();
  }

  window.addEventListener('hashchange', function () { fromHash(true); });
  fromHash(true);
  // Браузер может прокрутить к якорю уже после скрипта — выравниваем ещё раз
  window.addEventListener('load', function () {
    if (ids.indexOf(location.hash.slice(1)) >= 0) {
      setTimeout(function () { list.scrollIntoView(); }, 0);
    }
  });
})();

/* ---------- Цены из Google Таблицы ----------
   Таблица открыта по ссылке только на чтение. Колонки каждого листа: id | Розділ | Послуга | Ціна.
   Скрипт меняет только текст элементов с data-price-id. Без кэша: цены берутся при каждой загрузке.
   Таблица недоступна, ячейка пустая или непонятная — остаётся цена из HTML. */
(function () {
  'use strict';

  var SHEET_ID = '1DOMULoCcKIsFAlyT27fjO9S54RmAaCXgQzp9n08myso';
  var NBSP = '\u00a0';
  // Названия листов должны совпадать с вкладками таблицы
  var COSMETOLOGY = ['Консультації', 'Естетична', 'Пілінги', 'Ін’єкційна', 'Апаратна'];
  var MASSAGE = ['Масаж'];

  var NUM = '([1-9]\\d{0,2}(?: \\d{3})+|[1-9]\\d{1,5})';
  var SINGLE = new RegExp('^' + NUM + '$');
  var RANGE = new RegExp('^' + NUM + ' ?[-–—] ?' + NUM + '$');
  var PLUS = new RegExp('^\\+ ?' + NUM + '$');
  var FROM = new RegExp('^від ' + NUM + '(?: до ' + NUM + ')?$', 'i');

  function group(n) {
    return n.replace(/ /g, '').replace(/\B(?=(\d{3})+(?!\d))/g, NBSP);
  }

  // «8500» → «8 500 грн». Всё, что не похоже на цену, возвращает null.
  function formatPrice(raw) {
    var v = String(raw).replace(/\s+/g, ' ').trim().replace(/ ?грн\.?$/i, '');
    var m, out = null;
    if ((m = v.match(SINGLE))) out = group(m[1]);
    else if ((m = v.match(RANGE))) out = group(m[1]) + '–' + group(m[2]);
    else if ((m = v.match(PLUS))) out = '+' + group(m[1]);
    else if ((m = v.match(FROM))) out = 'від' + NBSP + group(m[1]) + (m[2] ? ' до ' + group(m[2]) : '');
    return out === null ? null : out + NBSP + 'грн';
  }

  // Ответ gviz обёрнут в вызов функции: берём только JSON внутри
  function readRows(text) {
    var data = JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1));
    if (data.status === 'error') throw new Error('Sheet error');
    return data.table.rows;
  }

  function apply(rows) {
    var prices = {};
    rows.forEach(function (row) {
      var id = row.c[0] && row.c[0].v;
      var cell = row.c[3];
      if (!id || !cell || cell.v === null) return;
      var price = formatPrice(cell.v);
      if (price) prices[String(id).trim()] = price;
    });
    // Неизвестные id игнорируются: обходим только то, что уже есть на странице
    document.querySelectorAll('[data-price-id]').forEach(function (el) {
      var id = el.getAttribute('data-price-id');
      if (!Object.prototype.hasOwnProperty.call(prices, id)) return;
      var same = el.textContent.replace(/\s+/g, ' ') === prices[id].replace(/\s+/g, ' ');
      if (!same) el.textContent = prices[id];
    });
  }

  function load(sheet) {
    var url = 'https://docs.google.com/spreadsheets/d/' + SHEET_ID +
      '/gviz/tq?tqx=out:json&headers=1&sheet=' + encodeURIComponent(sheet);
    fetch(url, { cache: 'no-store', credentials: 'omit' })
      .then(function (res) {
        if (!res.ok) throw new Error('HTTP ' + res.status);
        return res.text();
      })
      .then(function (text) { apply(readRows(text)); })
      .catch(function () { /* остаются цены из HTML */ });
  }

  if (!window.fetch || !document.querySelector('[data-price-id]')) return;
  var isMassage = document.querySelector('[data-price-id^="endo-"]');
  (isMassage ? MASSAGE : COSMETOLOGY).forEach(load);
})();
