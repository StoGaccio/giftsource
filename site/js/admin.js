// =====================================================================
//  PANNELLO ADMIN
//  - Login / logout con email e password (Supabase Auth)
//  - Aggiunta, modifica ed eliminazione dei prodotti
//  - Stato dell'aggiornatore automatico (è andato tutto bene?)
//
//  La sicurezza NON dipende da questo file: anche se qualcuno aprisse
//  questa pagina, Supabase rifiuterebbe le modifiche di chi non è
//  l'admin (vedi le regole in supabase/schema.sql).
// =====================================================================

import { supabase } from './supabase.js';
import { escapeHtml, extractAsin, formatDate, formatPrice, isAmazonUrl, parseTags, productLink, safeUrl } from './utils.js';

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

// Prodotti caricati (servono per riempire il modulo quando si preme "Modifica")
let products = [];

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

// Se incolli un link Amazon, seleziona automaticamente "Amazon"
productForm.elements.url.addEventListener('input', () => {
  const url = productForm.elements.url.value.trim();
  if (!url) return;
  productForm.elements.source.value = isAmazonUrl(url) ? 'amazon' : 'external';
  updateFormForSource();
});

function updateFormForSource() {
  const isAmazon = productForm.elements.source.value === 'amazon';
  // La classe sul <form> decide quali campi mostrare (vedi style.css)
  productForm.classList.toggle('is-amazon', isAmazon);
  sourceHint.textContent = isAmazon
    ? 'Prezzo, disponibilità, titolo e immagine verranno letti dalla pagina Amazon al prossimo aggiornamento automatico (entro 3 ore).'
    : 'Per gli altri negozi inserisci tu i dati: l\'aggiornatore controllerà solo che il link funzioni.';
}
updateFormForSource();

productForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  showFormMessage('Salvataggio…');

  const f = productForm.elements;
  const id = f.id.value;
  const source = f.source.value;
  const url = f.url.value.trim();

  if (source === 'amazon' && !isAmazonUrl(url)) {
    showFormMessage('Questo non sembra un link Amazon: scegli "Altro negozio".', true);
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
    row.shop_name = f.shop_name.value.trim() || null;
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
  f.source.value = product.source;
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
  productRows.innerHTML = products.map(productRow).join('');
}

function productRow(product) {
  const image = safeUrl(product.image_url);
  const title = product.title || '(titolo in arrivo da Amazon)';
  const shop = product.source === 'amazon' ? 'Amazon' : product.shop_name || 'Altro negozio';

  let status = '⏳ Da verificare';
  if (product.is_available === true) status = '✅ Disponibile';
  if (product.is_available === false) status = '❌ Non disponibile';

  const details = [product.availability_message, product.last_checked_at && `controllato ${formatDate(product.last_checked_at)}`]
    .filter(Boolean)
    .join(' · ');

  return `
    <tr>
      <td>${image ? `<img class="thumb" src="${escapeHtml(image)}" alt="">` : ''}</td>
      <td>
        <a href="${escapeHtml(productLink(product))}" target="_blank" rel="noopener">${escapeHtml(title)}</a>
        <div class="muted">${escapeHtml(shop)}</div>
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

  const alert = last.alert_open
    ? '<p class="muted">📨 Ti è stato inviato un avviso su Telegram. Riceverai un messaggio quando il problema sarà risolto.</p>'
    : '';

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
