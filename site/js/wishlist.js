// =====================================================================
//  GIFTSOURCE – PAGINA PUBBLICA DELLA LISTA DEI DESIDERI
//  1. Scarica da Supabase prodotti, traduzioni, info generali e cambi
//  2. Mostra le info generali ("Buono a sapersi")
//  3. Crea i pulsanti per filtrare per tag e la ricerca
//  4. Mostra le schede dei prodotti (filtrate, cercate e ordinate)
//  5. Pulsante "Sorprendimi": evidenzia un prodotto a caso
//  Tutti i testi passano da i18n.js, per la versione inglese.
// =====================================================================

import { CONFIG } from './config.js';
import { applyStaticTexts, lang, locale, setLanguage, t } from './i18n.js';
import { supabase } from './supabase.js';
import {
  CARD_GAMES,
  escapeHtml,
  formatDate,
  formatPrice,
  isCardmarketProduct,
  isTextOnly,
  normalizeText,
  parseCardmarketUrl,
  productLink,
  safeUrl,
  shopName,
  titleCase,
  toEuro,
} from './utils.js';

// Elementi della pagina che useremo
const grid = document.getElementById('product-grid');
const tagFilters = document.getElementById('tag-filters');
const sortSelect = document.getElementById('sort-select');
const searchInput = document.getElementById('search-input');
const randomButton = document.getElementById('random-button');
const randomBar = document.getElementById('random-bar');
const statusMessage = document.getElementById('status-message');
const infoSection = document.getElementById('info-section');
const infoList = document.getElementById('info-list');

// "Stato" della pagina: i dati e le scelte attuali del visitatore
let allProducts = [];
let tagTranslations = {}; // es. { libri: 'books' }
let siteInfo = []; // le righe di "Buono a sapersi"
let rates = {}; // tassi di cambio, es. { USD: 1.05 }
let activeTag = null; // null = mostra tutti
let sortMode = 'recent';
let searchText = '';
let visibleProducts = []; // i prodotti mostrati ora (servono per "Sorprendimi")
let lastPickedId = null; // l'ultimo prodotto estratto (per non riproporlo subito)

// ---------------------------------------------------------------------
// Avvio
// ---------------------------------------------------------------------
applyStaticTexts(); // mette i testi nella lingua del visitatore
statusMessage.textContent = t('loading');
loadData();

// La frase "In qualità di Affiliato Amazon…" serve solo se usi il tag affiliato
// ("if" perché nel tuo sito il piè di pagina potrebbe non esserci)
const affiliateNote = document.getElementById('affiliate-note');
if (affiliateNote) affiliateNote.hidden = !CONFIG.amazonPartnerTag;

sortSelect.addEventListener('change', () => {
  sortMode = sortSelect.value;
  renderProducts();
});

// La ricerca si aggiorna a ogni lettera scritta
searchInput.addEventListener('input', () => {
  searchText = normalizeText(searchInput.value);
  renderProducts();
});

randomButton.addEventListener('click', pickRandomProduct);
document.getElementById('random-again').addEventListener('click', pickRandomProduct);
document.getElementById('random-close').addEventListener('click', closeRandom);

// Pulsanti IT / EN
for (const button of document.querySelectorAll('[data-lang]')) {
  button.addEventListener('click', () => {
    setLanguage(button.dataset.lang);
    renderAll();
  });
}

// Clic sulle schede: un solo "ascoltatore" per tutte (event delegation),
// perché le schede vengono ricreate a ogni filtro.
grid.addEventListener('click', (event) => {
  // Pulsante "Copia link"
  const copyButton = event.target.closest('button[data-copy-link]');
  if (copyButton) {
    copyLink(copyButton);
    return;
  }
  // Link e pulsanti fanno già da soli quello che devono
  if (event.target.closest('a, button')) return;

  // Clic in qualunque altro punto della scheda: apre il prodotto in una nuova scheda
  const card = event.target.closest('.card[data-link]');
  if (card) window.open(card.dataset.link, '_blank', 'noopener');
});

// ---------------------------------------------------------------------
// Caricamento dati
// ---------------------------------------------------------------------
async function loadData() {
  // Le quattro richieste partono insieme (Promise.all le aspetta tutte)
  const [products, translations, info, exchange] = await Promise.all([
    supabase.from('products').select('*').order('created_at', { ascending: false }),
    supabase.from('tag_translations').select('*'),
    supabase.from('site_info').select('*').order('position').order('id'),
    supabase.from('exchange_rates').select('*'),
  ]);

  if (products.error) {
    statusMessage.textContent = t('loadError');
    console.error(products.error);
    return;
  }

  // Le altre tabelle sono "extra": se mancano, la pagina funziona lo stesso
  allProducts = products.data;
  tagTranslations = Object.fromEntries((translations.data ?? []).map((row) => [row.tag, row.en]));
  siteInfo = info.data ?? [];
  rates = Object.fromEntries((exchange.data ?? []).map((row) => [row.currency, Number(row.per_euro)]));

  // La nota sui cambi serve solo se c'è almeno un prezzo non in euro
  const currencyNote = document.getElementById('currency-note');
  if (currencyNote) currencyNote.hidden = !allProducts.some((p) => p.price !== null && p.currency && p.currency !== 'EUR');

  renderAll();
}

/** Ridisegna tutto (all'avvio e quando cambia la lingua). */
function renderAll() {
  renderInfo();
  renderTagFilters();
  renderProducts();
}

// ---------------------------------------------------------------------
// Testi nella lingua giusta
// ---------------------------------------------------------------------

/** Il nome di un tag da mostrare: tradotto (se c'è la traduzione) e con le iniziali maiuscole. */
function tagLabel(tag) {
  const text = lang === 'en' ? tagTranslations[tag] || tag : tag;
  return titleCase(text);
}

/** La nota del prodotto nella lingua attuale (se manca la traduzione, quella italiana). */
function noteOf(product) {
  return lang === 'en' ? product.note_en || product.note : product.note;
}

// ---------------------------------------------------------------------
// Info generali ("Buono a sapersi")
// ---------------------------------------------------------------------
function renderInfo() {
  infoSection.hidden = siteInfo.length === 0;
  infoList.innerHTML = siteInfo
    .map((row) => {
      const label = lang === 'en' ? row.label_en || row.label : row.label;
      const value = lang === 'en' ? row.value_en || row.value : row.value;
      return `<div class="info-item"><dt>${escapeHtml(label)}</dt><dd>${escapeHtml(value)}</dd></div>`;
    })
    .join('');
}

// ---------------------------------------------------------------------
// Filtri per tag
// ---------------------------------------------------------------------
function renderTagFilters() {
  // Tutti i tag usati, senza doppioni, in ordine alfabetico (nella lingua attuale)
  const tags = [...new Set(allProducts.flatMap((p) => p.tags))].sort((a, b) =>
    tagLabel(a).localeCompare(tagLabel(b), locale()),
  );

  const buttons = [{ label: t('allTags'), value: null }, ...tags.map((tag) => ({ label: `#${tagLabel(tag)}`, value: tag }))];

  tagFilters.innerHTML = '';
  for (const { label, value } of buttons) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'tag-button' + (value === activeTag ? ' active' : '');
    button.textContent = label;
    button.addEventListener('click', () => {
      activeTag = value;
      renderTagFilters(); // ridisegna per evidenziare il pulsante attivo
      renderProducts();
    });
    tagFilters.appendChild(button);
  }
}

// ---------------------------------------------------------------------
// Ricerca
// ---------------------------------------------------------------------

/**
 * true se il prodotto corrisponde a quello che è scritto nella ricerca.
 * Si cerca in titolo, note, negozio e tag (in italiano e in inglese);
 * con più parole, devono esserci tutte (es. "lego auto").
 */
function matchesSearch(product) {
  if (!searchText) return true;
  const searchable = normalizeText(
    [
      product.title,
      product.note,
      product.note_en,
      shopName(product),
      ...product.tags,
      ...product.tags.map((tag) => tagTranslations[tag] ?? ''),
    ].join(' '),
  );
  return searchText.split(' ').every((word) => searchable.includes(word));
}

// ---------------------------------------------------------------------
// Schede prodotto
// ---------------------------------------------------------------------
function renderProducts() {
  let products = allProducts.filter((p) => (activeTag ? p.tags.includes(activeTag) : true) && matchesSearch(p));
  products = sortProducts(products);
  visibleProducts = products;
  closeRandom(); // le schede vengono ridisegnate: l'estrazione precedente non vale più

  let message = '';
  if (products.length === 0) message = searchText ? t('noResults', { query: searchInput.value.trim() }) : t('noProducts');
  statusMessage.textContent = message;

  grid.innerHTML = products.map(productCard).join('');
}

/** Il prezzo in euro (convertito se è in un'altra valuta): serve per ordinare. */
function euroPrice(product) {
  return toEuro(product.price, product.currency, rates);
}

function sortProducts(products) {
  // I prodotti non disponibili vanno sempre in fondo
  const availabilityRank = (p) => (p.is_available === false ? 1 : 0);

  return products.sort((a, b) => {
    const byAvailability = availabilityRank(a) - availabilityRank(b);
    if (byAvailability !== 0) return byAvailability;

    // Senza prezzo = in fondo quando si ordina per prezzo
    if (sortMode === 'price-asc') return (euroPrice(a) ?? Infinity) - (euroPrice(b) ?? Infinity);
    if (sortMode === 'price-desc') return (euroPrice(b) ?? -Infinity) - (euroPrice(a) ?? -Infinity);
    return new Date(b.created_at) - new Date(a.created_at); // 'recent'
  });
}

// ---------------------------------------------------------------------
// Sorprendimi: un prodotto a caso tra quelli mostrati
// ---------------------------------------------------------------------
function pickRandomProduct() {
  // Solo tra quelli acquistabili (i "non disponibili" non avrebbe senso proporli)
  let candidates = visibleProducts.filter((p) => p.is_available !== false);
  if (candidates.length === 0) {
    statusMessage.textContent = t('noRandom');
    return;
  }
  // Se ce n'è più di uno, mai lo stesso di prima
  if (candidates.length > 1) candidates = candidates.filter((p) => p.id !== lastPickedId);

  const chosen = candidates[Math.floor(Math.random() * candidates.length)];
  const card = grid.querySelector(`.card[data-id="${chosen.id}"]`);
  if (!card) return;
  lastPickedId = chosen.id;

  // Togliamo l'evidenziazione precedente, poi evidenziamo la scheda estratta
  // (resta evidenziata finché non estrai di nuovo o chiudi la barra)
  grid.querySelector('.card-highlight')?.classList.remove('card-highlight');
  card.scrollIntoView({ behavior: 'smooth', block: 'center' });
  card.classList.add('card-highlight');

  // La barra in fondo allo schermo, con "Estrai di nuovo"
  randomBar.hidden = false;
}

/** Chiude la barra di "Sorprendimi" e toglie l'evidenziazione. */
function closeRandom() {
  randomBar.hidden = true;
  grid.querySelector('.card-highlight')?.classList.remove('card-highlight');
  lastPickedId = null;
}

// ---------------------------------------------------------------------
// Copia del link
// ---------------------------------------------------------------------

// L'icona del pulsante "Copia link" (due anelli di una catena), disegnata in SVG
const LINK_ICON = `
  <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor"
       stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
    <path d="M10 13a5 5 0 0 0 7.07 0l3-3a5 5 0 0 0-7.07-7.07l-1.5 1.5"/>
    <path d="M14 11a5 5 0 0 0-7.07 0l-3 3a5 5 0 0 0 7.07 7.07l1.5-1.5"/>
  </svg>`;
// L'icona che compare per 2 secondi dopo la copia (segno di spunta)
const CHECK_ICON = `
  <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor"
       stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M5 13l4 4L19 7"/></svg>`;

async function copyLink(button) {
  const link = button.dataset.copyLink;

  try {
    // Gli appunti del browser funzionano solo su siti https (o in locale)
    await navigator.clipboard.writeText(link);
  } catch {
    // Se il browser non lo permette, mostriamo il link da copiare a mano
    window.prompt(t('copyPrompt'), link);
    return;
  }

  // Per 2 secondi l'icona diventa una spunta, poi torna normale
  button.innerHTML = CHECK_ICON;
  button.title = t('copied');
  setTimeout(() => {
    button.innerHTML = LINK_ICON;
    button.title = t('copyLink');
  }, 2000);
}

/** true se il prezzo della carta arriva da solo dai database (Magic e Pokémon, vedi utils.js). */
function cardPriceIsAutomatic(product) {
  const card = parseCardmarketUrl(product.url);
  return Boolean(card?.isSingle && CARD_GAMES[card.game]?.price);
}

/** Restituisce l'HTML di una singola scheda prodotto. */
function productCard(product) {
  const link = productLink(product);
  const image = safeUrl(product.image_url);
  const textOnly = isTextOnly(product);
  const title = product.title || (product.source === 'amazon' ? t('amazonUpdating') : t('product'));
  const shop = textOnly ? t('ideaShop') : shopName(product) || t('otherShop');
  const note = noteOf(product);

  // Etichetta di disponibilità
  let badge = `<span class="badge badge-unknown">${escapeHtml(t('badgeToCheck'))}</span>`;
  if (product.is_available === true) badge = `<span class="badge badge-ok">${escapeHtml(t('badgeAvailable'))}</span>`;
  if (product.is_available === false) badge = `<span class="badge badge-ko">${escapeHtml(t('badgeUnavailable'))}</span>`;
  // Le carte Cardmarket non hanno una disponibilità: si mostra solo che è una carta
  const isCard = isCardmarketProduct(product);
  if (isCard) badge = `<span class="badge badge-unknown">${escapeHtml(t('badgeCard'))}</span>`;
  if (textOnly) badge = `<span class="badge badge-unknown">${escapeHtml(t('badgeIdea'))}</span>`;

  // Prezzo, e "circa X €" se è in un'altra valuta
  const price = formatPrice(product.price, product.currency, locale());
  const euro = product.currency && product.currency !== 'EUR' ? euroPrice(product) : null;
  const approx = euro !== null ? t('approxEuro', { price: formatPrice(euro, 'EUR', locale()) }) : '';

  // Sotto il prezzo: la data dell'ultimo aggiornamento automatico del prezzo
  let priceNote = '';
  if (product.source === 'amazon' && product.last_checked_at) {
    priceNote = t('priceUpdated', { date: formatDate(product.last_checked_at, locale()) });
  }
  if (isCard && product.price !== null && product.last_checked_at && cardPriceIsAutomatic(product)) {
    priceNote = t('cardPrice', { date: formatDate(product.last_checked_at, locale()) });
  }

  // data-link: il link da aprire cliccando in un punto qualunque della scheda
  const classes = ['card', product.is_available === false ? 'card-unavailable' : '', link ? 'card-clickable' : ''].join(' ');
  return `
    <article class="${classes}" data-id="${product.id}" ${link ? `data-link="${escapeHtml(link)}"` : ''}>
      <div class="card-image">
        ${image ? `<img src="${escapeHtml(image)}" alt="" loading="lazy">` : '<div class="no-image">🎁</div>'}
      </div>
      <div class="card-body">
        <div class="card-meta">
          <span class="shop">${escapeHtml(shop)}</span>
          ${badge}
        </div>
        <h2 class="card-title">${escapeHtml(title)}</h2>
        ${note ? `<p class="card-note">${escapeHtml(note)}</p>` : ''}
        <div class="card-tags">
          ${product.tags.map((tag) => `<span class="tag">#${escapeHtml(tagLabel(tag))}</span>`).join('')}
        </div>
        <div class="card-footer">
          <div>
            <div class="price">${escapeHtml(price)}</div>
            ${approx ? `<div class="price-note">${escapeHtml(approx)}</div>` : ''}
            ${priceNote ? `<div class="price-note">${escapeHtml(priceNote)}</div>` : ''}
          </div>
          ${link ? `
          <div class="card-actions">
            <button type="button" class="button button-secondary button-icon" data-copy-link="${escapeHtml(link)}"
                    title="${escapeHtml(t('copyLink'))}" aria-label="${escapeHtml(t('copyLink'))}">${LINK_ICON}</button>
            <a class="button button-small" href="${escapeHtml(link)}" target="_blank" rel="noopener sponsored">${escapeHtml(t('viewProduct'))}</a>
          </div>` : ''}
        </div>
      </div>
    </article>`;
}
