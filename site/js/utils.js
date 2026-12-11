// =====================================================================
//  FUNZIONI DI UTILITÀ
//  Piccole funzioni riutilizzate sia dalla pagina pubblica sia dall'admin.
// =====================================================================

import { CONFIG } from './config.js';

/** Formatta un prezzo in stile italiano, es. 19.9 -> "19,90 €". */
export function formatPrice(price, currency = 'EUR') {
  if (price === null || price === undefined) return '';
  return new Intl.NumberFormat('it-IT', { style: 'currency', currency }).format(price);
}

/** Formatta una data, es. "10/12/26, 14:00". */
export function formatDate(isoString) {
  if (!isoString) return '';
  return new Date(isoString).toLocaleString('it-IT', { dateStyle: 'short', timeStyle: 'short' });
}

/**
 * Protegge il testo prima di inserirlo nell'HTML.
 * Senza questa funzione un titolo come "<script>..." verrebbe eseguito.
 */
export function escapeHtml(text) {
  return String(text ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

/** Restituisce l'URL solo se è un normale link http/https, altrimenti stringa vuota. */
export function safeUrl(url) {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? parsed.href : '';
  } catch {
    return '';
  }
}

/** true se il link è di Amazon (anche i link brevi amzn.to / amzn.eu / a.co). */
export function isAmazonUrl(url) {
  try {
    const host = new URL(url).hostname.toLowerCase();
    return /(^|\.)amazon\.[a-z.]+$/.test(host) || ['amzn.to', 'amzn.eu', 'a.co'].includes(host);
  } catch {
    return false;
  }
}

/**
 * Estrae l'ASIN (il codice di 10 caratteri del prodotto) da un link Amazon.
 * Es. https://www.amazon.it/qualcosa/dp/B0ABCDEF12?ref=... -> "B0ABCDEF12"
 * Per i link brevi (amzn.to/...) restituisce null: l'ASIN lo ricava poi
 * l'aggiornatore automatico seguendo il reindirizzamento.
 */
export function extractAsin(url) {
  const match = String(url).match(/\/(?:dp|gp\/product|gp\/aw\/d|product)\/([A-Z0-9]{10})(?:[/?#]|$)/i);
  return match ? match[1].toUpperCase() : null;
}

// ---------------------------------------------------------------------
// Carte Cardmarket
// (le stesse funzioni ci sono in updater/lib/cardmarket.js)
// ---------------------------------------------------------------------

/**
 * I giochi di carte per cui l'aggiornatore trova immagine e prezzo da solo
 * (vedi updater/lib/cards.js). Per gli altri si inseriscono a mano.
 */
export const CARD_GAMES = {
  Magic: { label: 'Magic', database: 'Scryfall', price: true },
  Pokemon: { label: 'Pokémon', database: 'TCGdex', price: true },
  YuGiOh: { label: 'Yu-Gi-Oh!', database: 'YGOPRODeck', price: false }, // solo l'immagine
};

/** true se il link è di Cardmarket. */
export function isCardmarketUrl(url) {
  try {
    return /(^|\.)cardmarket\.com$/i.test(new URL(url).hostname);
  } catch {
    return false;
  }
}

/** true se il prodotto è una carta di Cardmarket. */
export function isCardmarketProduct(product) {
  return product.source === 'external' && isCardmarketUrl(product.url);
}

/**
 * Legge un link Cardmarket, es.
 *   https://www.cardmarket.com/it/Pokemon/Products/Singles/Evolutions/Charizard-V1-EVO11
 * -> { game: 'Pokemon', isSingle: true, expansion: 'Evolutions', name: 'Charizard',
 *      code: 'EVO11', title: 'Charizard (Evolutions)' }
 * Restituisce null se non è un link Cardmarket.
 */
export function parseCardmarketUrl(url) {
  if (!isCardmarketUrl(url)) return null;

  // Le parti del percorso, es. ['it', 'Pokemon', 'Products', 'Singles', 'Evolutions', 'Charizard-V1-EVO11']
  const parts = new URL(url).pathname.split('/').filter(Boolean).map(decodeURIComponent);
  const productsIndex = parts.indexOf('Products');
  if (productsIndex === -1) return null;

  const game = parts[productsIndex - 1] ?? '';
  const category = parts[productsIndex + 1] ?? ''; // "Singles" = carte singole
  const expansionSlug = parts[productsIndex + 2] ?? '';
  const cardSlug = parts[productsIndex + 3] ?? '';

  const { name, code } = splitCardSlug(cardSlug);
  const expansion = expansionSlug.replaceAll('-', ' ');
  const title = name ? (expansion ? `${name} (${expansion})` : name) : expansion;

  return { game, isSingle: category === 'Singles' && name !== '', expansion, name, code, title };
}

/**
 * Separa il nome della carta da versione e codice finali:
 *   "Charizard-V1-EVO11" -> nome "Charizard", codice "EVO11"
 *   "Dark-Magician-V-1"  -> nome "Dark Magician", codice ""
 */
function splitCardSlug(slug) {
  const tokens = slug.split('-').filter(Boolean);
  const nameTokens = [];
  let index = 0;

  for (; index < tokens.length; index++) {
    const token = tokens[index];
    const next = tokens[index + 1] ?? '';

    // Versione: "V1", oppure "V" seguito da un numero ("V-1")
    const isVersion = /^V\d+$/.test(token) || (token === 'V' && /^\d+$/.test(next));
    // Codice della carta: lettere MAIUSCOLE con numeri (es. "EVO11"),
    // oppure maiuscole seguite da un numero (es. "CELBS" + "4")
    const isCode =
      index > 0 && /^[A-Z0-9]+$/.test(token) && /[A-Z]/.test(token) && (/\d/.test(token) || /^\d+$/.test(next));

    if (isVersion || isCode) break;
    nameTokens.push(token);
  }

  const rest = tokens.slice(index).join('-');
  const code = rest.replace(/^V-?\d+-?/, ''); // toglie la versione, resta il codice

  return { name: nameTokens.join(' '), code };
}

/**
 * Il link da mostrare ai visitatori.
 * Per Amazon costruisce un link pulito (aggiungendo il tag affiliato, se c'è).
 */
export function productLink(product) {
  if (product.source === 'amazon' && product.asin) {
    const link = `https://${CONFIG.amazonDomain}/dp/${product.asin}`;
    return CONFIG.amazonPartnerTag ? `${link}?tag=${encodeURIComponent(CONFIG.amazonPartnerTag)}` : link;
  }
  return safeUrl(product.url);
}

/** Trasforma "Libri, casa,  LIBRI" in ["libri", "casa"]. */
export function parseTags(text) {
  const tags = String(text)
    .split(',')
    .map((tag) => tag.trim().toLowerCase())
    .filter((tag) => tag !== '');
  return [...new Set(tags)]; // Set elimina i doppioni
}
