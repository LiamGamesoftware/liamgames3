(() => {
  'use strict';

  const data = JSON.parse(document.getElementById('data').textContent);
  const S = data.settings;
  const G = data.games;
  const byId = new Map(G.map(g => [g.id, g]));
  for (const g of G) {
    g._n = g.name.toLowerCase();
    g._d = g.description.toLowerCase();
    g._t = g.tags.map(t => t.toLowerCase());
  }

  const $ = s => document.querySelector(s);
  const nf = new Intl.NumberFormat();
  const fmt = n => nf.format(n);
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const isDl = g => g.action ? g.action === 'download' : /export=download|\.(exe|apk|zip|dmg)(\?|$)/i.test(g.url);

  const store = {
    get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
  };

  /* ================= State ================= */
  const demo = /[?&]demo\b/.test(location.search);
  const base = (S.counterUrl || '').replace(/\/+$/, '');
  let counts = {};            // players online now, by game id
  let peaks = {};             // recorded high, by game id
  let hist = store.get('hub.plays', {}); // { id: { n, t } }
  let query = '', tag = '', sort = 'pop', current = null, playing = null;
  let ranked = !base && !demo;
  let maxA = 1, maxP = 1;

  /* ================= Popularity, recommendations, search ================= */
  function stats() {
    maxA = Math.log1p(Math.max(0, ...G.map(g => counts[g.id] || 0))) || 1;
    maxP = Math.log1p(Math.max(0, ...G.map(g => peaks[g.id] || 0))) || 1;
  }
  // 0..1: 60% players online now, 40% recorded peak (both log-scaled so one huge game does not bury the rest)
  const pop = g => 0.6 * Math.log1p(counts[g.id] || 0) / maxA + 0.4 * Math.log1p(peaks[g.id] || 0) / maxP;

  function profile() {
    const w = {}; let tot = 0;
    for (const id in hist) {
      const g = byId.get(id); if (!g) continue;
      for (const t of g.tags) { w[t] = (w[t] || 0) + hist[id].n; tot += hist[id].n; }
    }
    return { w, tot };
  }

  function recommend(pf) {
    return G.map((g, i) => {
      const aff = Math.min(1, g.tags.reduce((s, t) => s + (pf.w[t] || 0), 0) / pf.tot);
      let s = 0.6 * aff + 0.4 * pop(g);
      if (hist[g.id]) s *= 0.4;       // already played: rank lower
      return [g, s - i * 1e-6];       // ties keep the order of games.json
    }).sort((a, b) => b[1] - a[1]).map(x => x[0]);
  }

  function related(g) {
    return G.filter(o => o !== g).map(o => {
      const shared = o.tags.filter(t => g.tags.includes(t)).length;
      const union = new Set([...o.tags, ...g.tags]).size || 1;
      return [o, 0.7 * shared / union + 0.3 * pop(o)];
    }).sort((a, b) => b[1] - a[1]).slice(0, 6).map(x => x[0]);
  }

  function search(q) {
    const terms = q.toLowerCase().split(/\s+/).filter(Boolean);
    const out = [];
    for (const g of G) {
      let total = 0, ok = true;
      for (const w of terms) {
        let s = 0;
        if (g._n.startsWith(w)) s = 100;
        else if (g._n.includes(' ' + w)) s = 70;
        else if (g._n.includes(w)) s = 50;
