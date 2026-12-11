// =====================================================================
//  GIFTSOURCE – PAGINA PUBBLICA DELLA LISTA DEI DESIDERI
//  1. Scarica i prodotti da Supabase
//  2. Crea i pulsanti per filtrare per tag
//  3. Mostra le schede dei prodotti (filtrate e ordinate)
// =====================================================================

import { CONFIG } from './config.js';
import { supabase } from './supabase.js';
import {
  CARD_GAMES,
  escapeHtml,
  formatDate,
  formatPrice,
  isCardmarketProduct,
  parseCardmarketUrl,
  productLink,
  safeUrl,
} from './utils.js';

// Elementi della pagina che useremo
const grid = document.getElementById('product-grid');
const tagFilters = document.getElementById('tag-filters');
const sortSelect = document.getElementById('sort-select');
const statusMessage = document.getElementById('status-message');

// "Stato" della pagina: i dati e le scelte attuali del visitatore
let allProducts = [];
let activeTag = null; // null = mostra tutti
let sortMode = 'recent';

// ---------------------------------------------------------------------
// Avvio
// ---------------------------------------------------------------------
loadProducts();

// La frase "In qualità di Affiliato Amazon…" serve solo se usi il tag affiliato
// ("if" perché nel tuo sito il piè di pagina potrebbe non esserci)
const affiliateNote = document.getElementById('affiliate-note');
if (affiliateNote) affiliateNote.hidden = !CONFIG.amazonPartnerTag;

sortSelect.addEventListener('change', () => {
  sortMode = sortSelect.value;
  renderProducts();
});

// Pulsanti "Copia link": un solo "ascoltatore" per tutte le schede
// (event delegation), perché le schede vengono ricreate a ogni filtro.
grid.addEventListener('click', (event) => {
  const button = event.target.closest('button[data-copy-link]');
  if (button) copyLink(button);
});

// ---------------------------------------------------------------------
// Caricamento dati
// ---------------------------------------------------------------------
async function loadProducts() {
  const { data, error } = await supabase
    .from('products')
    .select('*')
    .order('created_at', { ascending: false });

  if (error) {
    statusMessage.textContent = 'Impossibile caricare la lista. Riprova più tardi.';
    console.error(error);
    return;
  }

  allProducts = data;
  renderTagFilters();
  renderProducts();
}

// ---------------------------------------------------------------------
// Filtri per tag
// ---------------------------------------------------------------------
function renderTagFilters() {
  // Raccoglie tutti i tag usati, senza doppioni, in ordine alfabetico
  const tags = [...new Set(allProducts.flatMap((p) => p.tags))].sort();

  const buttons = [{ label: 'Tutti', value: null }, ...tags.map((t) => ({ label: `#${t}`, value: t }))];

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
// Schede prodotto
// ---------------------------------------------------------------------
function renderProducts() {
  let products = activeTag ? allProducts.filter((p) => p.tags.includes(activeTag)) : [...allProducts];

  products = sortProducts(products);

  statusMessage.textContent = products.length === 0 ? 'Nessun prodotto da mostrare.' : '';
  grid.innerHTML = products.map(productCard).join('');
}

function sortProducts(products) {
  // I prodotti non disponibili vanno sempre in fondo
  const availabilityRank = (p) => (p.is_available === false ? 1 : 0);
  // Senza prezzo = in fondo quando si ordina per prezzo
  const priceOf = (p) => p.price ?? Infinity;

  return products.sort((a, b) => {
    const byAvailability = availabilityRank(a) - availabilityRank(b);
    if (byAvailability !== 0) return byAvailability;

    if (sortMode === 'price-asc') return priceOf(a) - priceOf(b);
    if (sortMode === 'price-desc') return (b.price ?? -Infinity) - (a.price ?? -Infinity);
    return new Date(b.created_at) - new Date(a.created_at); // 'recent'
  });
}

// ---------------------------------------------------------------------
// Copia del link
// ---------------------------------------------------------------------
async function copyLink(button) {
  const link = button.dataset.copyLink;
  const originalText = button.textContent;

  try {
    // Gli appunti del browser funzionano solo su siti https (o in locale)
    await navigator.clipboard.writeText(link);
    button.textContent = '✔ Copiato!';
  } catch {
    // Se il browser non lo permette, mostriamo il link da copiare a mano
    window.prompt('Copia questo link:', link);
    return;
  }

  // Dopo 2 secondi il pulsante torna normale
  setTimeout(() => {
    button.textContent = originalText;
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
  const title = product.title || (product.source === 'amazon' ? 'Prodotto Amazon (in aggiornamento…)' : 'Prodotto');
  const shop = product.source === 'amazon' ? 'Amazon' : product.shop_name || 'Altro negozio';

  // Etichetta di disponibilità
  let badge = '<span class="badge badge-unknown">Da verificare</span>';
  if (product.is_available === true) badge = '<span class="badge badge-ok">Disponibile</span>';
  if (product.is_available === false) badge = '<span class="badge badge-ko">Non disponibile</span>';
  // Le carte Cardmarket non hanno una disponibilità: si mostra solo che è una carta
  const isCard = isCardmarketProduct(product);
  if (isCard) badge = '<span class="badge badge-unknown">Carta</span>';

  // Sotto il prezzo: la data dell'ultimo aggiornamento automatico del prezzo
  let priceNote = '';
  if (product.source === 'amazon' && product.last_checked_at) {
    priceNote = `Prezzo aggiornato il ${formatDate(product.last_checked_at)}`;
  }
  if (isCard && product.price !== null && product.last_checked_at && cardPriceIsAutomatic(product)) {
    priceNote = `Prezzo medio Cardmarket del ${formatDate(product.last_checked_at)}`;
  }

  return `
    <article class="card ${product.is_available === false ? 'card-unavailable' : ''}">
      <div class="card-image">
        ${image ? `<img src="${escapeHtml(image)}" alt="" loading="lazy">` : '<div class="no-image">🎁</div>'}
      </div>
      <div class="card-body">
        <div class="card-meta">
          <span class="shop">${escapeHtml(shop)}</span>
          ${badge}
        </div>
        <h2 class="card-title">${escapeHtml(title)}</h2>
        ${product.note ? `<p class="card-note">${escapeHtml(product.note)}</p>` : ''}
        <div class="card-tags">
          ${product.tags.map((t) => `<span class="tag">#${escapeHtml(t)}</span>`).join('')}
        </div>
        <div class="card-footer">
          <div>
            <div class="price">${escapeHtml(formatPrice(product.price, product.currency))}</div>
            ${priceNote ? `<div class="price-note">${escapeHtml(priceNote)}</div>` : ''}
          </div>
          ${link ? `
          <div class="card-actions">
            <button type="button" class="button button-secondary" data-copy-link="${escapeHtml(link)}" title="Copia il link del prodotto">🔗 Copia link</button>
            <a class="button" href="${escapeHtml(link)}" target="_blank" rel="noopener sponsored">Vedi prodotto</a>
          </div>` : ''}
        </div>
      </div>
    </article>`;
}
