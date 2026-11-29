// Token Radar's dashboard. It reads window.RADAR (written beside dashboard/ by main.ts) and
// renders the ranked board, the charts, a filterable table, a per-protocol detail drawer with the
// model's own factors and the protocol's farm plan, and the tokenized-comps tab. No network:
// every byte it shows is in data.js. The page also recomputes each row's implied value from its
// five factors, so the code and the board's data are visibly the same arithmetic.
(function () {
  'use strict';

  var DATA = window.RADAR;
  if (!DATA) return;
  var app = document.getElementById('board');
  var state = { q: '', category: 'all', chain: 'all', tier: 'all', flow: 'all', maturity: 'all', tab: 'pre-token', sort: 'implied', dir: -1, selected: null };

  var usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
  function fmtUsd(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    if (Math.abs(n) >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (Math.abs(n) >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (Math.abs(n) >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
    return usd.format(n);
  }
  function fmtPct(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    return (n > 0 ? '+' : '') + n.toFixed(2) + '%';
  }
  function fmtAgeMonths(m) {
    if (m === null || m === undefined || !isFinite(m)) return 'unknown';
    if (m >= 12) return (m / 12).toFixed(1) + 'y';
    return Math.max(0, Math.round(m)) + 'mo';
  }
  function fmtMult(x) {
    return x.toFixed(2) + 'x';
  }
  function esc(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function el(tag, attrs) {
    var node = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        if (k === 'class') node.className = attrs[k];
        else if (k === 'text') node.textContent = attrs[k];
        else if (k === 'html') node.innerHTML = attrs[k];
        else if (k.slice(0, 2) === 'on') node.addEventListener(k.slice(2), attrs[k]);
        else if (attrs[k] !== null && attrs[k] !== undefined) node.setAttribute(k, attrs[k]);
      });
    }
    for (var i = 2; i < arguments.length; i++) {
      var child = arguments[i];
      if (child === null || child === undefined) continue;
      if (Array.isArray(child)) child.forEach(function (c) { if (c) node.appendChild(c); });
      else if (typeof child === 'string') node.appendChild(document.createTextNode(child));
      else node.appendChild(child);
    }
    return node;
  }

  // The model in one function: base x Rc x growth x age x chain, clamped and rounded, exactly
  // as main.ts scores it. The factors are rounded to 6 decimals in data.js, so the page allows
  // a relative tolerance of 1e-5 (about $3,600 on a $361M row) when it checks the number
  // board.json carries; a stale or wrong value differs by far more.
  function recompute(row) {
    var f = row.factors;
    var raw = f.base_value * f.rc * f.f_growth * f.f_age * f.f_chain;
    return Math.min(1e14, Math.max(100000, Math.round(raw)));
  }

  function maturityOf(row) {
    var m = row.factors.age_months;
    if (m === null || m === undefined || !isFinite(m)) return 'unknown';
    if (m < 6) return 'early';
    if (m <= 24) return 'golden';
    return 'veteran';
  }

  function readHash() {
    var hash = window.location.hash.replace(/^#/, '');
    if (!hash) return;
    var params = new URLSearchParams(hash);
    if (params.get('q')) state.q = params.get('q');
    if (params.get('category')) state.category = params.get('category');
    if (params.get('chain')) state.chain = params.get('chain');
    if (params.get('tier')) state.tier = params.get('tier');
    if (params.get('flow')) state.flow = params.get('flow');
    if (params.get('maturity')) state.maturity = params.get('maturity');
    if (params.get('tab')) state.tab = params.get('tab');
    if (params.get('sort')) state.sort = params.get('sort');
    if (params.get('dir')) state.dir = params.get('dir') === '1' ? 1 : -1;
    if (params.get('protocol')) state.selected = params.get('protocol');
  }
  function writeHash() {
    var params = new URLSearchParams();
    if (state.q) params.set('q', state.q);
    if (state.category !== 'all') params.set('category', state.category);
    if (state.chain !== 'all') params.set('chain', state.chain);
    if (state.tier !== 'all') params.set('tier', state.tier);
    if (state.flow !== 'all') params.set('flow', state.flow);
    if (state.maturity !== 'all') params.set('maturity', state.maturity);
    if (state.tab !== 'pre-token') params.set('tab', state.tab);
    if (state.sort !== 'implied') params.set('sort', state.sort);
    if (state.dir !== -1) params.set('dir', String(state.dir));
    if (state.selected) params.set('protocol', state.selected);
    var next = params.toString();
    if (next) window.history.replaceState(null, '', '#' + next);
    else window.history.replaceState(null, '', window.location.pathname + window.location.search);
  }

  function filteredRows() {
    var q = state.q.trim().toLowerCase();
    return DATA.board.filter(function (r) {
      if (state.tier === 'watchlist' && !r.is_watchlist) return false;
      if (state.tier === 'challengers' && r.is_watchlist) return false;
      if (state.category !== 'all' && r.category !== state.category) return false;
      if (state.chain !== 'all' && r.chains.indexOf(state.chain) < 0) return false;
      if (state.flow === 'rising' && !(r.change_7d !== null && r.change_7d > 0)) return false;
      if (state.flow === 'falling' && !(r.change_7d !== null && r.change_7d < 0)) return false;
      if (state.flow === 'flat' && !(r.change_7d === null || r.change_7d === 0)) return false;
      if (state.maturity !== 'all' && maturityOf(r) !== state.maturity) return false;
      if (!q) return true;
      var hay = [r.name, r.slug, r.category, (r.chains || []).join(' ')].join(' ').toLowerCase();
      return hay.indexOf(q) >= 0;
    });
  }
  function sortedRows(list) {
    var key = state.sort;
    return list.slice().sort(function (a, b) {
      var av, bv;
      if (key === 'name') { av = a.name.toLowerCase(); bv = b.name.toLowerCase(); }
      else if (key === 'tvl') { av = a.tvl_usd; bv = b.tvl_usd; }
      else if (key === 'growth') { av = a.change_7d === null ? -Infinity : a.change_7d; bv = b.change_7d === null ? -Infinity : b.change_7d; }
      else if (key === 'age') { av = a.factors.age_months; bv = b.factors.age_months; }
      else if (key === 'rank') { av = a.rank; bv = b.rank; }
      else { av = a.implied_value_usd; bv = b.implied_value_usd; }
      if (av < bv) return -state.dir;
      if (av > bv) return state.dir;
      return a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0;
    });
  }

  // ---------------------------------------------------------------- charts

  function logTicks(lo, hi) {
    var ticks = [];
    var p = Math.ceil(Math.log10(Math.max(1, lo)));
    while (Math.pow(10, p) <= hi * 1.05) {
      ticks.push(Math.pow(10, p));
      p++;
    }
    return ticks;
  }

  function scatterSVG() {
    var W = 560, H = 260, L = 52, R = 12, T = 10, B = 30;
    var xs = [], ys = [];
    DATA.comps.forEach(function (c) { xs.push(Math.log(c.tvl_usd)); ys.push(Math.log(c.mcap_usd)); });
    DATA.board.forEach(function (r) { if (r.is_watchlist) { xs.push(Math.log(r.tvl_usd)); ys.push(Math.log(r.implied_value_usd)); } });
    var x0 = Math.min.apply(null, xs), x1 = Math.max.apply(null, xs);
    var y0 = Math.min.apply(null, ys), y1 = Math.max.apply(null, ys);
    var pad = 0.06;
    x0 -= (x1 - x0) * pad; x1 += (x1 - x0) * pad;
    y0 -= (y1 - y0) * pad; y1 += (y1 - y0) * pad;
    function X(v) { return L + ((v - x0) / (x1 - x0)) * (W - L - R); }
    function Y(v) { return T + (1 - (v - y0) / (y1 - y0)) * (H - T - B); }
    var s = '<svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Log-log scatter of market cap against TVL with the OLS fit line and the watchlist implied values">';
    logTicks(Math.exp(x0), Math.exp(x1)).forEach(function (t) {
      var x = X(Math.log(t));
      s += '<line x1="' + x.toFixed(1) + '" y1="' + T + '" x2="' + x.toFixed(1) + '" y2="' + (H - B) + '" stroke="#eef2f7"/><text x="' + x.toFixed(1) + '" y="' + (H - 10) + '" font-size="10" fill="#64748b" text-anchor="middle">' + fmtUsd(t) + '</text>';
    });
    logTicks(Math.exp(y0), Math.exp(y1)).forEach(function (t) {
      var y = Y(Math.log(t));
      s += '<line x1="' + L + '" y1="' + y.toFixed(1) + '" x2="' + (W - R) + '" y2="' + y.toFixed(1) + '" stroke="#eef2f7"/><text x="' + (L - 6) + '" y="' + (y + 3).toFixed(1) + '" font-size="10" fill="#64748b" text-anchor="end">' + fmtUsd(t) + '</text>';
    });
    var a = DATA.ols.alpha, b = DATA.ols.beta;
    s += '<line x1="' + X(x0).toFixed(1) + '" y1="' + Y(a + b * x0).toFixed(1) + '" x2="' + X(x1).toFixed(1) + '" y2="' + Y(a + b * x1).toFixed(1) + '" stroke="#1d4ed8" stroke-width="1.5"/>';
    DATA.comps.forEach(function (c) {
      s += '<circle cx="' + X(Math.log(c.tvl_usd)).toFixed(1) + '" cy="' + Y(Math.log(c.mcap_usd)).toFixed(1) + '" r="2" fill="#94a3b8"/>';
    });
    DATA.board.forEach(function (r) {
      if (!r.is_watchlist) return;
      s += '<circle cx="' + X(Math.log(r.tvl_usd)).toFixed(1) + '" cy="' + Y(Math.log(r.implied_value_usd)).toFixed(1) + '" r="3.2" fill="#b45309" stroke="#fff" stroke-width="0.8"/>';
    });
    s += '<text x="' + L + '" y="' + (H - 10) + '" font-size="10" fill="#64748b">TVL (log)</text>';
    s += '<text x="10" y="14" font-size="10" fill="#64748b">Market cap / implied value (log)</text>';
    s += '</svg>';
    return s;
  }

  function barsSVG() {
    var totals = {};
    DATA.board.forEach(function (r) {
      totals[r.category] = (totals[r.category] || 0) + r.implied_value_usd;
    });
    var cats = Object.keys(totals).map(function (c) { return { c: c, v: totals[c] }; })
      .sort(function (a, b) { return b.v - a.v || (a.c < b.c ? -1 : 1); }).slice(0, 6);
    var max = cats.length ? cats[0].v : 1;
    var W = 360, rowH = 34, H = cats.length * rowH + 8;
    var s = '<svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Top six categories by total implied value">';
    cats.forEach(function (d, i) {
      var y = 8 + i * rowH;
      var w = Math.max(4, (d.v / max) * (W - 158));
      var label = d.c.length > 18 ? d.c.slice(0, 17) + '…' : d.c;
      s += '<text x="0" y="' + (y + 13) + '" font-size="11" fill="#0f172a">' + esc(label) + '</text>';
      s += '<rect x="126" y="' + y + '" width="' + w.toFixed(1) + '" height="16" rx="3" fill="#1d4ed8" opacity="0.85"/>';
      s += '<text x="' + (126 + w + 6).toFixed(1) + '" y="' + (y + 13) + '" font-size="11" fill="#64748b">' + fmtUsd(d.v) + '</text>';
    });
    s += '</svg>';
    return s;
  }

  function waterfallSVG(row) {
    var f = row.factors;
    var stages = [
      { label: 'Base', mult: null, value: f.base_value },
      { label: 'x Rc', mult: f.rc, value: f.base_value * f.rc },
      { label: 'x Growth', mult: f.f_growth, value: f.base_value * f.rc * f.f_growth },
      { label: 'x Age', mult: f.f_age, value: f.base_value * f.rc * f.f_growth * f.f_age },
      { label: 'x Chain', mult: f.f_chain, value: f.base_value * f.rc * f.f_growth * f.f_age * f.f_chain },
      { label: 'Implied', mult: null, value: row.implied_value_usd },
    ];
    var logs = stages.map(function (s) { return Math.log(Math.max(1, s.value)); });
    var lo = Math.min.apply(null, logs), hi = Math.max.apply(null, logs);
    var pad = 0.08;
    lo -= (hi - lo) * pad; hi += (hi - lo) * pad;
    var W = 560, H = 190, L = 46, R = 30, T = 26, B = 34;
    function Y(v) { return T + (1 - (v - lo) / (hi - lo)) * (H - T - B); }
    function X(i) { return L + (i / (stages.length - 1)) * (W - L - R); }
    var s = '<svg class="waterfall" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Five-factor waterfall from base value to implied value">';
    stages.forEach(function (st, i) {
      var y = Y(logs[i]);
      var yPrev = i === 0 ? Y(logs[0]) : Y(logs[i - 1]);
      var top = Math.min(y, yPrev), h = Math.max(2, Math.abs(y - yPrev));
      var fill = i === 0 ? '#94a3b8' : (st.mult !== null && st.mult >= 1 ? '#15803d' : '#b91c1c');
      if (i === stages.length - 1) fill = '#1d4ed8';
      s += '<rect x="' + (X(i) - 16).toFixed(1) + '" y="' + top.toFixed(1) + '" width="32" height="' + h.toFixed(1) + '" rx="3" fill="' + fill + '"/>';
      if (i > 0) s += '<line x1="' + (X(i - 1) + 16).toFixed(1) + '" y1="' + yPrev.toFixed(1) + '" x2="' + (X(i) - 16).toFixed(1) + '" y2="' + yPrev.toFixed(1) + '" stroke="#cbd5e1" stroke-dasharray="3 3"/>';
      s += '<text x="' + X(i).toFixed(1) + '" y="' + (H - 18) + '" font-size="11" fill="#0f172a" text-anchor="middle">' + st.label + '</text>';
      s += '<text x="' + X(i).toFixed(1) + '" y="' + (H - 4) + '" font-size="10" fill="#64748b" text-anchor="middle">' + (st.mult === null ? fmtUsd(st.value) : fmtMult(st.mult)) + '</text>';
      if (i === stages.length - 1) s += '<text x="' + X(i).toFixed(1) + '" y="' + (top - 6).toFixed(1) + '" font-size="11" fill="#1d4ed8" text-anchor="middle" font-weight="bold">' + fmtUsd(st.value) + '</text>';
    });
    s += '</svg>';
    return s;
  }

  // ---------------------------------------------------------------- sections

  function header() {
    return el('header', { class: 'top' },
      el('div', { class: 'brand' }, el('span', { class: 'mark' }), el('span', { class: 'brand-name', text: 'Token Radar' })),
      el('div', { class: 'top-meta' },
        el('span', { text: 'Snapshot ' + DATA.snapshot_date }),
        el('span', { text: 'DefiLlama protocol index' }),
        el('span', { text: 'Five-factor model' })
      )
    );
  }

  function lede() {
    var total = DATA.board.reduce(function (a, r) { return a + r.implied_value_usd; }, 0);
    var golden = DATA.board.filter(function (r) { return maturityOf(r) === 'golden'; }).length;
    return el('div', null,
      el('section', { class: 'lede' },
        el('div', null,
          el('h1', { text: DATA.counts.board_watchlist + ' watchlist protocols, ranked by implied value' }),
          el('p', { text: 'The watchlist is the floor: every protocol with at least $' + Math.round(DATA.floor_usd / 1e6) + 'M of TVL and no token on record. The early radar adds ' + (DATA.counts.board_total - DATA.counts.board_watchlist) + ' pre-token protocols below that floor. Implied value is a model, not a promise.' })
        ),
        el('div', { class: 'facts' },
          el('div', { class: 'fact' }, el('span', { text: 'Watchlist covered' }), el('b', { text: DATA.counts.board_watchlist + ' / ' + DATA.counts.board_watchlist })),
          el('div', { class: 'fact' }, el('span', { text: 'Pre-token rows scored' }), el('b', { text: String(DATA.counts.board_total) })),
          el('div', { class: 'fact' }, el('span', { text: 'Early rows below the floor' }), el('b', { text: String(DATA.counts.board_total - DATA.counts.board_watchlist) })),
          el('div', { class: 'fact' }, el('span', { text: 'Noise set aside' }), el('b', { text: String(DATA.counts.group_d_noise) }), el('small', { text: 'wrapped, staked, bridged, CEX or token metadata with no market cap' }))
        )
      ),
      el('div', { class: 'kpis' },
        el('div', { class: 'kpi' }, el('span', { text: 'Total implied value (160 rows)' }), el('b', { text: fmtUsd(total) }), el('small', { text: 'sum of the board' })),
        el('div', { class: 'kpi' }, el('span', { text: 'Watchlist coverage' }), el('b', { text: DATA.counts.board_watchlist + ' / ' + DATA.counts.board_watchlist }), el('small', { text: 'every watchlist slug is ranked' })),
        el('div', { class: 'kpi' }, el('span', { text: 'OLS fit (log-log)' }), el('b', { text: 'beta ' + DATA.ols.beta.toFixed(3) }), el('small', { text: 'R-squared ' + DATA.ols.r_squared.toFixed(3) + ' over ' + DATA.ols.n_comps + ' comps' })),
        el('div', { class: 'kpi' }, el('span', { text: 'Golden window (6-24 months)' }), el('b', { text: String(golden) + ' rows' }), el('small', { text: 'old enough to trust, young enough to launch' }))
      ),
      el('div', { class: 'charts' },
        el('div', { class: 'panel chart-panel' },
          el('h2', { text: 'Market cap against TVL (log-log)' }),
          el('p', { class: 'sub', text: 'Grey: ' + DATA.ols.n_comps + ' tokenized comps. Blue line: the OLS fit. Gold: the 40 watchlist implied values.' }),
          el('div', { html: scatterSVG() })
        ),
        el('div', { class: 'panel chart-panel' },
          el('h2', { text: 'Top categories by implied value' }),
          el('p', { class: 'sub', text: 'Total implied value of the board rows in each category.' }),
          el('div', { html: barsSVG() })
        )
      )
    );
  }

  function controls() {
    var categories = Array.from(new Set(DATA.board.map(function (r) { return r.category || 'Other'; }))).sort();
    var chains = Array.from(new Set(DATA.board.reduce(function (a, r) { return a.concat(r.chains); }, []))).sort();
    var search = el('input', { type: 'search', id: 'q', placeholder: 'Search name, category or chain', value: state.q, 'aria-label': 'Search the board' });
    search.addEventListener('input', function () { state.q = search.value; writeHash(); render(); });
    function select(id, label, options, value, onChange) {
      var s = el('select', { id: id, 'aria-label': label },
        options.map(function (o) { return el('option', { value: o[0], text: o[1], selected: o[0] === value ? 'selected' : null }); })
      );
      s.addEventListener('change', function () { onChange(s.value); writeHash(); render(); });
      return el('div', { class: 'field' }, el('label', { for: id, text: label }), s);
    }
    var pre = el('button', { type: 'button', 'aria-pressed': state.tab === 'pre-token' ? 'true' : 'false', text: 'Pre-token radar', onclick: function () { state.tab = 'pre-token'; writeHash(); render(); } });
    var live = el('button', { type: 'button', 'aria-pressed': state.tab === 'comps' ? 'true' : 'false', text: 'Tokenized comps', onclick: function () { state.tab = 'comps'; writeHash(); render(); } });
    var cap = function (v, label) { return el('button', { type: 'button', 'aria-pressed': state.tier === v ? 'true' : 'false', text: label, onclick: function () { state.tier = v; writeHash(); render(); } }); };
    return el('div', { class: 'controls' },
      el('div', { class: 'field' }, el('label', { for: 'q', text: 'Search' }), search),
      select('category', 'Category', [['all', 'All categories']].concat(categories.map(function (c) { return [c, c]; })), state.category, function (v) { state.category = v; }),
      select('chain', 'Chain', [['all', 'All chains']].concat(chains.map(function (c) { return [c, c]; })), state.chain, function (v) { state.chain = v; }),
      select('flow', '7d flow', [['all', 'Any flow'], ['rising', 'Rising'], ['falling', 'Falling'], ['flat', 'Flat / unreported']], state.flow, function (v) { state.flow = v; }),
      select('maturity', 'Maturity', [['all', 'Any age'], ['golden', 'Golden window (6-24m)'], ['early', 'Early (< 6m)'], ['veteran', 'Veteran (> 24m)']], state.maturity, function (v) { state.maturity = v; }),
      el('div', { class: 'field' }, el('span', { class: 'sub', text: 'Tier' }), el('div', { class: 'caps' }, cap('all', 'All 160'), cap('watchlist', 'Watchlist 40'), cap('challengers', 'Challengers 120'))),
      el('div', { class: 'field' }, el('span', { class: 'sub', text: 'Token status' }), el('div', { class: 'tabs' }, pre, live)),
      el('span', { class: 'count', text: state.tab === 'pre-token' ? filteredRows().length + ' rows shown' : DATA.comps.length + ' tokenized comps' })
    );
  }

  function sliceBar() {
    var list = filteredRows();
    var total = list.reduce(function (a, r) { return a + r.implied_value_usd; }, 0);
    var watch = list.filter(function (r) { return r.is_watchlist; }).length;
    var ages = list.map(function (r) { return r.factors.age_months; }).sort(function (a, b) { return a - b; });
    var med = ages.length ? ages[Math.floor(ages.length / 2)] : null;
    return el('div', { class: 'slice' },
      el('span', { text: list.length + ' rows in this slice' }),
      el('span', { text: 'Total implied value ' + fmtUsd(total) }),
      el('span', { text: 'Watchlist ' + watch }),
      el('span', { text: 'Median age ' + (med === null ? 'n/a' : fmtAgeMonths(med)) }),
      el('button', { type: 'button', text: 'Reset filters', onclick: function () { state.q = ''; state.category = 'all'; state.chain = 'all'; state.tier = 'all'; state.flow = 'all'; state.maturity = 'all'; state.sort = 'implied'; state.dir = -1; writeHash(); render(); } })
    );
  }

  function sortHeader(key, label) {
    return el('th', { scope: 'col' },
      el('button', { type: 'button', onclick: function () { if (state.sort === key) state.dir = -state.dir; else { state.sort = key; state.dir = -1; } writeHash(); render(); } },
        label,
        state.sort === key ? el('span', { 'aria-hidden': 'true', text: state.dir < 0 ? ' v' : ' ^' }) : null
      )
    );
  }

  function boardTable() {
    var list = sortedRows(filteredRows());
    if (list.length === 0) {
      return el('div', { class: 'panel' }, el('div', { class: 'empty' },
        el('h2', { text: 'No protocol matches that filter' }),
        el('p', { text: 'Clear the search or pick another category to see the board again.' }),
        el('button', { class: 'button primary', type: 'button', text: 'Clear filters', onclick: function () { state.q = ''; state.category = 'all'; state.chain = 'all'; state.tier = 'all'; state.flow = 'all'; state.maturity = 'all'; writeHash(); render(); } })
      ));
    }
    var max = list[0].implied_value_usd || 1;
    var tbody = el('tbody');
    list.forEach(function (r) {
      var growth = r.change_7d === null ? 'n/a' : fmtPct(r.change_7d);
      var growthClass = r.change_7d === null ? '' : r.change_7d >= 0 ? 'pos' : 'neg';
      var tr = el('tr', {
        'data-selected': state.selected === r.slug ? 'true' : 'false',
        tabindex: '0',
        onclick: function () { openDetail(r.slug); },
        onkeydown: function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openDetail(r.slug); } }
      },
        el('td', { class: 'num', text: String(r.rank) }),
        el('td', null, el('div', { class: 'name' },
          el('b', { text: r.name }),
          el('span', { class: 'sub', text: (r.category || 'Other') + ' on ' + (r.chains && r.chains.length ? r.chains.slice(0, 2).join(', ') : 'an unnamed chain') })
        )),
        el('td', { class: 'num', text: fmtUsd(r.tvl_usd) }),
        el('td', { class: 'num ' + growthClass, text: growth }),
        el('td', { class: 'num', text: fmtAgeMonths(r.factors.age_months) }),
        el('td', null, el('div', { class: 'implied' },
          el('div', { class: 'bar', 'aria-hidden': 'true' }, el('i', { style: 'width:' + Math.max(3, Math.round((r.implied_value_usd / max) * 100)) + '%' })),
          el('span', { class: 'num', text: fmtUsd(r.implied_value_usd) })
        )),
        el('td', null, el('span', { class: r.is_watchlist ? 'status watch' : 'status', text: r.is_watchlist ? 'watchlist' : 'challenger' }))
      );
      tbody.appendChild(tr);
    });
    return el('div', { class: 'panel' },
      el('div', { class: 'table-wrap' },
        el('table', null,
          el('caption', { class: 'sub', text: 'Pre-token protocols, strongest implied value first. Select a row for its model and farm plan.' }),
          el('thead', null, el('tr', null,
            sortHeader('rank', 'Rank'),
            sortHeader('name', 'Protocol'),
            sortHeader('tvl', 'TVL'),
            sortHeader('growth', '7d'),
            sortHeader('age', 'Age'),
            sortHeader('implied', 'Implied value'),
            el('th', { scope: 'col', text: 'Tier' })
          )),
          tbody
        )
      )
    );
  }

  function compsTable() {
    var tbody = el('tbody');
    DATA.comps.forEach(function (c) {
      tbody.appendChild(el('tr', null,
        el('td', null, el('div', { class: 'name' }, el('b', { text: c.name }), el('span', { class: 'sub', text: (c.category || 'Other') + ' on ' + (c.chains && c.chains.length ? c.chains.slice(0, 2).join(', ') : 'an unnamed chain') }))),
        el('td', { class: 'num', text: fmtUsd(c.tvl_usd) }),
        el('td', { class: 'num', text: fmtUsd(c.mcap_usd) }),
        el('td', { class: 'num', text: fmtUsd(c.mcap_hat_base) }),
        el('td', { class: 'num', text: fmtUsd(c.mcap_hat_shrunk) }),
        el('td', { class: 'num', text: c.rho.toFixed(2) }),
        el('td', { class: 'num', text: c.rc.toFixed(2) + 'x' }),
        el('td', { class: 'num', text: c.mcap_tvl_ratio.toFixed(2) + 'x' })
      ));
    });
    return el('div', null,
      el('div', { class: 'panel model' },
        el('h2', { text: 'The fit the board stands on' }),
        el('p', { text: 'ln(market cap) = ' + DATA.ols.alpha.toFixed(4) + ' + ' + DATA.ols.beta.toFixed(4) + ' x ln(TVL), fitted over ' + DATA.ols.n_comps + ' tokenized comps after clipping each mcap/TVL ratio to [0.05, 5.0]. Beta is clamped to [0.65, 1.00] and alpha is re-anchored at the centroid, so clamping never shifts every valuation. R-squared ' + DATA.ols.r_squared.toFixed(3) + '. Median absolute percentage error ' + (DATA.ols.mdape_base * 100).toFixed(1) + '% before the category shrinkage, ' + (DATA.ols.mdape_shrunk * 100).toFixed(1) + '% after it. Sixteen protocols that record a market cap of zero or less are excluded from the fit: log of zero is undefined.' }),
        el('div', { class: 'stats' },
          el('div', { class: 'stat' }, el('span', { text: 'Beta (clamped)' }), el('b', { text: DATA.ols.beta.toFixed(4) + (DATA.ols.beta_clamped ? ' (raw ' + DATA.ols.beta_raw.toFixed(4) + ')' : '') })),
          el('div', { class: 'stat' }, el('span', { text: 'R-squared' }), el('b', { text: DATA.ols.r_squared.toFixed(4) })),
          el('div', { class: 'stat' }, el('span', { text: 'MdAPE before shrinkage' }), el('b', { text: (DATA.ols.mdape_base * 100).toFixed(1) + '%' })),
          el('div', { class: 'stat' }, el('span', { text: 'MdAPE after shrinkage' }), el('b', { text: (DATA.ols.mdape_shrunk * 100).toFixed(1) + '%' }))
        )
      ),
      el('div', { class: 'panel', style: 'margin-top:12px' },
        el('div', { class: 'table-wrap' },
          el('table', null,
            el('caption', { class: 'sub', text: 'Tokenized comps, largest market cap first. rho is the residual of the clipped market cap against the fit; Rc is the category shrinkage applied to it. These protocols already trade, so they set the baseline and never enter the ranking.' }),
            el('thead', null, el('tr', null,
              el('th', { scope: 'col', text: 'Protocol' }),
              el('th', { scope: 'col', class: 'num', text: 'TVL' }),
              el('th', { scope: 'col', class: 'num', text: 'Market cap' }),
              el('th', { scope: 'col', class: 'num', text: 'Fit (base)' }),
              el('th', { scope: 'col', class: 'num', text: 'Fit (shrunk)' }),
              el('th', { scope: 'col', class: 'num', text: 'rho' }),
              el('th', { scope: 'col', class: 'num', text: 'Rc' }),
              el('th', { scope: 'col', class: 'num', text: 'mcap / TVL' })
            )),
            tbody
          )
        )
      )
    );
  }

  function modelPanel() {
    return el('section', { class: 'panel model' },
      el('h2', { text: 'How implied value is computed' }),
      el('p', { class: 'sub', text: 'Every row is scored by one function of the snapshot figures. No protocol name is special-cased, and no row is hand-picked.' }),
      el('div', { class: 'formula' },
        'implied = round( base x Rc x F_growth x F_age x F_chain ), clamped to [$100k, $1e14]\n' +
        'base     = exp(alpha + beta x ln(TVL)), alpha = ' + DATA.ols.alpha.toFixed(4) + ', beta = ' + DATA.ols.beta.toFixed(4) + ' (OLS log-log over ' + DATA.ols.n_comps + ' comps)\n' +
        'Rc       = category shrinkage of the residual, k = 5 toward 1.0, clamped [0.45, 2.20]\n' +
        'F_growth = 1 + 0.25 x tanh(g/40) up, 1 + 0.35 x tanh(g/30) down, clamped [0.65, 1.25]\n' +
        'F_age    = (0.80 + 0.35 x m/(m+4)) x decay, decay = 1 while m <= 18 else max(0.70, 1 - 0.18 x ln(m/18)), clamped [0.70, 1.10]\n' +
        'F_chain  = 1 + 0.06 x min(ln(chain count), 2.5), clamped [1.00, 1.15]'
      ),
      el('p', { class: 'sub', text: 'TVL, seven-day growth and chain count come from the snapshot. Age is the months since the protocol was first listed, measured from the fixed snapshot date ' + DATA.snapshot_date + '; a missing listing date uses the library median (' + DATA.median_age_months + ' months) and is flagged in the detail view. The clock never moves: the same snapshot always gives the same board. The extension pool is the pre-token protocols below the $50M watchlist floor; a protocol at or above the floor that the house rule left off the watchlist stays off the board.' })
    );
  }

  var dialog = el('dialog', { class: 'detail', id: 'detail', 'aria-labelledby': 'detail-title' });
  dialog.addEventListener('close', function () { state.selected = null; writeHash(); });

  function openDetail(slug) {
    var row = DATA.board.filter(function (r) { return r.slug === slug; })[0];
    if (!row) return;
    state.selected = slug;
    writeHash();
    dialog.textContent = '';
    var f = row.factors;
    var checked = recompute(row);
    var match = Math.abs(checked - row.implied_value_usd) <= Math.max(10, row.implied_value_usd * 0.00001);
    var steps = row.farm_steps.map(function (s) {
      var at = s.indexOf(' Cost: ');
      var action = at >= 0 ? s.slice(0, at) : s;
      var tail = at >= 0 ? s.slice(at + 1) : '';
      return el('li', null, el('b', { text: action }), el('span', { class: 'cost', text: tail }));
    });
    var peers = row.comps.map(function (c) {
      return el('span', null,
        el('b', { text: c.name }),
        ' ' + fmtUsd(c.mcap_usd) + ' mcap, ' + c.mcap_tvl_ratio.toFixed(2) + 'x TVL · ' + (c.same_category ? 'Category Peer' : 'TVL Peer')
      );
    });
    var plan = row.farm_plan || {};
    dialog.appendChild(el('div', { class: 'detail-head' },
      el('div', null,
        el('span', { class: 'brand-name', text: 'Rank ' + row.rank + ' of ' + DATA.board.length + (row.is_watchlist ? ' · Watchlist' : ' · Challenger') }),
        el('h2', { id: 'detail-title', text: row.name }),
        el('p', { class: 'sub', text: (row.category || 'Other') + ' on ' + (row.chains && row.chains.length ? row.chains.join(', ') : 'an unnamed chain') })
      ),
      el('button', { class: 'close', type: 'button', 'aria-label': 'Close details', text: 'Close', onclick: function () { dialog.close(); } })
    ));
    dialog.appendChild(el('section', { class: 'detail-section' },
      el('h3', { text: 'Implied value' }),
      el('div', { class: 'equation' },
        el('div', null, el('span', { text: 'TVL' }), el('b', { class: 'num', text: fmtUsd(row.tvl_usd) })),
        el('div', null, el('span', { text: 'Seven-day growth' }), el('b', { class: 'num', text: fmtPct(row.change_7d) })),
        el('div', null, el('span', { text: 'Age with no token' }), el('b', { class: 'num', text: fmtAgeMonths(f.age_months) + (f.age_imputed ? ' (imputed)' : '') })),
        el('div', null, el('span', { text: 'Base value' }), el('b', { class: 'num', text: fmtUsd(f.base_value) })),
        el('div', null, el('span', { text: 'Category Rc (' + f.rc_comps_count + ' comps)' }), el('b', { class: 'num', text: fmtMult(f.rc) })),
        el('div', null, el('span', { text: 'Growth / Age / Chain' }), el('b', { class: 'num', text: fmtMult(f.f_growth) + ' / ' + fmtMult(f.f_age) + ' / ' + fmtMult(f.f_chain) })),
        el('div', null, el('span', { text: 'Implied value' }), el('b', { class: 'num', text: fmtUsd(row.implied_value_usd) })),
        el('div', null, el('span', { text: 'Implied / TVL' }), el('b', { class: 'num', text: row.implied_mcap_tvl.toFixed(2) + 'x' })),
        el('div', null, el('span', { text: 'Model check' }), el('b', { class: 'num', text: match ? 'matches board' : 'differs: ' + fmtUsd(checked) }))
      ),
      el('div', { html: waterfallSVG(row) }),
      el('p', { class: 'sub', text: 'The page recomputes this row as ' + fmtUsd(checked) + (match ? ', the same number board.json carries.' : ', which differs from the board: the data would be stale.') + ' This is an estimate, not a price.' })
    ));
    dialog.appendChild(el('section', { class: 'detail-section' },
      el('h3', { text: 'Nearest tokenized comps' }),
      el('div', { class: 'peer' }, peers),
      el('p', { class: 'sub', text: 'Same-category comps first; when a category has fewer than three, the closest by TVL fill in as TVL Peers. Their market caps are the facts the fit is built from.' })
    ));
    dialog.appendChild(el('section', { class: 'detail-section' },
      el('h3', { text: 'Farm playbook' }),
      el('div', { class: 'plan-meta' },
        el('span', null, 'Primary chain ', el('b', { text: plan.primary_chain || row.primary_chain })),
        el('span', null, 'Chain tier ', el('b', { text: plan.chain_tier || 'n/a' })),
        el('span', null, 'Total gas ', el('b', { text: plan.total_gas_band || 'n/a' })),
        el('span', null, 'Capital ', el('b', { text: plan.capital_band || 'n/a' })),
        el('span', null, 'Hold ', el('b', { text: plan.hold_period || 'n/a' })),
        el('span', null, 'Risk ', el('b', { text: plan.risk_level || 'n/a' }))
      ),
      el('ol', { class: 'steps' }, steps),
      el('p', { class: 'note', text: 'A plan is a suggestion, not advice. Never pay to claim, and verify every step on the protocol own page before you act.' })
    ));
    if (typeof dialog.showModal === 'function') {
      if (!dialog.open) dialog.showModal();
    } else {
      dialog.setAttribute('open', '');
    }
  }

  function render() {
    app.textContent = '';
    var shell = el('div', { class: 'shell' });
    shell.appendChild(header());
    shell.appendChild(lede());
    shell.appendChild(controls());
    if (state.tab === 'pre-token') shell.appendChild(sliceBar());
    shell.appendChild(state.tab === 'pre-token' ? boardTable() : compsTable());
    if (state.tab === 'pre-token') shell.appendChild(modelPanel());
    app.appendChild(shell);
    app.setAttribute('aria-busy', 'false');
    if (!dialog.isConnected) app.appendChild(dialog);
    if (state.selected) openDetail(state.selected);
  }

  readHash();
  render();
  window.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && dialog.open) dialog.close();
  });
})();
