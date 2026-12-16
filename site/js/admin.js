// =====================================================================
//  PANNELLO ADMIN – FILE PRINCIPALE
//  - Login / logout con email e password (Supabase Auth)
//  - Elenco dei prodotti (ricerca, doppioni, immagini mancanti)
//  - Stato dell'aggiornatore automatico (è andato tutto bene?)
//  Le altre sezioni sono in file separati:
//    admin-form.js         modulo per aggiungere/modificare i prodotti
//    admin-stats.js        statistiche e countdown dei prossimi controlli
//    admin-info.js         "Buono a sapersi"
//    admin-translations.js "Da tradurre"
//    admin-data.js         i dati condivisi da tutte le sezioni
//
//  La sicurezza NON dipende da questi file: anche se qualcuno aprisse
//  questa pagina, Supabase rifiuterebbe le modifiche di chi non è
//  l'admin (vedi le regole in supabase/schema.sql).
// =====================================================================

import { data, loadData, onDataChange } from './admin-data.js';
import { initProductForm, startEdit } from './admin-form.js';
import { initInfo } from './admin-info.js';
import { initStats } from './admin-stats.js';
import { initTranslations } from './admin-translations.js';
import { supabase } from './supabase.js';
import {
  escapeHtml,
  formatDate,
  formatPrice,
  imageIsMissing,
  isCardmarketProduct,
  isTextOnly,
  normalizeText,
  productFingerprint,
  productLink,
  safeUrl,
  shopName,
} from './utils.js';

// Elementi della pagina
const loginSection = document.getElementById('login-section');
const adminSection = document.getElementById('admin-section');
const loginForm = document.getElementById('login-form');
const loginError = document.getElementById('login-error');
const adminEmail = document.getElementById('admin-email');
const logoutButton = document.getElementById('logout-button');
const productRows = document.getElementById('product-rows');
const updaterStatus = document.getElementById('updater-status');
const missingImagesBox = document.getElementById('missing-images');
const duplicatesBox = document.getElementById('duplicates-box');
const adminSearch = document.getElementById('admin-search');

// Cosa mostra l'elenco: 'all' = tutti, 'missing' = senza immagine, 'duplicates' = doppi
let listFilter = 'all';
let searchText = '';
let started = false; // true dopo il primo login (le sezioni si preparano una volta sola)

// =====================================================================
// 1. AUTENTICAZIONE
// =====================================================================

// Supabase ci avvisa ogni volta che lo stato del login cambia
// (pagina appena aperta, login, logout, sessione scaduta).
supabase.auth.onAuthStateChange((_event, session) => {
  // setTimeout: Supabase consiglia di non fare altre richieste
  // "dentro" questo callback, ma subito dopo.
  setTimeout(() => showSection(session), 0);
});

function showSection(session) {
  const loggedIn = Boolean(session);
  loginSection.hidden = loggedIn;
  adminSection.hidden = !loggedIn;
  if (!loggedIn) return;

  adminEmail.textContent = `Accesso come ${session.user.email}`;
  if (!started) {
    started = true;
    initProductForm();
    initInfo();
    initTranslations();
    initStats();
  }
  reload();
}

/** Riscarica tutti i dati; se qualcosa va storto lo scrive nell'elenco. */
async function reload() {
  try {
    await loadData();
  } catch (error) {
    productRows.innerHTML = `<tr><td colspan="6" class="error">${escapeHtml(error.message)}</td></tr>`;
  }
}

loginForm.addEventListener('submit', async (event) => {
  event.preventDefault(); // evita il ricaricamento della pagina
  loginError.textContent = '';

  const formData = new FormData(loginForm);
  const { error } = await supabase.auth.signInWithPassword({
    email: formData.get('email'),
    password: formData.get('password'),
  });

  if (error) loginError.textContent = 'Email o password non corretti.';
  else loginForm.reset();
});

logoutButton.addEventListener('click', () => supabase.auth.signOut());

// Ogni volta che i dati vengono riscaricati, ridisegniamo elenco e stato
onDataChange(() => {
  renderProducts();
  updaterStatus.innerHTML = data.runsError
    ? `<p class="error">Impossibile leggere lo stato: ${escapeHtml(data.runsError.message)}</p>`
    : renderUpdaterStatus(data.runs.slice(0, 10));
});

// =====================================================================
// 2. ELENCO PRODOTTI
// =====================================================================

adminSearch.addEventListener('input', () => {
  searchText = normalizeText(adminSearch.value);
  renderProducts();
});

/** I gruppi di prodotti doppi: es. [[prodottoA, copiaDiA], [prodottoB, copiaDiB]]. */
function duplicateGroups() {
  const groups = new Map();
  for (const product of data.products) {
    const fingerprint = productFingerprint(product);
    if (!fingerprint) continue;
    if (!groups.has(fingerprint)) groups.set(fingerprint, []);
    groups.get(fingerprint).push(product);
  }
  return [...groups.values()].filter((group) => group.length > 1);
}

/** true se il prodotto corrisponde alla ricerca (nome, tag, negozio, nota). */
function matchesSearch(product) {
  if (!searchText) return true;
  const searchable = normalizeText([product.title, product.url, product.note, shopName(product), ...product.tags].join(' '));
  return searchText.split(' ').every((word) => searchable.includes(word));
}

/** Disegna l'elenco dei prodotti e gli avvisi in cima (doppi, immagini mancanti). */
function renderProducts() {
  const missing = data.products.filter(imageIsMissing);
  const duplicates = duplicateGroups();
  const duplicateIds = new Set(duplicates.flat().map((p) => p.id));

  // Se un filtro non ha più niente da mostrare, si torna a "tutti"
  if (listFilter === 'missing' && missing.length === 0) listFilter = 'all';
  if (listFilter === 'duplicates' && duplicates.length === 0) listFilter = 'all';

  // Avviso dei prodotti doppi
  duplicatesBox.hidden = duplicates.length === 0;
  duplicatesBox.innerHTML = `
    ⚠️ <strong>${duplicates.length === 1 ? '1 prodotto è' : `${duplicates.length} prodotti sono`} nella lista più di una volta:</strong>
    ${duplicates.map((group) => `«${escapeHtml(group[0].title || group[0].url)}» (${group.length} volte)`).join(', ')}.
    Elimina le copie che non servono.
    <button type="button" class="button button-secondary button-small" data-filter="duplicates">
      ${listFilter === 'duplicates' ? 'Mostra tutti' : 'Mostra solo questi'}
    </button>`;

  // Avviso dei prodotti senza immagine
  missingImagesBox.hidden = missing.length === 0;
  missingImagesBox.innerHTML = `
    🖼️ <strong>${missing.length === 1 ? '1 prodotto è' : `${missing.length} prodotti sono`} senza immagine.</strong>
    Aggiungila con "Modifica" → "Link immagine".
    <button type="button" class="button button-secondary button-small" data-filter="missing">
      ${listFilter === 'missing' ? 'Mostra tutti' : 'Mostra solo questi'}
    </button>`;

  let visible = data.products;
  if (listFilter === 'missing') visible = missing;
  if (listFilter === 'duplicates') visible = data.products.filter((p) => duplicateIds.has(p.id));
  visible = visible.filter(matchesSearch);

  productRows.innerHTML =
    visible.map((product) => productRow(product, duplicateIds.has(product.id))).join('') ||
    '<tr><td colspan="6" class="muted">Nessun prodotto trovato.</td></tr>';
}

// Pulsanti "Mostra solo questi" / "Mostra tutti" degli avvisi
for (const box of [missingImagesBox, duplicatesBox]) {
  box.addEventListener('click', (event) => {
    const button = event.target.closest('button[data-filter]');
    if (!button) return;
    listFilter = listFilter === button.dataset.filter ? 'all' : button.dataset.filter;
    renderProducts();
  });
}

function productRow(product, isDuplicate) {
  const image = safeUrl(product.image_url);
  const missingImage = imageIsMissing(product);
  const textOnly = isTextOnly(product);
  const title = product.title || (product.source === 'amazon' ? '(titolo in arrivo da Amazon)' : '(senza titolo)');
  const shop = textOnly ? 'Idea solo testo' : shopName(product) || 'Altro negozio';
  const link = productLink(product);

  let status = '⏳ Da verificare';
  if (product.is_available === true) status = '✅ Disponibile';
  if (product.is_available === false) status = '❌ Non disponibile';
  // Le carte Cardmarket non hanno una disponibilità: c'è solo il prezzo indicativo
  if (isCardmarketProduct(product)) status = product.last_checked_at ? '🃏 Carta' : '⏳ In attesa dei dati';
  if (textOnly) status = '💡 Idea';

  const details = [product.availability_message, product.last_checked_at && `controllato ${formatDate(product.last_checked_at)}`]
    .filter(Boolean)
    .join(' · ');

  const notes = [
    missingImage && '<div class="missing-image-note">Immagine mancante: aggiungila con "Modifica"</div>',
    isDuplicate && '<div class="missing-image-note">Doppione: questo prodotto è nella lista più di una volta</div>',
  ].filter(Boolean);

  return `
    <tr class="${missingImage || isDuplicate ? 'row-missing-image' : ''}">
      <td>${image ? `<img class="thumb" src="${escapeHtml(image)}" alt="">` : missingImage ? '<div class="thumb-missing">🖼️</div>' : ''}</td>
      <td>
        ${link ? `<a href="${escapeHtml(link)}" target="_blank" rel="noopener">${escapeHtml(title)}</a>` : escapeHtml(title)}
        <div class="muted">${escapeHtml(shop)}</div>
        ${notes.join('')}
      </td>
      <td>${escapeHtml(formatPrice(product.price, product.currency))}</td>
      <td>${status}<div class="muted">${escapeHtml(details)}</div></td>
      <td>${product.tags.map((t) => `<span class="tag">#${escapeHtml(t)}</span>`).join(' ')}</td>
      <td class="actions">
        <button type="button" class="button button-small" data-action="edit" data-id="${product.id}">Modifica</button>
        <button type="button" class="button button-small button-danger" data-action="delete" data-id="${product.id}">Elimina</button>
      </td>
    </tr>`;
}

// Un solo "ascoltatore" per tutti i pulsanti della tabella (event delegation)
productRows.addEventListener('click', async (event) => {
  const button = event.target.closest('button[data-action]');
  if (!button) return;

  const product = data.products.find((p) => String(p.id) === button.dataset.id);
  if (!product) return;

  if (button.dataset.action === 'edit') {
    startEdit(product);
  }

  if (button.dataset.action === 'delete') {
    const name = product.title || product.url;
    if (!confirm(`Eliminare "${name}" dalla lista?`)) return;

    const { error } = await supabase.from('products').delete().eq('id', product.id);
    if (error) alert(`Errore: ${error.message}`);
    reload();
  }
});

// =====================================================================
// 3. STATO DEGLI AGGIORNAMENTI
//    L'aggiornatore (GitHub Actions) scrive l'esito di ogni esecuzione
//    nella tabella "updater_runs". Qui mostriamo l'ultimo esito e lo storico.
// =====================================================================

// L'aggiornatore gira ogni 3 ore: se l'ultima esecuzione è più vecchia di
// così, probabilmente non sta girando affatto (es. GitHub ha sospeso i job
// programmati). In quel caso Telegram non può avvisarti: lo vedi solo qui.
const MAX_HOURS_WITHOUT_RUNS = 6;

// I nomi leggibili degli avvisi Telegram (le chiavi sono in updater/update.js, sendAlerts)
const ALERT_NAMES = {
  errori: 'errori',
  'amazon-fermo': 'Amazon non si legge',
  cap: 'CAP italiano non impostato',
};

// Come mostrare i tre esiti possibili
const RUN_STATUS = {
  ok: { icon: '✅', label: 'Tutto ok', css: 'status-ok' },
  avvisi: { icon: '⚠️', label: 'Completato con avvisi', css: 'status-warn' },
  errore: { icon: '❌', label: 'Errore', css: 'status-ko' },
};

function renderUpdaterStatus(runs) {
  if (runs.length === 0) {
    return `<p class="muted">L'aggiornatore non è ancora mai partito.
      Avvialo da GitHub: tab <b>Actions</b> → <b>Aggiorna prodotti</b> → <b>Run workflow</b>.</p>`;
  }

  const last = runs[0];
  const hoursAgo = (Date.now() - new Date(last.finished_at)) / (60 * 60 * 1000);

  // Riquadro principale: l'esito dell'ultima esecuzione
  let banner;
  if (hoursAgo > MAX_HOURS_WITHOUT_RUNS) {
    banner = statusBanner(
      'status-ko',
      `⏰ L'aggiornatore non gira da ${Math.floor(hoursAgo)} ore`,
      'Controlla il tab Actions su GitHub: i job programmati potrebbero essere stati sospesi.',
    );
  } else {
    const s = RUN_STATUS[last.status];
    banner = statusBanner(s.css, `${s.icon} ${s.label}`, `Ultimo aggiornamento: ${formatDate(last.finished_at)}`);
  }

  // Elenco dei problemi dell'ultima esecuzione (prima gli errori, poi gli avvisi)
  const problems = [
    ...last.errors.map((text) => `<li class="error">${escapeHtml(text)}</li>`),
    ...last.warnings.map((text) => `<li>${escapeHtml(text)}</li>`),
  ];

  const lastAmazon = last.last_amazon_success_at
    ? `<p class="muted">Ultima lettura riuscita da Amazon: ${escapeHtml(formatDate(last.last_amazon_success_at))}</p>`
    : '';

  // Gli avvisi Telegram ancora aperti (vedi sendAlerts in updater/update.js).
  // Le righe salvate prima dell'elenco open_alerts hanno solo alert_open.
  const openAlerts = (last.open_alerts ?? []).map((key) => ALERT_NAMES[key] ?? key);
  let alert = '';
  if (openAlerts.length > 0) {
    alert = `<p class="muted">📨 Avvisi inviati su Telegram, non ancora risolti: ${escapeHtml(openAlerts.join(', '))}. Riceverai un messaggio per ognuno quando sarà risolto.</p>`;
  } else if (last.alert_open) {
    alert = '<p class="muted">📨 Ti è stato inviato un avviso su Telegram. Riceverai un messaggio quando il problema sarà risolto.</p>';
  }

  // Tabelle nuove non ancora create (SQL da eseguire in Supabase)
  const missingTables = data.missingTables.length
    ? `<p class="error">Mancano delle tabelle nel database (${escapeHtml(data.missingTables.join(', '))}): esegui l'SQL dell'ultimo aggiornamento in Supabase.</p>`
    : '';

  return `
    ${banner}
    ${missingTables}
    <p>${escapeHtml(last.summary)}</p>
    ${problems.length > 0 ? `<ul class="run-problems">${problems.join('')}</ul>` : ''}
    ${lastAmazon}
    ${alert}
    <details class="run-history">
      <summary>Ultimi ${runs.length} aggiornamenti</summary>
      <table class="admin-table">
        ${runs.map(runRow).join('')}
      </table>
    </details>`;
}

function statusBanner(css, title, subtitle) {
  return `
    <div class="status-banner ${css}">
      <strong>${escapeHtml(title)}</strong>
      <div>${escapeHtml(subtitle)}</div>
    </div>`;
}

/** Una riga della tabella dello storico. */
function runRow(run) {
  const s = RUN_STATUS[run.status];
  return `
    <tr>
      <td>${escapeHtml(formatDate(run.finished_at))}</td>
      <td title="${escapeHtml(s.label)}">${s.icon}</td>
      <td>${escapeHtml(run.summary)}</td>
    </tr>`;
}
