/* CLOUDREAD - local leaderboard. Lives in localStorage, so it works with no network at all. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.CloudBoard = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var KEY = 'cloudread.board.v1';
  var MAX = 500;                       // entries kept; beyond that the lowest scores are dropped

  function dayKey(d) {
    d = d || new Date();
    function p(n) { return (n < 10 ? '0' : '') + n; }
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
  }
  function cleanName(s) {
    s = String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5);
    return s || 'FAN';
  }
  function load(store) {
    try {
      var raw = store.getItem(KEY);
      var arr = raw ? JSON.parse(raw) : [];
      return Array.isArray(arr) ? arr.filter(function (e) { return e && typeof e.score === 'number'; }) : [];
    } catch (e) { return []; }
  }
  function save(store, arr) {
    try { store.setItem(KEY, JSON.stringify(arr)); return true; } catch (e) { return false; }
  }
  // Adds one result and returns the stored entry (with its id).
  function add(store, entry, now) {
    now = now || new Date();
    var arr = load(store);
    var e = { id: now.getTime() + '-' + Math.floor(Math.random() * 1e6), name: cleanName(entry.name),
              score: Math.max(0, Math.round(entry.score)), rank: String(entry.rank || ''),
              hits: entry.hits | 0, total: entry.total | 0, day: dayKey(now), ts: now.getTime() };
    arr.push(e);
    if (arr.length > MAX) {               // drop the lowest scores, never the one just added
      arr.sort(function (a, b) { return (b === e) - (a === e) || b.score - a.score || a.ts - b.ts; });
      arr = arr.slice(0, MAX);
    }
    save(store, arr);
    return e;
  }
  // opts.day: only that day's entries. Ties: the earlier score stays on top.
  function top(store, n, opts) {
    var arr = load(store);
    if (opts && opts.day) arr = arr.filter(function (e) { return e.day === opts.day; });
    arr.sort(function (a, b) { return b.score - a.score || a.ts - b.ts; });
    return arr.slice(0, n);
  }
  function placeOf(store, id, opts) {
    var arr = top(store, MAX, opts);
    for (var i = 0; i < arr.length; i++) if (arr[i].id === id) return i + 1;
    return 0;
  }
  function clear(store) { try { store.removeItem(KEY); } catch (e) {} }
  function toCsv(store) {
    var rows = ['day,time,name,score,rank,hits,total'];
    top(store, MAX).forEach(function (e) {
      rows.push([e.day, new Date(e.ts).toISOString(), e.name, e.score, '"' + e.rank + '"', e.hits, e.total].join(','));
    });
    return rows.join('\n');
  }
  return { KEY: KEY, MAX: MAX, dayKey: dayKey, cleanName: cleanName, load: load, add: add, top: top,
           placeOf: placeOf, clear: clear, toCsv: toCsv };
});
