// =====================================================================
//  PANNELLO ADMIN – MODULO PRODOTTO
//  - Aggiunta e modifica di un prodotto
//  - Negozi riconosciuti dal link (Amazon, eBay, Etsy, AliExpress,
//    Cardmarket), altri negozi e idee "solo testo" senza link
//  - Avviso se il prodotto è già nella lista (doppione)
//  - Aggiunta di più carte Cardmarket insieme
// =====================================================================

import { allTags, data, loadData } from './admin-data.js';
import { supabase } from './supabase.js';
import { attachTagInput } from './tag-input.js';
import {
  CARD_GAMES,
  CURRENCIES,
  SHOPS,
  detectShop,
  escapeHtml,
  extractAsin,
  formatDate,
  isCardmarketProduct,
  normalizeUrl,
  parseCardmarketUrl,
  parseTags,
  productFingerprint,
  safeUrl,
  tagsDiffer,
  titleCase,
} from './utils.js';

// Elementi della pagina
const productForm = document.getElementById('product-form');
const f = productForm.elements; // i campi del modulo, es. f.url, f.title
const formTitle = document.getElementById('form-title');
const formMessage = document.getElementById('form-message');
const sourceHint = document.getElementById('source-hint');
const cancelEditButton = document.getElementById('cancel-edit');
const duplicateWarning = document.getElementById('duplicate-warning');
const advancedToggle = document.getElementById('advanced-toggle');
const advancedFields = document.getElementById('advanced-fields');
const bulkToggle = document.getElementById('bulk-toggle');
const singleFields = document.getElementById('single-fields');
const bulkForm = document.getElementById('bulk-form');
const bulkMessage = document.getElementById('bulk-message');
const imagePreview = document.getElementById('image-preview');
const imagePreviewError = document.getElementById('image-preview-error');

// Il nome del negozio salvato nel database per i negozi predefiniti
const SHOP_NAMES = { ebay: 'eBay', etsy: 'Etsy', aliexpress: 'AliExpress', cardmarket: 'Cardmarket' };

// =====================================================================
// 1. Preparazione
// =====================================================================

/** Da chiamare una volta, all'apertura del pannello. */
export function initProductForm() {
  // Le valute nel menù a tendina
  f.currency.innerHTML = Object.entries(CURRENCIES)
    .map(([code, name]) => `<option value="${code}">${escapeHtml(name)}</option>`)
    .join('');

  // Menù dei tag e suggerimenti, nei due moduli
  for (const input of document.querySelectorAll('[data-tag-input]')) attachTagInput(input, allTags);

  updateFormForSource();
}

// =====================================================================
// 2. Campi che cambiano in base al negozio scelto
// =====================================================================

productForm.addEventListener('change', (event) => {
  if (event.target.name === 'source') {
    updateFormForSource();
    checkDuplicate();
  }
});
advancedToggle.addEventListener('change', updateFormForSource);
bulkToggle.addEventListener('change', updateFormForSource);

// Quando incolli un link, sceglie da solo il negozio giusto.
// Per Cardmarket scrive anche il titolo, ricavandolo dal link.
f.url.addEventListener('input', () => {
  const url = normalizeUrl(f.url.value);
  if (!url) return;

  const shop = detectShop(url);
  if (shop) f.source.value = shop;
  else if (f.source.value !== 'external') f.source.value = 'external';

  if (shop === 'cardmarket') {
    const card = parseCardmarketUrl(url);
    if (card && !f.title.value.trim()) f.title.value = card.title;
  }

  updateFormForSource();
  checkDuplicate();
});

// Uscendo dal campo, il link senza https:// viene completato
f.url.addEventListener('blur', () => {
  f.url.value = normalizeUrl(f.url.value);
});
f.title.addEventListener('input', checkDuplicate); // per le idee "solo testo"

// Anteprima dell'immagine mentre scrivi il link
f.image_url.addEventListener('input', updateImagePreview);
f.image_url.addEventListener('blur', () => {
  f.image_url.value = normalizeUrl(f.image_url.value);
});
imagePreview.querySelector('img').addEventListener('error', () => {
  imagePreview.querySelector('img').hidden = true;
  imagePreviewError.hidden = false;
});
imagePreview.querySelector('img').addEventListener('load', () => {
  imagePreview.querySelector('img').hidden = false;
  imagePreviewError.hidden = true;
});

/** Mostra l'anteprima del link immagine (o nasconde il riquadro se il campo è vuoto). */
function updateImagePreview() {
  const url = safeUrl(normalizeUrl(f.image_url.value));
  imagePreview.hidden = !url;
  if (url) imagePreview.querySelector('img').src = url;
}

/** Mostra i campi giusti, i testi e gli esempi adatti al negozio scelto. */
function updateFormForSource() {
  const source = f.source.value;
  const bulkMode = source === 'cardmarket' && bulkToggle.checked;

  // data-for="amazon ebay ...": l'elemento si vede solo per quei negozi
  for (const element of productForm.querySelectorAll('[data-for]')) {
    element.hidden = !element.dataset.for.split(' ').includes(source);
  }
  // Amazon: titolo e immagine solo con "Avanzate"
  advancedFields.hidden = source === 'amazon' && !advancedToggle.checked;
  // Cardmarket con più carte: al posto dei campi c'è il modulo delle carte
  singleFields.hidden = bulkMode;
  bulkForm.hidden = !bulkMode;
  // ...e anche il campo del link singolo (con il suo avviso dei doppi) sparisce
  if (bulkMode) {
    f.url.closest('label').hidden = true;
    duplicateWarning.hidden = true;
  }

  // Esempio di link nel campo (testo grigio)
  f.url.placeholder = SHOPS[source]?.example ?? 'https://www.negozio.it/prodotto';

  // Testi accanto ai campi
  const shopLabel = SHOPS[source]?.label;
  const automatic = ['amazon', 'ebay', 'aliexpress'].includes(source); // Etsy si compila a mano
  document.getElementById('title-label').textContent = source === 'text' ? "Descrizione dell'idea *" : 'Titolo';
  document.getElementById('title-optional').textContent = automatic
    ? `(facoltativo: se vuoto lo prende ${shopLabel})`
    : source === 'cardmarket'
      ? '(ricavato dal link)'
      : '';
  document.getElementById('image-optional').textContent =
    automatic || source === 'cardmarket' ? '(facoltativo: se vuoto arriva in automatico, dove possibile)' : '';
  document.getElementById('price-optional').textContent =
    source === 'ebay' ? `(facoltativo: lo aggiorna ${shopLabel})` : '(facoltativo)';

  sourceHint.textContent = hintFor(source);
  updateImagePreview();
}

/** La spiegazione sotto il link: cosa arriverà da solo e cosa va inserito a mano. */
function hintFor(source) {
  switch (source) {
    case 'amazon':
      return 'Prezzo, disponibilità, titolo e immagine verranno letti dalla pagina Amazon al prossimo aggiornamento automatico (entro 3 ore).';
    case 'ebay':
      return 'eBay: titolo, prezzo, immagine e disponibilità arriveranno al prossimo aggiornamento automatico, se hai inserito le chiavi API di eBay su GitHub. Senza chiavi, inseriscili tu.';
    case 'etsy':
      return "Etsy: inserisci tu titolo, prezzo e immagine (Etsy non si lascia leggere dall'aggiornatore, che controllerà solo il link).";
    case 'aliexpress':
      return "AliExpress: titolo e immagine arriveranno al prossimo aggiornamento automatico. Il prezzo inseriscilo tu (AliExpress non lo mostra all'aggiornatore).";
    case 'cardmarket':
      return bulkToggle.checked ? '' : cardmarketHint(normalizeUrl(f.url.value));
    case 'text':
      return 'Un\'idea senza link, es. "un buono per una cena" o "qualcosa per la bici": scrivila nel campo Descrizione.';
    default:
      return "Per gli altri negozi inserisci tu i dati: l'aggiornatore controllerà solo che il link funzioni.";
  }
}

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

// =====================================================================
// 3. Prodotti doppi
// =====================================================================

/** Il prodotto come verrebbe salvato (servono solo i campi per riconoscerlo). */
function productFromForm() {
  const source = f.source.value;
  const url = source === 'text' ? null : normalizeUrl(f.url.value);
  return {
    source: source === 'amazon' ? 'amazon' : 'external',
    url,
    asin: source === 'amazon' ? extractAsin(url ?? '') : null,
    title: f.title.value.trim(),
  };
}

/** Il prodotto già presente nella lista uguale a `product`, oppure undefined. */
function findDuplicate(product, ignoreId = null) {
  const fingerprint = productFingerprint(product);
  if (!fingerprint) return undefined;
  return data.products.find((p) => String(p.id) !== String(ignoreId) && productFingerprint(p) === fingerprint);
}

/** Mostra (o nasconde) l'avviso "questo prodotto è già nella lista". */
function checkDuplicate() {
  const product = productFromForm();
  // Si controlla il link; per le idee "solo testo", la descrizione
  const ready = f.source.value === 'text' ? Boolean(product.title) : Boolean(product.url);
  const duplicate = ready ? findDuplicate(product, f.id.value) : undefined;
  duplicateWarning.hidden = !duplicate;
  if (duplicate) {
    duplicateWarning.innerHTML = `⚠️ Questo prodotto è già nella lista: <strong>${escapeHtml(duplicate.title || duplicate.url)}</strong>
      (aggiunto il ${escapeHtml(formatDate(duplicate.created_at))}).`;
  }
}

// =====================================================================
// 4. Salvataggio
// =====================================================================

productForm.addEventListener('submit', async (event) => {
  event.preventDefault();

  const choice = f.source.value; // la scelta nel modulo (es. 'ebay')
  const id = f.id.value;
  const url = choice === 'text' ? null : normalizeUrl(f.url.value);
  const title = f.title.value.trim();

  // --- Controlli ---
  if (choice === 'text') {
    if (!title) return showFormMessage("Scrivi la descrizione dell'idea.", true);
  } else {
    if (!safeUrl(url)) return showFormMessage('Il link non è valido: controlla di averlo copiato tutto.', true);
    const detected = detectShop(url);
    if (choice !== 'external' && detected !== choice) {
      return showFormMessage(`Questo non sembra un link ${SHOPS[choice].label}: controlla il link o scegli "Altro negozio".`, true);
    }
    if (choice === 'external' && detected) {
      return showFormMessage(`Questo è un link ${SHOPS[detected].label}: sceglilo tra i negozi in alto.`, true);
    }
  }

  const duplicate = findDuplicate(productFromForm(), id);
  if (duplicate) {
    let question = `Questo prodotto è già nella lista:\n"${duplicate.title || duplicate.url}"`;
    // Stesso link ma tag diversi: forse il link incollato è quello sbagliato
    const newTags = parseTags(f.tags.value);
    if (duplicate.url && tagsDiffer(newTags, duplicate.tags)) {
      const list = (tags) => tags.map((tag) => `#${titleCase(tag)}`).join(' ');
      question +=
        `\n\n⚠️ Ma i tag sono diversi:\n  già nella lista: ${list(duplicate.tags)}\n  questo: ${list(newTags)}` +
        `\nForse hai incollato il link sbagliato: controllalo.`;
    }
    if (!confirm(`${question}\n\nSalvarlo comunque?`)) return;
  }

  showFormMessage('Salvataggio…');

  const source = choice === 'amazon' ? 'amazon' : 'external';
  const previous = data.products.find((p) => String(p.id) === id);
  // Prodotto nuovo, link cambiato o negozio cambiato: va ricontrollato da zero
  const needsRecheck = !previous || previous.url !== url || previous.source !== source;

  // L'ASIN si ricava dal link. Per i link brevi (amzn.eu…) non è nel link:
  // lo ricava l'aggiornatore, quindi se il link non è cambiato teniamo quello già salvato.
  let asin = null;
  if (source === 'amazon') asin = needsRecheck ? extractAsin(url) : previous.asin ?? extractAsin(url);

  // I dati da salvare. I nomi corrispondono alle colonne della tabella.
  const note = f.note.value.trim() || null;
  const row = {
    source,
    url,
    asin,
    title: title || null,
    image_url: normalizeUrl(f.image_url.value) || null,
    tags: parseTags(f.tags.value),
    note,
  };
  // Nota cambiata: la vecchia traduzione inglese non vale più (torna in "Da tradurre")
  if (previous && previous.note !== note) row.note_en = null;

  if (source === 'external') {
    row.shop_name = choice === 'external' ? f.shop_name.value.trim() || null : SHOP_NAMES[choice] ?? null;
    row.price = f.price.value === '' ? null : Number(f.price.value);
    row.currency = f.currency.value || 'EUR';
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
  loadData();
});

cancelEditButton.addEventListener('click', resetForm);

/** Riempie il modulo con i dati di un prodotto esistente. */
export function startEdit(product) {
  let choice = 'external';
  if (product.source === 'amazon') choice = 'amazon';
  else if (!product.url) choice = 'text';
  else if (isCardmarketProduct(product)) choice = 'cardmarket';
  else if (['ebay', 'etsy', 'aliexpress'].includes(detectShop(product.url))) choice = detectShop(product.url);

  bulkToggle.checked = false;
  advancedToggle.checked = false;
  f.id.value = product.id;
  f.source.value = choice;
  f.url.value = product.url ?? '';
  f.shop_name.value = choice === 'external' ? product.shop_name ?? '' : '';
  f.price.value = product.source === 'external' ? product.price ?? '' : '';
  f.currency.value = product.currency || 'EUR';
  f.title.value = product.title ?? '';
  f.image_url.value = product.image_url ?? '';
  f.tags.value = product.tags.join(', ');
  f.note.value = product.note ?? '';

  updateFormForSource();
  duplicateWarning.hidden = true;
  formTitle.textContent = 'Modifica prodotto';
  cancelEditButton.hidden = false;
  showFormMessage('');
  productForm.scrollIntoView({ behavior: 'smooth' });
}

function resetForm() {
  productForm.reset();
  f.id.value = '';
  duplicateWarning.hidden = true;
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
// 5. Aggiunta di più carte Cardmarket
//    Un link per riga: per ognuno si crea una carta con il titolo
//    ricavato dal link. Immagine e prezzo arrivano con l'aggiornatore.
// =====================================================================

bulkForm.addEventListener('submit', async (event) => {
  event.preventDefault();

  const lines = bulkForm.elements.links.value
    .split('\n')
    .map((line) => normalizeUrl(line))
    .filter((line) => line !== '');
  const tags = parseTags(bulkForm.elements.tags.value);

  // Le "impronte" dei prodotti già presenti, per riconoscere i doppioni
  const alreadyInList = new Set(data.products.map(productFingerprint));
  const rows = []; // le carte da aggiungere
  const notCardmarket = []; // le righe che non sono link Cardmarket
  let duplicates = 0; // i link già presenti nella lista

  for (const line of lines) {
    const card = parseCardmarketUrl(line);
    if (!card) {
      notCardmarket.push(line);
      continue;
    }
    const row = { source: 'external', url: line, shop_name: 'Cardmarket', title: card.title, tags };
    const fingerprint = productFingerprint(row);
    if (alreadyInList.has(fingerprint)) {
      duplicates++;
      continue;
    }
    alreadyInList.add(fingerprint); // evita i doppioni anche dentro lo stesso elenco
    rows.push(row);
  }

  if (rows.length === 0) {
    const reason = duplicates > 0 ? `${duplicates} carte erano già nella lista.` : 'controlla che siano link di Cardmarket.';
    showBulkMessage(`Nessuna carta nuova da aggiungere: ${reason}`, true);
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
  if (duplicates > 0) parts.push(`${duplicates} erano già nella lista e non sono state aggiunte`);
  if (notCardmarket.length > 0) parts.push(`${notCardmarket.length} righe non sono link Cardmarket e sono rimaste nel riquadro`);
  showBulkMessage(parts.join(' · '));

  loadData();
});

function showBulkMessage(text, isError = false) {
  bulkMessage.textContent = text;
  bulkMessage.classList.toggle('error', isError);
}
