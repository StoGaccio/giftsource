// =====================================================================
//  FUNZIONI DI UTILITÀ
//  Piccole funzioni riutilizzate sia dalla pagina pubblica sia dall'admin.
// =====================================================================

import { CONFIG } from './config.js';

/**
 * Formatta un prezzo, es. 19.9 -> "19,90 €".
 * `locale` è la lingua: 'it-IT' (predefinita) oppure 'en-GB' per l'inglese.
 */
export function formatPrice(price, currency = 'EUR', locale = 'it-IT') {
  if (price === null || price === undefined) return '';
  return new Intl.NumberFormat(locale, { style: 'currency', currency: currency || 'EUR' }).format(price);
}

/** Formatta una data, es. "10/12/26, 14:00". */
export function formatDate(isoString, locale = 'it-IT') {
  if (!isoString) return '';
  return new Date(isoString).toLocaleString(locale, { dateStyle: 'short', timeStyle: 'short' });
}

// ---------------------------------------------------------------------
// Valute
// ---------------------------------------------------------------------

/**
 * Le valute che si possono scegliere per i prezzi (solo le principali).
 * Per aggiungerne una: scrivi qui il suo codice di 3 lettere e il nome,
 * e aggiungi lo stesso codice in updater/lib/exchange-rates.js.
 */
export const CURRENCIES = {
  EUR: 'Euro (€)',
  USD: 'Dollaro USA ($)',
  GBP: 'Sterlina (£)',
  CHF: 'Franco svizzero (CHF)',
  JPY: 'Yen giapponese (¥)',
  CNY: 'Yuan cinese (CN¥)',
};

/**
 * Converte un prezzo in euro con i tassi di cambio (tabella exchange_rates).
 * `rates` è un oggetto come { USD: 1.05, GBP: 0.83 } (quanti ne vale 1 €).
 * Restituisce null se manca il prezzo o il tasso.
 */
export function toEuro(price, currency, rates) {
  if (price === null || price === undefined) return null;
  if (!currency || currency === 'EUR') return Number(price);
  const perEuro = rates?.[currency];
  return perEuro ? Number(price) / perEuro : null;
}

// ---------------------------------------------------------------------
// Link
// ---------------------------------------------------------------------

/**
 * Aggiunge "https://" ai link scritti senza, es. "www.ikea.it/x" -> "https://www.ikea.it/x".
 * I link che hanno già http:// o https:// restano come sono.
 */
export function normalizeUrl(text) {
  const url = String(text ?? '').trim();
  if (url === '') return '';
  if (/^https?:\/\//i.test(url)) return url;
  // "//www.sito.it" (senza protocollo ma con le barre) -> "https://www.sito.it"
  return `https://${url.replace(/^\/+/, '')}`;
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
  if (!url) return '';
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

// ---------------------------------------------------------------------
// Negozi riconosciuti dal link
// (la stessa lista c'è in updater/lib/shops.js)
// ---------------------------------------------------------------------

/**
 * I negozi "predefiniti": riconosciuti dal link, con il nome del negozio
 * automatico e (dove possibile) i dati letti dall'aggiornatore.
 *   auto: cosa arriva da solo con l'aggiornamento automatico
 */
export const SHOPS = {
  amazon: { label: 'Amazon', example: 'https://www.amazon.it/dp/...', auto: 'titolo, prezzo, immagine e disponibilità' },
  ebay: { label: 'eBay', example: 'https://www.ebay.it/itm/...', auto: 'titolo, prezzo, immagine e disponibilità (con le chiavi API di eBay)' },
  // Etsy blocca l'aggiornatore e per la sua API serve un negozio Etsy: i dati si inseriscono a mano
  etsy: { label: 'Etsy', example: 'https://www.etsy.com/it/listing/...', auto: '' },
  aliexpress: { label: 'AliExpress', example: 'https://it.aliexpress.com/item/....html', auto: 'titolo e immagine (il prezzo inseriscilo tu)' },
  cardmarket: { label: 'Cardmarket', example: 'https://www.cardmarket.com/it/Pokemon/Products/Singles/...', auto: '' },
};

/** Il negozio predefinito di un link ('amazon', 'ebay', 'etsy', 'aliexpress', 'cardmarket') o null. */
export function detectShop(url) {
  if (isAmazonUrl(url)) return 'amazon';
  if (isCardmarketUrl(url)) return 'cardmarket';
  let host;
  try {
    host = new URL(url).hostname.toLowerCase();
  } catch {
    return null;
  }
  if (/(^|\.)ebay\.[a-z.]+$/.test(host)) return 'ebay';
  if (/(^|\.)etsy\.com$/.test(host)) return 'etsy';
  if (/(^|\.)aliexpress\.[a-z.]+$/.test(host)) return 'aliexpress';
  return null;
}

/** Il nome del negozio da mostrare per un prodotto. */
export function shopName(product) {
  if (product.source === 'amazon') return 'Amazon';
  return product.shop_name || '';
}

/** true se il prodotto è un'idea "solo testo", senza link. */
export function isTextOnly(product) {
  return product.source === 'external' && !product.url;
}

/**
 * true se il prodotto non ha l'immagine e non la riceverà da solo,
 * quindi va aggiunta a mano. Amazon, eBay, AliExpress e le carte dei
 * giochi supportati la ricevono dall'aggiornatore: per loro lo diciamo
 * solo dopo il primo aggiornamento (last_checked_at), se l'immagine non
 * è arrivata. Etsy si gestisce a mano. Le idee "solo testo" non ne hanno bisogno.
 * (La stessa regola è in updater/lib/todo.js, per il report su Telegram.)
 */
export function imageIsMissing(product) {
  if (product.image_url || isTextOnly(product)) return false;

  const card = isCardmarketProduct(product) ? parseCardmarketUrl(product.url) : null;
  const automaticShop = ['eBay', 'AliExpress'].includes(product.shop_name);
  const arrivesByItself = product.source === 'amazon' || automaticShop || Boolean(card?.isSingle && CARD_GAMES[card.game]);

  return !arrivesByItself || Boolean(product.last_checked_at);
}

/**
 * Una "impronta" del prodotto per riconoscere i doppioni: due prodotti con
 * la stessa impronta sono lo stesso prodotto, anche se i link sono scritti
 * in modo diverso (con o senza www, con parametri di tracciamento…).
 *   Amazon -> l'ASIN; eBay, Etsy, AliExpress -> il numero dell'oggetto;
 *   altri negozi -> sito + percorso; solo testo -> il titolo.
 */
export function productFingerprint(product) {
  if (product.source === 'amazon') {
    const asin = product.asin || extractAsin(product.url ?? '');
    if (asin) return `amazon:${asin}`;
  }
  if (!product.url) return product.title ? `testo:${normalizeText(product.title)}` : null;

  const url = String(product.url);
  const ebay = url.match(/ebay\.[a-z.]+\/itm\/(?:[^/?#]+\/)?(\d{9,})/i);
  if (ebay) return `ebay:${ebay[1]}`;
  const etsy = url.match(/etsy\.com\/(?:[a-z-]+\/)?listing\/(\d+)/i);
  if (etsy) return `etsy:${etsy[1]}`;
  const ali = url.match(/aliexpress\.[a-z.]+\/item\/(\d+)/i);
  if (ali) return `aliexpress:${ali[1]}`;

  try {
    const parsed = new URL(url);
    const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
    const path = decodeURIComponent(parsed.pathname).replace(/\/+$/, '').toLowerCase();
    return `link:${host}${path}`;
  } catch {
    return `link:${url.toLowerCase()}`;
  }
}

/** Testo semplificato per confronti e ricerche: minuscolo, senza accenti e spazi doppi. */
export function normalizeText(text) {
  return String(text ?? '')
    .toLowerCase()
    .normalize('NFD') // separa le lettere dagli accenti...
    .replace(/[̀-ͯ]/g, '') // ...e toglie gli accenti
    .replace(/\s+/g, ' ')
    .trim();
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

// ---------------------------------------------------------------------
// Tag
// ---------------------------------------------------------------------

/**
 * Un tag "pulito": minuscolo e senza spazi doppi, es. "  Giochi  DA tavolo" -> "giochi da tavolo".
 * Così "Libri" e "libri" sono sempre lo stesso tag.
 */
export function normalizeTag(tag) {
  return String(tag ?? '').toLowerCase().replace(/\s+/g, ' ').trim();
}

/** Trasforma "Libri, casa,  LIBRI" in ["libri", "casa"]. */
export function parseTags(text) {
  const tags = String(text).split(',').map(normalizeTag).filter((tag) => tag !== '');
  return [...new Set(tags)]; // Set elimina i doppioni
}

/**
 * true se due prodotti doppi hanno tag diversi (e tutti e due ne hanno):
 * di solito vuol dire che è stato incollato il link sbagliato.
 * (La stessa regola è in updater/lib/todo.js, per l'avviso su Telegram.)
 */
export function tagsDiffer(tagsA, tagsB) {
  const a = [...new Set(tagsA ?? [])].sort().join('|');
  const b = [...new Set(tagsB ?? [])].sort().join('|');
  return a !== '' && b !== '' && a !== b;
}

/** Prima lettera maiuscola di ogni parola, es. "giochi da tavolo" -> "Giochi Da Tavolo". */
export function titleCase(text) {
  return String(text ?? '').replace(/(^|[\s\-/(])(\p{L})/gu, (_, before, letter) => before + letter.toUpperCase());
}

/**
 * Quante modifiche servono per passare da una parola all'altra: lettere
 * aggiunte, tolte, cambiate o scambiate di posto (es. "libir" -> "libri" = 1,
 * "cucinna" -> "cucina" = 1). Serve a suggerire il tag giusto quando ne
 * scrivi uno sbagliato.
 * d[i][j] = modifiche per trasformare le prime i lettere di a nelle prime j di b.
 */
export function editDistance(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;

  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(
        d[i - 1][j] + 1, // lettera tolta
        d[i][j - 1] + 1, // lettera aggiunta
        d[i - 1][j - 1] + cost, // lettera cambiata (o uguale)
      );
      // Due lettere vicine scambiate di posto ("ir" invece di "ri")
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
      }
    }
  }
  return d[a.length][b.length];
}
