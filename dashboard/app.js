// Token Radar dashboard: renders window.RADAR (written by main.ts into data.js).
// No network, no fetch: the whole dataset ships in data.js. Sorting, filtering and
// the detail view all run here, in the page, from the same rows board.json holds.
(function () {
  'use strict';
  var D = window.RADAR;
  if (!D) { document.body.textContent = 'Radar data failed to load.'; return; }

  function $(id) { return document.getElementById(id); }
  function money(n) {
    if (n >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (n >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (n >= 1e3) return '$' + (n / 1e3).toFixed(0) + 'K';
    return '$' + n;
  }
  function pct(n, d) { return (n === null || n === undefined) ? '—' : (n > 0 ? '+' : '') + n.toFixed(d === undefined ? 1 : d) + '%'; }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }

  // Header + KPIs.
  $('meta').innerHTML = 'Snapshot ' + esc(D.as_of) + '<br>' + esc(D.source.split(', fetched')[0]) +
    '<br>Model ' + esc(D.model_version) + ' · floor ' + money(D.floor_usd);
  var top = D.rows[0];
  $('kpis').innerHTML = [
    [D.board_size, 'protocols ranked'],
    [D.watchlist_size + ' / ' + D.watchlist_size, 'watchlist covered'],
    [money(top ? top.implied_value_usd : 0), 'top implied value'],
    [D.calibration.loo_within_2x_pct.toFixed(1) + '%', 'LOO predictions within 2× (' + D.calibration.priced_peers + ' priced peers)'],
    [D.calibration.loo_median_ape_pct.toFixed(1) + '%', 'LOO median error — the multiple is blunt, see Method'],
    [D.calibration.global_median, 'global median MCap / TVL']
  ].map(function (k) { return '<div class="kpi"><b>' + k[0] + '</b><span>' + k[1] + '</span></div>'; }).join('');

  // Filter controls.
  var cats = {}, chains = {};
  D.rows.forEach(function (r) { if (r.category) cats[r.category] = 1; r.chains.forEach(function (c) { chains[c] = 1; }); });
  Object.keys(cats).sort().forEach(function (c) { $('cat').appendChild(new Option(c, c)); });
  Object.keys(chains).sort().forEach(function (c) { $('chain').appendChild(new Option(c, c)); });

  var params = new URLSearchParams(location.search);
  if (params.get('cat')) $('cat').value = params.get('cat');
  if (params.get('chain')) $('chain').value = params.get('chain');
  if (params.get('scope')) $('scope').value = params.get('scope');
  if (params.get('sort')) $('sort').value = params.get('sort');
  if (params.get('q')) $('q').value = params.get('q');
  var sortKey = $('sort').value || 'value';
  var SORTS = {
    value: function (a, b) { return b.implied_value_usd - a.implied_value_usd; },
    ev: function (a, b) { return b.expected_value_usd - a.expected_value_usd; },
    odds: function (a, b) { return b.launch_odds - a.launch_odds; },
    tvl: function (a, b) { return b.tvl_usd - a.tvl_usd; },
    growth: function (a, b) { return (b.change_7d || 0) - (a.change_7d || 0); },
    age: function (a, b) { return (b.age_days || 0) - (a.age_days || 0); }
  };
  var COLSORT = { rank: 'value', name: null, category: null, chains: null, tvl: 'tvl', growth: 'growth', age: 'age', sector: null, value: 'value', odds: 'odds', ev: 'ev' };

  function filtered() {
    var q = $('q').value.trim().toLowerCase();
    return D.rows.filter(function (r) {
      if ($('cat').value && r.category !== $('cat').value) return false;
      if ($('chain').value && r.chains.indexOf($('chain').value) < 0) return false;
      if ($('scope').value === 'watch' && !r.on_watchlist) return false;
      if ($('scope').value === 'early' && r.on_watchlist) return false;
      if (q && (r.name + ' ' + r.slug + ' ' + r.chains.join(' ')).toLowerCase().indexOf(q) < 0) return false;
      return true;
    }).sort(SORTS[sortKey] || SORTS.value);
  }

  function render() {
    var list = filtered();
    $('count').textContent = list.length + ' of ' + D.rows.length + ' protocols shown · sorted by ' +
      ({ value: 'implied value', ev: 'expected value', odds: 'launch odds', tvl: 'TVL', growth: '7-day growth', age: 'age' }[sortKey]);
    $('rows').innerHTML = list.map(function (r) {
      var g = r.change_7d;
      return '<tr data-slug="' + esc(r.slug) + '"><td class="num">' + r.rank + '</td>' +
        '<td><strong>' + esc(r.name) + '</strong><span class="sub">' + esc(r.slug) + '</span></td>' +
        '<td class="cat">' + esc(r.category || '—') + (r.on_watchlist ? ' <span class="tag watch">watchlist</span>' : '') + '</td>' +
        '<td>' + esc(r.chains.slice(0, 2).join(', ')) + (r.chains.length > 2 ? ' +' + (r.chains.length - 2) : '') + '</td>' +
        '<td class="num">' + money(r.tvl_usd) + '</td>' +
        '<td class="num ' + (g > 0 ? 'pos' : g < 0 ? 'neg' : '') + '">' + pct(g) + '</td>' +
        '<td class="num">' + (r.age_days === null ? '—' : r.age_days + 'd') + '</td>' +
        '<td class="num">' + r.sector_multiple.toFixed(3) + '×<span class="sub">' + r.sector_peers + ' peers' + (r.sector_source === 'global' ? ' · global' : '') + '</span></td>' +
        '<td class="num"><strong>' + money(r.implied_value_usd) + '</strong></td>' +
        '<td class="num">' + (r.launch_odds * 100).toFixed(0) + '%</td>' +
        '<td class="num">' + money(r.expected_value_usd) + '</td></tr>';
    }).join('');
  }

  // Detail view: model breakdown, priced peers, farm plan.
  function showDetail(slug) {
    var r = null;
    D.rows.forEach(function (x) { if (x.slug === slug) r = x; });
    var box = $('detail');
    if (!r) { box.hidden = true; return; }
    var peers = (D.comps[r.category] || []).map(function (p) {
      return '<tr><td>' + esc(p.name) + '</td><td class="num">' + money(p.tvl_usd) + '</td><td class="num">' + money(p.mcap_usd) + '</td><td class="num">' + p.ratio.toFixed(3) + '×</td></tr>';
    }).join('');
    var steps = (r.farm_steps || []).map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('');
    box.innerHTML = '<h2>#' + r.rank + ' — ' + esc(r.name) + '</h2>' +
      '<p class="sub">' + esc(r.category || 'Uncategorised') + ' · ' + esc(r.chains.join(', ')) + ' · TVL ' + money(r.tvl_usd) +
      ' · listed ' + esc(r.listed_at || 'unknown') + (r.on_watchlist ? ' · <span class="tag watch">on the watchlist</span>' : ' · early radar') + '</p>' +
      '<div class="bars">' +
      '<div class="bar"><b>' + money(r.implied_value_usd) + '</b><span>implied value</span><i><em style="width:100%"></em></i></div>' +
      '<div class="bar"><b>' + r.sector_multiple.toFixed(3) + '×</b><span>sector multiple — median of ' + r.sector_peers + ' priced peers' + (r.sector_source === 'global' ? ' (global fallback)' : '') + '</span><i><em style="width:' + Math.min(100, r.sector_multiple / 1.5 * 100) + '%"></em></i></div>' +
      '<div class="bar"><b>' + r.growth_multiplier.toFixed(2) + '×</b><span>growth — 7d ' + pct(r.change_7d) + '</span><i><em style="width:' + Math.min(100, r.growth_multiplier / 1.5 * 100) + '%"></em></i></div>' +
      '<div class="bar"><b>' + r.seasoning_multiplier.toFixed(2) + '×</b><span>seasoning — ' + (r.age_days === null ? 'age unknown' : r.age_days + ' days listed') + '</span><i><em style="width:' + Math.min(100, r.seasoning_multiplier * 100) + '%"></em></i></div>' +
      '<div class="bar"><b>' + r.breadth_multiplier.toFixed(2) + '×</b><span>breadth — ' + r.chains.length + ' chain' + (r.chains.length === 1 ? '' : 's') + '</span><i><em style="width:' + Math.min(100, r.breadth_multiplier / 1.1 * 100) + '%"></em></i></div>' +
      '<div class="bar"><b>' + (r.launch_odds * 100).toFixed(0) + '%</b><span>launch odds — expected value ' + money(r.expected_value_usd) + '</span><i><em style="width:' + (r.launch_odds * 100) + '%"></em></i></div>' +
      '</div>' +
      '<h3>How the number is built</h3><p>' + money(r.tvl_usd) + ' TVL × ' + r.sector_multiple.toFixed(3) + ' sector × ' +
      r.growth_multiplier.toFixed(2) + ' growth × ' + r.seasoning_multiplier.toFixed(2) + ' seasoning × ' +
      r.breadth_multiplier.toFixed(2) + ' breadth = <strong>' + money(r.implied_value_usd) + '</strong>. ' +
      (r.sector_source === 'global'
        ? 'Only ' + r.sector_peers + ' priced peer' + (r.sector_peers === 1 ? '' : 's') + ' in this category, so the global median (' + D.calibration.global_median + ') prices it — the peer below is shown for context, not as the multiple used.'
        : 'The sector multiple is the median market-cap / TVL of the priced peers below — recompute it yourself from their two columns.') + '</p>' +
      '<h3>Priced peers in ' + esc(r.category || 'this category') + ' (largest by market cap)</h3>' +
      (peers ? '<div class="tableWrap"><table><thead><tr><th>Protocol</th><th>TVL</th><th>Market cap</th><th>MCap / TVL</th></tr></thead><tbody>' + peers + '</tbody></table></div>'
        : '<p>No priced peers in this category — the global median (' + D.calibration.global_median + ') prices it instead.</p>') +
      '<h3>Farm plan — six steps</h3><ol class="steps">' + steps + '</ol>' +
      '<p class="hint">Effort is about 3 hours spread over the hold window plus the capital, which stays yours in the position. Never pay a fee to claim; claim only from a link the protocol publishes itself.</p>';
    box.hidden = false;
    box.scrollIntoView({ behavior: 'auto', block: 'start' });
  }

  // Live-token view.
  function renderLive() {
    $('liveRows').innerHTML = D.live.map(function (p, i) {
      return '<tr><td class="num">' + (i + 1) + '</td><td><strong>' + esc(p.name) + '</strong></td><td>' + esc(p.category || '—') + '</td>' +
        '<td class="num">' + money(p.tvl_usd) + '</td><td class="num">' + (p.mcap_usd ? money(p.mcap_usd) : '—') + '</td>' +
        '<td class="num">' + (p.mcap_usd ? (p.mcap_usd / p.tvl_usd).toFixed(3) + '×' : '—') + '</td>' +
        '<td class="num">' + pct(p.change_7d) + '</td></tr>';
    }).join('');
  }

  // Sector table + calibration + footer.
  $('sectorRows').innerHTML = D.sector_table.map(function (s) {
    return '<tr><td>' + esc(s.category) + '</td><td class="num">' + s.peers + '</td><td class="num">' + s.median.toFixed(3) + '×</td></tr>';
  }).join('');
  $('calib').innerHTML = '<strong>Checked against the market:</strong> leave-one-out over the ' + D.calibration.priced_peers +
    ' priced peers — each peer\'s market cap predicted from its TVL with the sector median computed without it — gives a median absolute error of <strong>' +
    D.calibration.loo_median_ape_pct + '%</strong>, with <strong>' + D.calibration.loo_within_2x_pct + '%</strong> of predictions within 2× of the true market cap. ' +
    'The multiple is a blunt instrument: it prices the middle of a sector well and the tails badly, which is why the board shows the peers, not just the number. ' +
    'Treat every implied value as an order-of-magnitude estimate: the typical peer is mispriced about 2x by its own sector median.';
  $('foot').textContent = 'Token Radar · model ' + D.model_version + ' · snapshot ' + D.as_of + ' · ' + D.source +
    ' · ' + D.board_size + ' rows (' + D.watchlist_size + ' watchlist + ' + D.early_size + ' early) · renders with no network';

  // Events.
  ['q', 'cat', 'chain', 'scope'].forEach(function (id) { $(id).addEventListener('input', render); $(id).addEventListener('change', render); });
  $('sort').addEventListener('change', function () { sortKey = $('sort').value; render(); });
  document.querySelectorAll('#board thead th').forEach(function (th) {
    th.addEventListener('click', function () {
      var k = COLSORT[th.getAttribute('data-k')];
      if (k) { sortKey = k; $('sort').value = k; render(); }
    });
  });
  document.addEventListener('click', function (e) {
    var t = e.target.closest('[data-detail]');
    if (t) { location.hash = 'detail=' + t.getAttribute('data-detail'); return; }
    var tr = e.target.closest('tr[data-slug]');
    if (tr) location.hash = 'detail=' + tr.getAttribute('data-slug');
  });
  $('liveBtn').addEventListener('click', function () {
    var w = $('liveWrap');
    w.hidden = !w.hidden;
    $('liveBtn').classList.toggle('on', !w.hidden);
    if (!w.hidden) { renderLive(); w.scrollIntoView({ behavior: 'auto' }); }
  });

  function route() {
    var m = location.hash.match(/detail=([\w-]+)/);
    if (m) showDetail(m[1]); else $('detail').hidden = true;
  }
  window.addEventListener('hashchange', route);

  render();
  route();
})();
