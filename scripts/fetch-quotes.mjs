// Holt Kurse und schreibt sie nach quotes.json. Läuft per GitHub-Automatik (kein Browser, keine CORS-Sperre).
// Quellen der Reihe nach: Yahoo Finance, Stooq (beide oft gesperrt), optional Alpha Vantage (Secret ALPHA_KEY, höchstens 1 Abruf pro Tag und Symbol).
// Zusätzlich legt justETF den aktuellen Kurs auf die Tagesreihe. Die Wochenreihe wird bei jedem Lauf aus den Tageskursen abgeleitet.
import fs from 'node:fs';

const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';
const pad = n => String(n).padStart(2, '0');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const clip = s => String(s).replace(/\s+/g, ' ').slice(0, 100);
const MAX_DAILY = 400, MAX_WEEKLY = 110;

/* Montag der Kalenderwoche (ISO) als Schlüssel; Wochen laufen Mo-Fr, Wochenende gehört zur selben Woche. */
const weekKey = d => {
  const t = new Date(d + 'T12:00:00Z');
  t.setUTCDate(t.getUTCDate() - (t.getUTCDay() + 6) % 7);
  return t.toISOString().slice(0, 10);
};
/* Wochenreihe: bestehende Wochen behalten, Wochen die `daily` abdeckt, werden mit dem letzten Tageskurs der Woche
   (Datum = letzter Handelstag, wie bei Alpha Vantage) überschrieben. Die laufende Woche zählt mit. */
function mergeWeekly(base, daily) {
  const m = new Map();
  for (const e of base || []) m.set(weekKey(e.d), e);
  for (const e of daily || []) m.set(weekKey(e.d), { d: e.d, c: e.c }); /* daily ist aufsteigend, der letzte Tag der Woche gewinnt */
  return splitAdjust([...m.values()].sort((a, b) => (a.d < b.d ? -1 : 1))).slice(-MAX_WEEKLY);
}
/* Aktiensplit (z. B. 258 → 10,32 im Feb. 2026, Verhältnis 1:25): ältere Werte durch das ganzzahlige Verhältnis teilen. */
function splitAdjust(list) {
  for (let i = list.length - 1; i > 0; i--) {
    const r = list[i - 1].c / list[i].c, n = Math.round(r);
    if (n >= 3 && Math.abs(r / n - 1) < 0.1) {
      for (let j = 0; j < i; j++) list[j] = { d: list[j].d, c: +(list[j].c / n).toFixed(4) };
    }
  }
  return list;
}
/* Tagesreihe: neue Werte überschreiben gleiche Tage, ältere bleiben erhalten. */
function mergeDaily(base, fresh) {
  const m = new Map();
  for (const e of base || []) m.set(e.d, e);
  for (const e of fresh) m.set(e.d, e);
  return [...m.values()].sort((a, b) => (a.d < b.d ? -1 : 1));
}

/* ---------- Yahoo ---------- */
async function yahooJSON(path) {
  let last;
  for (let round = 0; round < 2; round++) {
    for (const host of ['query1', 'query2']) {
      try {
        const r = await fetch('https://' + host + '.finance.yahoo.com' + path, { headers: { 'User-Agent': UA, Accept: 'application/json' } });
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return await r.json();
      } catch (e) { last = e; }
    }
    await sleep(3000);
  }
  throw last;
}
async function yahooSeries(sym, range, interval) {
  const j = await yahooJSON('/v8/finance/chart/' + encodeURIComponent(sym) + '?range=' + range + '&interval=' + interval + '&includePrePost=false');
  const res = j && j.chart && j.chart.result && j.chart.result[0];
  if (!res) throw new Error((j && j.chart && j.chart.error && j.chart.error.description) || 'Symbol unbekannt');
  const off = (res.meta && res.meta.gmtoffset) || 0, ts = res.timestamp || [];
  const cl = ((res.indicators && res.indicators.quote && res.indicators.quote[0]) || {}).close || [];
  const m = new Map();
  ts.forEach((t, i) => {
    const c = cl[i];
    if (c == null || !isFinite(c)) return;
    const d = new Date((t + off) * 1000);
    m.set(d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate()), +c.toFixed(4));
  });
  return { list: [...m].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([d, c]) => ({ d, c })), meta: res.meta || {} };
}
async function fromYahoo(want) {
  let sym = want.symbol;
  const go = async s => {
    const d = await yahooSeries(s, '1y', '1d'), w = await yahooSeries(s, '2y', '1wk');
    return { name: d.meta.longName || d.meta.shortName || s, currency: d.meta.currency || '', liveTime: (d.meta.regularMarketTime || 0) * 1000, daily: d.list, weekly: w.list };
  };
  try { return await go(sym); }
  catch (e) {
    if (!want.isin || /429/.test(e.message)) throw e;
    const j = await yahooJSON('/v1/finance/search?q=' + encodeURIComponent(want.isin) + '&quotesCount=8&newsCount=0');
    const q = (j.quotes || []).filter(x => x.symbol);
    const alt = (q.find(x => /\.DE$/.test(x.symbol)) || q[0] || {}).symbol;
    if (!alt || alt === sym) throw e;
    console.log('  Alternative per ISIN: ' + alt);
    return await go(alt);
  }
}

/* ---------- Stooq (CSV, ohne Schlüssel) ---------- */
async function stooqSeries(sym, i) {
  const r = await fetch('https://stooq.com/q/d/l/?s=' + encodeURIComponent(sym.toLowerCase()) + '&i=' + i, { headers: { 'User-Agent': UA } });
  const t = await r.text();
  if (!r.ok) throw new Error('HTTP ' + r.status);
  if (!t.startsWith('Date,')) throw new Error('Unerwartete Antwort: ' + clip(t));
  return t.trim().split('\n').slice(1).map(l => { const c = l.split(','); return { d: c[0], c: parseFloat(c[4]) }; }).filter(x => x.d && isFinite(x.c));
}
async function fromStooq(want) {
  const sym = want.stooq || want.symbol;
  const daily = (await stooqSeries(sym, 'd')).slice(-260);
  const weekly = (await stooqSeries(sym, 'w')).slice(-110);
  return { name: want.symbol, currency: want.currency || '', liveTime: 0, daily, weekly };
}

/* ---------- Alpha Vantage (nur mit Secret ALPHA_KEY) ---------- */
async function alphaSeries(sym, fn, extra) {
  const r = await fetch('https://www.alphavantage.co/query?function=' + fn + '&symbol=' + encodeURIComponent(sym) + (extra || '') + '&apikey=' + encodeURIComponent(process.env.ALPHA_KEY));
  const j = await r.json();
  if (j.Note || j.Information) throw new Error('Limit: ' + clip(j.Note || j.Information));
  const s = j['Time Series (Daily)'] || j['Weekly Time Series'];
  if (!s) throw new Error('Keine Daten: ' + clip(JSON.stringify(j)));
  return Object.keys(s).sort().map(d => ({ d, c: parseFloat(s[d]['4. close']) })).filter(x => isFinite(x.c));
}
async function fromAlpha(want) {
  if (!process.env.ALPHA_KEY) throw new Error('kein Secret ALPHA_KEY');
  const sym = want.alpha || want.symbol;
  /* Gratis-Schlüssel: höchstens eine Anfrage pro Sekunde. Pause dazwischen, bei Drosselung einmal wiederholen. */
  const get = async (fn, extra) => {
    try { return await alphaSeries(sym, fn, extra); }
    catch (e) { if (!/spreading|per second/i.test(e.message)) throw e; await sleep(8000); return await alphaSeries(sym, fn, extra); }
  };
  const fresh = await get('TIME_SERIES_DAILY', '&outputsize=compact');
  /* Wochenreihe wird aus den Tageskursen abgeleitet (siehe Ablauf). Die Alpha-Wochenabfrage nur, wenn noch keine Wochenreihe da ist. */
  const old = out.symbols[want.symbol];
  let weekly;
  if (old && old.weekly && old.weekly.length > 31) {
    weekly = old.weekly;
  } else {
    await sleep(2000);
    weekly = (await get('TIME_SERIES_WEEKLY')).slice(-MAX_WEEKLY);
  }
  /* lastClose: letzter echter Schlusskurs (ohne justETF-Punkte), steuert die Lückenprüfung. */
  return { name: want.symbol, currency: want.currency || '', liveTime: 0, daily: mergeDaily(old && old.daily, fresh), weekly, lastClose: fresh[fresh.length - 1].d };
}

/* ---------- justETF: aktueller Kurs (ohne Schlüssel), wird auf die Tagesreihe gelegt ---------- */
async function justEtfQuote(want) {
  if (!want.isin) throw new Error('keine ISIN');
  const r = await fetch('https://www.justetf.com/api/etfs/' + want.isin + '/quote?locale=de&currency=' + (want.currency || 'EUR') + '&isin=' + want.isin,
    { headers: { 'User-Agent': UA, 'Accept-Language': 'de-DE,de;q=0.9' } });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  const j = await r.json();
  const c = j && j.latestQuote && j.latestQuote.raw, d = j && j.latestQuoteDate;
  if (!isFinite(c) || !/^\d{4}-\d{2}-\d{2}$/.test(d || '')) throw new Error('Unerwartete Antwort');
  return { d, c };
}

/* ---------- Ablauf ---------- */
const cfg = JSON.parse(fs.readFileSync('symbols.json', 'utf8'));
let out = { updated: '', symbols: {} };
try { out = JSON.parse(fs.readFileSync('quotes.json', 'utf8')); } catch (e) {}
out.symbols = out.symbols || {};

/* Yahoo und Stooq werden bei jedem Lauf gefragt (liefern den Kurs von heute). Alpha Vantage liefert nur Schlusskurse mit einem Tag Verzug
   und hat ein Tageslimit (25/Tag, der Lauf kommt bis zu 24x am Tag): Es wird nur gefragt, wenn der Verlauf Lücken hat
   (zu kurz oder letzter echter Schlusskurs älter als der vorletzte Handelstag) UND heute noch nicht gefragt wurde (Feld alphaAt).
   justETF-Punkte zählen nicht als Schlusskurs (lastClose bleibt unberührt), blockieren Alpha also nicht dauerhaft. */
const today = () => new Date().toISOString().slice(0, 10);
const prevBusinessDay = () => {
  const x = new Date(); x.setUTCHours(12, 0, 0, 0); x.setUTCDate(x.getUTCDate() - 1);
  while (x.getUTCDay() === 0 || x.getUTCDay() === 6) x.setUTCDate(x.getUTCDate() - 1);
  return x.toISOString().slice(0, 10);
};
const hasGap = d => !(d && d.daily && d.daily.length >= 50 && d.lastClose && d.lastClose >= prevBusinessDay());

const SOURCES = [['Yahoo', fromYahoo], ['Stooq', fromStooq], ['Alpha Vantage', fromAlpha]];
let ok = 0, changed = false;
for (const item of cfg) {
  const want = typeof item === 'string' ? { symbol: item } : item;
  let data = null, alphaTried = false;
  for (const [name, fn] of SOURCES) {
    if (name === 'Alpha Vantage' && process.env.FORCE !== '1') {
      const p = out.symbols[want.symbol];
      if (!hasGap(p)) { console.log(want.symbol + ': Alpha Vantage übersprungen, Verlauf ist vollständig.'); continue; }
      if (p && p.alphaAt === today()) { console.log(want.symbol + ': Alpha Vantage übersprungen, heute schon gefragt.'); continue; }
    }
    if (name === 'Alpha Vantage') alphaTried = true;
    try {
      const d = await fn(want);
      if (d.daily.length < 50 || d.weekly.length < 31) throw new Error('Zu wenige Kursdaten (' + d.daily.length + ' Tage, ' + d.weekly.length + ' Wochen)');
      if (!d.lastClose) d.lastClose = d.daily[d.daily.length - 1].d; /* Yahoo/Stooq: Reihe endet mit dem heutigen bzw. letzten Kurs */
      data = Object.assign(d, { source: name });
      console.log(want.symbol + ': ' + name + ' ok, ' + d.daily.length + ' Tage, ' + d.weekly.length + ' Wochen, letzter Kurs ' + d.daily[d.daily.length - 1].c + ' (' + d.daily[d.daily.length - 1].d + ')');
      break;
    } catch (e) { console.log(want.symbol + ': ' + name + ' fehlgeschlagen: ' + e.message); }
  }
  const prev0 = out.symbols[want.symbol];
  if (!data && prev0 && prev0.daily && prev0.daily.length) data = JSON.parse(JSON.stringify(prev0));
  if (data && prev0 && prev0.alphaAt && !data.alphaAt) data.alphaAt = prev0.alphaAt;
  if (data && alphaTried) data.alphaAt = today(); /* auch bei Fehlschlag: höchstens ein Abruf pro Tag */
  if (data && !/^Yahoo/.test(data.source)) {
    try {
      const q = await justEtfQuote(want), D = data.daily, L = D[D.length - 1];
      if (q.d === L.d) { L.c = q.c; }
      else if (q.d > L.d) { D.push({ d: q.d, c: q.c }); }
      if (q.d >= L.d && !/justETF/.test(data.source)) data.source += ' + justETF';
      data.liveTime = Date.now();
      console.log(want.symbol + ': justETF aktueller Kurs ' + q.c + ' (' + q.d + ')');
    } catch (e) { console.log(want.symbol + ': justETF fehlgeschlagen: ' + e.message); }
  }
  if (data) {
    const prev = out.symbols[want.symbol];
    data.weekly = mergeWeekly(((prev && prev.weekly) || []).concat(data.weekly || []), data.daily);
    data.daily = data.daily.slice(-MAX_DAILY);
    /* Vergleich unabhängig von Feldreihenfolge; liveTime ändert sich bei jedem Lauf und zählt nicht. */
    const sig = a => JSON.stringify(['name', 'currency', 'source', 'alphaAt', 'lastClose', 'daily', 'weekly'].map(k => a[k]));
    const same = prev && sig(prev) === sig(data);
    if (!same) { out.symbols[want.symbol] = data; changed = true; }
    ok++;
  }
}
if (!ok) {
  console.log('::warning::Keine Quelle lieferte Kurse. quotes.json bleibt unverändert.');
  process.exit(0);
}
if (!changed) { console.log('Keine neuen Kurse. quotes.json bleibt unverändert.'); process.exit(0); }
out.updated = new Date().toISOString();
fs.writeFileSync('quotes.json', JSON.stringify(out));
