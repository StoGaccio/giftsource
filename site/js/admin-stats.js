// =====================================================================
//  PANNELLO ADMIN – STATISTICHE E PROSSIMI CONTROLLI
//  1. Countdown fino al prossimo controllo, negozio per negozio
//  2. Statistiche della lista: numeri principali ed elenchi con barre
//  Tutto è calcolato dai dati già scaricati (admin-data.js).
// =====================================================================

import { data, onDataChange } from './admin-data.js';
import { escapeHtml, formatPrice, isCardmarketProduct, isTextOnly, shopName, titleCase, toEuro } from './utils.js';

const countdownBox = document.getElementById('countdown');
const statsBox = document.getElementById('stats');

/** Da chiamare una volta, all'apertura del pannello. */
export function initStats() {
  onDataChange(() => {
    renderCountdown();
    renderStats();
  });
  // Il countdown si aggiorna ogni secondo
  setInterval(updateCountdownTimes, 1000);
}

// =====================================================================
// 1. COUNTDOWN DEI PROSSIMI CONTROLLI
// =====================================================================

// Ogni quante ore parte l'aggiornatore: deve corrispondere al "cron"
// di .github/workflows/update-products.yml ("0 */3 * * *" = ogni 3 ore, all'ora esatta, orario UTC)
const RUN_EVERY_HOURS = 3;
// Le carte Cardmarket si aggiornano al massimo ogni 20 ore (CARD_REFRESH_HOURS in updater/update.js)
const CARD_REFRESH_HOURS = 20;
const HOUR = 60 * 60 * 1000;

/** Il prossimo orario programmato dopo `time` (es. 15:00 UTC se ora sono le 13:20 UTC). */
function nextScheduledRun(time) {
  const next = new Date(time);
  next.setUTCMinutes(0, 0, 0);
  next.setUTCHours((Math.floor(next.getUTCHours() / RUN_EVERY_HOURS) + 1) * RUN_EVERY_HOURS); // oltre le 24 passa al giorno dopo da solo
  return next;
}

/** Il primo orario programmato uguale o successivo a `time`. */
function firstRunFrom(time) {
  const t = new Date(time);
  const exact = t.getUTCMinutes() === 0 && t.getUTCSeconds() === 0 && t.getUTCHours() % RUN_EVERY_HOURS === 0;
  return exact ? t : nextScheduledRun(t);
}

/**
 * Le righe del countdown: una per ogni negozio presente nella lista.
 * Ognuna ha il nome, quanti prodotti e quando sarà il prossimo controllo.
 */
function countdownRows() {
  const now = new Date();
  const nextRun = nextScheduledRun(now);
  const groups = [
    { label: 'Amazon', what: 'prezzo e disponibilità', test: (p) => p.source === 'amazon' },
    { label: 'eBay', what: 'dati dalle API di eBay', test: (p) => p.shop_name === 'eBay' },
    { label: 'AliExpress', what: 'titolo e immagine', test: (p) => p.shop_name === 'AliExpress' },
    { label: 'Cardmarket', what: 'prezzo e immagine delle carte', test: isCardmarketProduct, cards: true },
    {
      // Etsy compreso: si gestisce a mano, l'aggiornatore controlla solo il link
      label: 'Altri negozi',
      what: 'controllo del link',
      test: (p) => p.source === 'external' && !isTextOnly(p) && !['eBay', 'AliExpress', 'Cardmarket'].includes(p.shop_name),
    },
  ];

  const rows = [];
  for (const group of groups) {
    const products = data.products.filter(group.test);
    if (products.length === 0) continue;

    let when = nextRun;
    let detail = '';
    if (group.cards) {
      // Ogni carta si aggiorna 20 ore dopo il suo ultimo controllo
      const dueTimes = products.map((p) => (p.last_checked_at ? new Date(p.last_checked_at).getTime() + CARD_REFRESH_HOURS * HOUR : 0));
      const earliest = Math.min(...dueTimes);
      const dueNow = dueTimes.filter((time) => time <= nextRun.getTime()).length;
      when = earliest <= now.getTime() ? nextRun : firstRunFrom(new Date(earliest));
      detail = dueNow > 0 ? `${dueNow} carte al prossimo giro` : 'la prima carta da aggiornare';
    }
    rows.push({ label: group.label, count: products.length, what: group.what, when, detail });
  }
  return rows;
}

function renderCountdown() {
  const rows = countdownRows();
  if (rows.length === 0) {
    countdownBox.innerHTML = '<p class="muted">Nessun prodotto da controllare.</p>';
    return;
  }

  countdownBox.innerHTML = `
    <table class="admin-table countdown-table">
      ${rows
        .map(
          (row) => `
        <tr>
          <td><strong>${escapeHtml(row.label)}</strong> <span class="muted">(${row.count})</span>
            <div class="muted">${escapeHtml(row.what)}${row.detail ? ` · ${escapeHtml(row.detail)}` : ''}</div></td>
          <td class="countdown-time" data-when="${row.when.toISOString()}"></td>
        </tr>`,
        )
        .join('')}
    </table>
    <p class="muted">Gli orari sono quelli programmati: GitHub a volte fa partire l'aggiornamento con qualche minuto di ritardo.</p>`;
  updateCountdownTimes();
}

/** Aggiorna solo i tempi (ogni secondo), senza ridisegnare la tabella. */
function updateCountdownTimes() {
  const now = Date.now();
  const lastRunStart = data.runs[0] ? new Date(data.runs[0].started_at).getTime() : 0;

  for (const cell of countdownBox.querySelectorAll('[data-when]')) {
    const when = new Date(cell.dataset.when);
    const remaining = when.getTime() - now;
    const time = when.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });

    if (remaining > 0) {
      cell.innerHTML = `<strong>tra ${formatDuration(remaining)}</strong><div class="muted">alle ${time}</div>`;
    } else if (lastRunStart < when.getTime()) {
      // L'orario è passato ma l'aggiornamento non è ancora partito
      cell.innerHTML = `<strong>in partenza…</strong><div class="muted">programmato alle ${time}</div>`;
    } else {
      // È già partito: il prossimo è tra 3 ore (si aggiorna ricaricando i dati)
      cell.innerHTML = '<strong>appena controllato</strong><div class="muted">ricarica la pagina per il prossimo orario</div>';
    }
  }
}

/** 4 523 000 millisecondi -> "1 h 15 min 23 s". */
function formatDuration(ms) {
  const totalSeconds = Math.floor(ms / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  return [hours > 0 && `${hours} h`, (hours > 0 || minutes > 0) && `${minutes} min`, `${seconds} s`].filter(Boolean).join(' ');
}

// =====================================================================
// 2. STATISTICHE
// =====================================================================

const euro = (value) => formatPrice(value, 'EUR');

function renderStats() {
  const products = data.products;
  if (products.length === 0) {
    statsBox.innerHTML = '<p class="muted">La lista è vuota.</p>';
    return;
  }

  // Prezzo in euro di ogni prodotto (convertito se è in un'altra valuta).
  // I prezzi a 0 non contano: di solito sono prezzi non ancora inseriti.
  const priced = products
    .map((p) => ({ product: p, value: toEuro(p.price, p.currency, data.rates) }))
    .filter((item) => item.value !== null && item.value > 0);
  const values = priced.map((item) => item.value).sort((a, b) => a - b);
  const total = values.reduce((sum, value) => sum + value, 0);
  const median = values.length ? (values.length % 2 ? values[(values.length - 1) / 2] : (values[values.length / 2 - 1] + values[values.length / 2]) / 2) : null;
  const cheapest = priced.reduce((a, b) => (b.value < a.value ? b : a), priced[0]);
  const priciest = priced.reduce((a, b) => (b.value > a.value ? b : a), priced[0]);

  const available = products.filter((p) => p.is_available === true).length;
  const unavailable = products.filter((p) => p.is_available === false).length;
  const thisMonth = products.filter((p) => new Date(p.created_at) > new Date(Date.now() - 30 * 24 * HOUR)).length;

  // --- Numeri principali (riquadri in alto) ---
  const tiles = [
    { label: 'Prodotti nella lista', value: products.length, note: `${thisMonth} aggiunti negli ultimi 30 giorni` },
    { label: 'Valore totale', value: euro(total), note: `${products.length - priced.length} prodotti senza prezzo` },
    { label: 'Prezzo medio', value: values.length ? euro(total / values.length) : '–', note: median !== null ? `metà dei prodotti costa meno di ${euro(median)}` : '' },
    { label: 'Disponibili', value: `${available} su ${products.length}`, note: `${unavailable} non disponibili` },
  ];
  const amazonRate = amazonReadRate();
  if (amazonRate) tiles.push({ label: 'Letture Amazon riuscite', value: `${amazonRate.percent}%`, note: `negli ultimi ${amazonRate.runs} aggiornamenti` });

  // --- Elenchi con barre ---
  const byShop = countBy(products, (p) => (isTextOnly(p) ? 'Idee solo testo' : shopName(p) || 'Altro negozio'));
  const byTag = countBy(products.flatMap((p) => p.tags.map((tag) => ({ tag }))), (item) => titleCase(item.tag));
  const bands = [
    ['Meno di 20 €', 0, 20],
    ['20 – 50 €', 20, 50],
    ['50 – 100 €', 50, 100],
    ['100 – 200 €', 100, 200],
    ['Più di 200 €', 200, Infinity],
  ].map(([label, min, max]) => [label, values.filter((v) => v >= min && v < max).length]);

  statsBox.innerHTML = `
    <div class="stat-tiles">
      ${tiles
        .map(
          (tile) => `
        <div class="stat-tile">
          <div class="stat-label">${escapeHtml(tile.label)}</div>
          <div class="stat-value">${escapeHtml(String(tile.value))}</div>
          ${tile.note ? `<div class="muted">${escapeHtml(tile.note)}</div>` : ''}
        </div>`,
        )
        .join('')}
    </div>

    ${cheapest ? `
    <p class="stat-extremes">
      <span>💸 Il più caro: <strong>${escapeHtml(shorten(priciest.product.title))}</strong> (${escapeHtml(euro(priciest.value))})</span>
      <span>🪙 Il più economico: <strong>${escapeHtml(shorten(cheapest.product.title))}</strong> (${escapeHtml(euro(cheapest.value))})</span>
    </p>` : ''}

    <div class="stat-lists">
      ${barList('Prodotti per negozio', topWithOther(byShop, 6))}
      ${barList('Tag più usati', byTag.slice(0, 8))}
      ${barList('Fasce di prezzo', bands, true)}
    </div>`;
}

/**
 * Le letture Amazon riuscite negli ultimi aggiornamenti, in percentuale.
 * Si ricavano dal riassunto, es. "Amazon: letti 10 su 11 (…)".
 */
function amazonReadRate() {
  let read = 0;
  let total = 0;
  let runs = 0;
  for (const run of data.runs) {
    const match = run.summary?.match(/Amazon: letti (\d+) su (\d+)/);
    if (!match) continue;
    read += Number(match[1]);
    total += Number(match[2]);
    runs++;
  }
  return total > 0 ? { percent: Math.round((read / total) * 100), runs } : null;
}

/** Conta gli elementi per gruppo: [['Amazon', 109], ['Dropdeath', 3], …], dal più numeroso. */
function countBy(items, groupOf) {
  const counts = new Map();
  for (const item of items) {
    const key = groupOf(item);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'it'));
}

/** Le prime `n` voci, e le altre sommate in "Altri". */
function topWithOther(entries, n) {
  if (entries.length <= n) return entries;
  const others = entries.slice(n - 1).reduce((sum, [, count]) => sum + count, 0);
  return [...entries.slice(0, n - 1), [`Altri (${entries.length - n + 1})`, others]];
}

/**
 * Un elenco con barre: nome, barra, numero su ogni riga.
 * Le barre sono proporzionali al valore più grande dell'elenco.
 * `keepOrder` = non riordinare (per le fasce di prezzo, che hanno un ordine naturale).
 */
function barList(title, entries, keepOrder = false) {
  const rows = keepOrder ? entries : [...entries].sort((a, b) => b[1] - a[1]);
  const max = Math.max(1, ...rows.map(([, count]) => count));
  const total = rows.reduce((sum, [, count]) => sum + count, 0);
  return `
    <div class="bar-list">
      <h3>${escapeHtml(title)}</h3>
      ${rows
        .map(([label, count]) => {
          const percent = total ? Math.round((count / total) * 100) : 0;
          return `
        <div class="bar-row" title="${escapeHtml(`${label}: ${count} (${percent}%)`)}">
          <span class="bar-label">${escapeHtml(label)}</span>
          <span class="bar-track"><span class="bar-fill" style="width: ${(count / max) * 100}%"></span></span>
          <span class="bar-value">${count}</span>
        </div>`;
        })
        .join('')}
    </div>`;
}

/** Accorcia i titoli lunghissimi (quelli di Amazon!) per le statistiche. */
function shorten(text, max = 60) {
  const value = String(text ?? '(senza titolo)');
  return value.length > max ? `${value.slice(0, max - 1)}…` : value;
}
