// =====================================================================
//  PANNELLO ADMIN
//  - Login / logout con email e password (Supabase Auth)
//  - Aggiunta, modifica ed eliminazione dei prodotti
//  - Aggiunta di molte carte Cardmarket in una volta sola
//  - Stato dell'aggiornatore automatico (è andato tutto bene?)
//
//  La sicurezza NON dipende da questo file: anche se qualcuno aprisse
//  questa pagina, Supabase rifiuterebbe le modifiche di chi non è
//  l'admin (vedi le regole in supabase/schema.sql).
// =====================================================================

import { supabase } from './supabase.js';
import {
  CARD_GAMES,
  escapeHtml,
  extractAsin,
  formatDate,
  formatPrice,
  isAmazonUrl,
  isCardmarketProduct,
  isCardmarketUrl,
  parseCardmarketUrl,
  parseTags,
  productLink,
  safeUrl,
} from './utils.js';

// Elementi della pagina
const loginSection = document.getElementById('login-section');
const adminSection = document.getElementById('admin-section');
const loginForm = document.getElementById('login-form');
const loginError = document.getElementById('login-error');
const adminEmail = document.getElementById('admin-email');
const logoutButton = document.getElementById('logout-button');
const productForm = document.getElementById('product-form');
const formTitle = document.getElementById('form-title');
const formMessage = document.getElementById('form-message');
const sourceHint = document.getElementById('source-hint');
const cancelEditButton = document.getElementById('cancel-edit');
const productRows = document.getElementById('product-rows');
const updaterStatus = document.getElementById('updater-status');
const bulkForm = document.getElementById('bulk-form');
const bulkMessage = document.getElementById('bulk-message');
const missingImagesBox = document.getElementById('missing-images');

// Prodotti caricati (servono per riempire il modulo quando si preme "Modifica")
let products = [];
// true = nell'elenco si vedono solo i prodotti senza immagine
let showOnlyMissingImages = false;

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

  if (loggedIn) {
    adminEmail.textContent = `Accesso come ${session.user.email}`;
    loadUpdaterStatus();
    loadProducts();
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

// =====================================================================
// 2. MODULO PRODOTTO
// =====================================================================

// Quando cambia il negozio scelto, mostra/nasconde i campi giusti
productForm.addEventListener('change', (event) => {
  if (event.target.name === 'source') updateFormForSource();
});

// Quando incolli un link, sceglie da solo il negozio giusto.
// Per Cardmarket scrive anche il titolo, ricavandolo dal link.
productForm.elements.url.addEventListener('input', () => {
  const f = productForm.elements;
  const url = f.url.value.trim();
  if (!url) return;

  if (isAmazonUrl(url)) f.source.value = 'amazon';
  else if (isCardmarketUrl(url)) {
    f.source.value = 'cardmarket';
    const card = parseCardmarketUrl(url);
    if (card && !f.title.value.trim()) f.title.value = card.title;
  } else f.source.value = 'external';

  updateFormForSource();
});

// Mostra i campi giusti e la spiegazione adatta al negozio scelto
function updateFormForSource() {
  const source = productForm.elements.source.value;
  // Le classi sul <form> decidono quali campi mostrare (vedi style.css)
  productForm.classList.toggle('is-amazon', source === 'amazon');
  productForm.classList.toggle('is-cardmarket', source === 'cardmarket');

  if (source === 'amazon') {
    sourceHint.textContent =
      'Prezzo, disponibilità, titolo e immagine verranno letti dalla pagina Amazon al prossimo aggiornamento automatico (entro 3 ore).';
  } else if (source === 'cardmarket') {
    sourceHint.textContent = cardmarketHint(productForm.elements.url.value.trim());
  } else {
    sourceHint.textContent = "Per gli altri negozi inserisci tu i dati: l'aggiornatore controllerà solo che il link funzioni.";
  }
}
updateFormForSource();

/** La spiegazione per un link Cardmarket: cosa arriverà da solo e cosa va inserito a mano. */
function cardmarketHint(url) {
  const card = parseCardmarketUrl(url);
  const game = card?.isSingle ? CARD_GAMES[card.game] : null;

  if (!card) return 'Incolla il link della carta da Cardmarket: il titolo verrà ricavato dal link.';
  if (!game) {
    return card.isSingle
      ? `Il gioco "${card.game}" non è supportato: inserisci tu prezzo e immagine.`
      : 'Non è una carta singola: inserisci tu prezzo e immagine.';
  }
  if (!game.price) {
    return `${game.label}: l'immagine arriverà da ${game.database} al prossimo aggiornamento. Il prezzo inseriscilo tu.`;
  }
  return `${game.label}: immagine e prezzo arriveranno da ${game.database} al prossimo aggiornamento, e il prezzo verrà aggiornato ogni giorno.`;
}

productForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  showFormMessage('Salvataggio…');

  const f = productForm.elements;
  const id = f.id.value;
  const url = f.url.value.trim();
  // Nel database Cardmarket è un "altro negozio" con il nome "Cardmarket":
  // la scelta "Cardmarket" esiste solo nel modulo, per comodità.
  const isCardmarket = f.source.value === 'cardmarket';
  const source = isCardmarket ? 'external' : f.source.value;

  if (f.source.value === 'amazon' && !isAmazonUrl(url)) {
    showFormMessage('Questo non sembra un link Amazon: scegli "Altro negozio".', true);
    return;
  }
  if (isCardmarket && !isCardmarketUrl(url)) {
    showFormMessage('Questo non sembra un link Cardmarket: scegli "Altro negozio".', true);
    return;
  }

  const previous = products.find((p) => String(p.id) === id);
  // Prodotto nuovo, link cambiato o negozio cambiato: va ricontrollato da zero
  const needsRecheck = !previous || previous.url !== url || previous.source !== source;

  // L'ASIN si ricava dal link. Per i link brevi (amzn.eu…) non è nel link:
  // lo ricava l'aggiornatore, quindi se il link non è cambiato teniamo quello già salvato.
  let asin = null;
  if (source === 'amazon') asin = needsRecheck ? extractAsin(url) : previous.asin ?? extractAsin(url);

  // I dati da salvare. I nomi corrispondono alle colonne della tabella.
  const row = {
    source,
    url,
    asin,
    title: f.title.value.trim() || null,
    image_url: f.image_url.value.trim() || null,
    tags: parseTags(f.tags.value),
    note: f.note.value.trim() || null,
  };

  if (source === 'external') {
    row.shop_name = isCardmarket ? 'Cardmarket' : f.shop_name.value.trim() || null;
    row.price = f.price.value === '' ? null : Number(f.price.value);
  } else {
    row.shop_name = null;
  }

  // Se va ricontrollato, azzeriamo la disponibilità
  if (needsRecheck) {
    row.is_available = null;
    row.availability_message = null;
    row.last_checked_at = null;
    if (source === 'amazon') row.price = null;
  }

  // id presente = modifica, id vuoto = nuovo prodotto
  const { error } = id
    ? await supabase.from('products').update(row).eq('id', id)
    : await supabase.from('products').insert(row);

  if (error) {
    console.error(error);
    showFormMessage(`Errore: ${error.message}`, true);
    return;
  }

  resetForm();
  showFormMessage(id ? 'Prodotto aggiornato ✔' : 'Prodotto aggiunto ✔');
  loadProducts();
});

cancelEditButton.addEventListener('click', resetForm);

/** Riempie il modulo con i dati di un prodotto esistente. */
function startEdit(product) {
  const f = productForm.elements;
  f.id.value = product.id;
  f.source.value = isCardmarketProduct(product) ? 'cardmarket' : product.source;
  f.url.value = product.url;
  f.shop_name.value = product.shop_name ?? '';
  f.price.value = product.source === 'external' ? product.price ?? '' : '';
  f.title.value = product.title ?? '';
  f.image_url.value = product.image_url ?? '';
  f.tags.value = product.tags.join(', ');
  f.note.value = product.note ?? '';

  updateFormForSource();
  formTitle.textContent = 'Modifica prodotto';
  cancelEditButton.hidden = false;
  productForm.scrollIntoView({ behavior: 'smooth' });
}

function resetForm() {
  productForm.reset();
  productForm.elements.id.value = '';
  updateFormForSource();
  formTitle.textContent = 'Aggiungi prodotto';
  cancelEditButton.hidden = true;
  showFormMessage('');
}

function showFormMessage(text, isError = false) {
  formMessage.textContent = text;
  formMessage.classList.toggle('error', isError);
}

// =====================================================================
// 2b. AGGIUNTA DI PIÙ CARTE CARDMARKET
//     Un link per riga: per ognuno si crea una carta con il titolo
//     ricavato dal link. Immagine e prezzo arrivano con l'aggiornatore.
// =====================================================================

bulkForm.addEventListener('submit', async (event) => {
  event.preventDefault();

  const lines = bulkForm.elements.links.value
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '');
  const tags = parseTags(bulkForm.elements.tags.value);

  const alreadyInList = new Set(products.map((p) => p.url));
  const rows = []; // le carte da aggiungere
  const notCardmarket = []; // le righe che non sono link Cardmarket
  let duplicates = 0; // i link già presenti nella lista

  for (const line of lines) {
    const card = parseCardmarketUrl(line);
    if (!card) {
      notCardmarket.push(line);
      continue;
    }
    if (alreadyInList.has(line)) {
      duplicates++;
      continue;
    }
    alreadyInList.add(line); // evita i doppioni anche dentro lo stesso elenco
    rows.push({ source: 'external', url: line, shop_name: 'Cardmarket', title: card.title, tags });
  }

  if (rows.length === 0) {
    showBulkMessage('Nessuna carta nuova da aggiungere: controlla che siano link di Cardmarket.', true);
    return;
  }

  showBulkMessage('Salvataggio…');
  // Un solo salvataggio per tutte le carte insieme
  const { error } = await supabase.from('products').insert(rows);
  if (error) {
    console.error(error);
    showBulkMessage(`Errore: ${error.message}`, true);
    return;
  }

  // Nel riquadro restano solo le righe scartate, per poterle correggere
  bulkForm.elements.links.value = notCardmarket.join('\n');

  const parts = [`Aggiunte ${rows.length} carte ✔`];
  if (duplicates > 0) parts.push(`${duplicates} erano già nella lista`);
  if (notCardmarket.length > 0) parts.push(`${notCardmarket.length} righe non sono link Cardmarket e sono rimaste nel riquadro`);
  showBulkMessage(parts.join(' · '));

  loadProducts();
});

function showBulkMessage(text, isError = false) {
  bulkMessage.textContent = text;
  bulkMessage.classList.toggle('error', isError);
}

// =====================================================================
// 3. ELENCO PRODOTTI
// =====================================================================

async function loadProducts() {
  const { data, error } = await supabase
    .from('products')
    .select('*')
    .order('created_at', { ascending: false });

  if (error) {
    productRows.innerHTML = `<tr><td colspan="6" class="error">${escapeHtml(error.message)}</td></tr>`;
    return;
  }

  products = data;
  renderProducts();
}

/** Disegna l'elenco dei prodotti e l'avviso delle immagini mancanti. */
function renderProducts() {
  const missing = products.filter(imageIsMissing);

  // Avviso in cima all'elenco, solo se ci sono immagini da aggiungere
  if (missing.length === 0) showOnlyMissingImages = false;
  missingImagesBox.hidden = missing.length === 0;
  missingImagesBox.innerHTML = `
    🖼️ <strong>${missing.length === 1 ? '1 prodotto è' : `${missing.length} prodotti sono`} senza immagine.</strong>
    Aggiungila con "Modifica" → "Link immagine".
    <button type="button" id="toggle-missing" class="button button-secondary button-small">
      ${showOnlyMissingImages ? 'Mostra tutti' : 'Mostra solo questi'}
    </button>`;

  const visible = showOnlyMissingImages ? missing : products;
  productRows.innerHTML = visible.map(productRow).join('');
}

// Pulsante "Mostra solo questi" / "Mostra tutti" dell'avviso
missingImagesBox.addEventListener('click', (event) => {
  if (!event.target.closest('#toggle-missing')) return;
  showOnlyMissingImages = !showOnlyMissingImages;
  renderProducts();
});

/**
 * true se il prodotto non ha l'immagine e non la riceverà da solo,
 * quindi va aggiunta a mano. Amazon e le carte dei giochi supportati
 * la ricevono dall'aggiornatore: per loro lo diciamo solo dopo il primo
 * aggiornamento (last_checked_at), se l'immagine non è arrivata.
 */
function imageIsMissing(product) {
  if (product.image_url) return false;

  const card = isCardmarketProduct(product) ? parseCardmarketUrl(product.url) : null;
  const arrivesByItself = product.source === 'amazon' || Boolean(card?.isSingle && CARD_GAMES[card.game]);

  return !arrivesByItself || Boolean(product.last_checked_at);
}

function productRow(product) {
  const image = safeUrl(product.image_url);
  const missingImage = imageIsMissing(product);
  const title = product.title || '(titolo in arrivo da Amazon)';
  const shop = product.source === 'amazon' ? 'Amazon' : product.shop_name || 'Altro negozio';

  let status = '⏳ Da verificare';
  if (product.is_available === true) status = '✅ Disponibile';
  if (product.is_available === false) status = '❌ Non disponibile';
  // Le carte Cardmarket non hanno una disponibilità: c'è solo il prezzo indicativo
  if (isCardmarketProduct(product)) status = product.last_checked_at ? '🃏 Carta' : '⏳ In attesa dei dati';

  const details = [product.availability_message, product.last_checked_at && `controllato ${formatDate(product.last_checked_at)}`]
    .filter(Boolean)
    .join(' · ');

  return `
    <tr class="${missingImage ? 'row-missing-image' : ''}">
      <td>${image ? `<img class="thumb" src="${escapeHtml(image)}" alt="">` : missingImage ? '<div class="thumb-missing">🖼️</div>' : ''}</td>
      <td>
        <a href="${escapeHtml(productLink(product))}" target="_blank" rel="noopener">${escapeHtml(title)}</a>
        <div class="muted">${escapeHtml(shop)}</div>
        ${missingImage ? '<div class="missing-image-note">Immagine mancante: aggiungila con "Modifica"</div>' : ''}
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

  const product = products.find((p) => String(p.id) === button.dataset.id);
  if (!product) return;

  if (button.dataset.action === 'edit') {
    startEdit(product);
  }

  if (button.dataset.action === 'delete') {
    const name = product.title || product.url;
    if (!confirm(`Eliminare "${name}" dalla lista?`)) return;

    const { error } = await supabase.from('products').delete().eq('id', product.id);
    if (error) alert(`Errore: ${error.message}`);
    loadProducts();
  }
});

// =====================================================================
// 4. STATO DEGLI AGGIORNAMENTI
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

async function loadUpdaterStatus() {
  const { data, error } = await supabase
    .from('updater_runs')
    .select('*')
    .order('started_at', { ascending: false })
    .limit(10);

  if (error) {
    updaterStatus.innerHTML = `<p class="error">Impossibile leggere lo stato: ${escapeHtml(error.message)}</p>`;
    return;
  }

  updaterStatus.innerHTML = renderUpdaterStatus(data);
}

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

  return `
    ${banner}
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
