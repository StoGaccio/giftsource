// =====================================================================
//  REPORT "COSE DA FARE"
//  Un breve elenco di quello che puoi sistemare a mano (traduzioni,
//  immagini e prezzi mancanti, prodotti doppi...). Si calcola a ogni
//  aggiornamento e si aggiunge in fondo a ogni messaggio Telegram, così
//  è sempre aggiornato. Le stesse regole sono nel pannello admin
//  (site/js/utils.js): se ne cambi una, cambia anche l'altra.
// =====================================================================

import { extractAsin } from './amazon.js';
import { isCardmarketUrl, parseCardmarketUrl } from './cardmarket.js';
import { CARD_DATABASES } from './cards.js';
import { detectShop, hasEbayKeys, itemIdFromUrl } from './shops.js';

// Yu-Gi-Oh!: dal database arriva solo l'immagine, il prezzo no
const CARD_GAMES_WITH_PRICE = ['Magic', 'Pokemon'];

/**
 * Prepara l'elenco delle cose da fare.
 * `tables` = { tagTranslations, siteInfo }: null se la tabella non esiste ancora.
 * Restituisce un array di righe di testo semplice (vuoto = niente da fare).
 */
export function buildTodoList(products, { tagTranslations, siteInfo }) {
  const todo = [];

  // Nuove tabelle non ancora create in Supabase
  if (tagTranslations === null || siteInfo === null) {
    todo.push("Esegui in Supabase l'SQL delle nuove tabelle (traduzioni e \"Buono a sapersi\")");
  }

  // Traduzioni in inglese mancanti (si inseriscono in admin › Da tradurre)
  const toTranslate = [];
  if (tagTranslations) {
    const translated = new Set(tagTranslations.map((row) => row.tag));
    const tags = new Set(products.flatMap((p) => p.tags ?? []));
    const missingTags = [...tags].filter((tag) => !translated.has(tag)).length;
    if (missingTags > 0) toTranslate.push(`${missingTags} tag`);
  }
  const missingNotes = products.filter((p) => p.note && !p.note_en).length;
  if (missingNotes > 0) toTranslate.push(`${missingNotes} ${missingNotes === 1 ? 'nota' : 'note'}`);
  if (siteInfo) {
    const missingInfo = siteInfo.filter((row) => !row.label_en || !row.value_en).length;
    if (missingInfo > 0) toTranslate.push(`${missingInfo} ${missingInfo === 1 ? 'voce' : 'voci'} di "Buono a sapersi"`);
  }
  if (toTranslate.length > 0) todo.push(`Da tradurre in inglese: ${toTranslate.join(', ')} (admin › Da tradurre)`);

  // Immagini e prezzi da inserire a mano
  const missingImages = products.filter(imageIsMissing).length;
  if (missingImages > 0) todo.push(`${countText(missingImages, 'prodotto', 'prodotti')} senza immagine`);
  const missingPrices = products.filter(priceIsMissing).length;
  if (missingPrices > 0) todo.push(`${countText(missingPrices, 'prodotto', 'prodotti')} senza prezzo da inserire a mano`);

  // Prodotti doppi
  const duplicates = countDuplicates(products);
  if (duplicates > 0) todo.push(`${countText(duplicates, 'prodotto è', 'prodotti sono')} nella lista più di una volta`);

  // Chiavi delle API di eBay
  if (!hasEbayKeys()) todo.push('Registrati come sviluppatore su eBay e metti le chiavi nei Secrets di GitHub');

  return todo;
}

/** "1 prodotto" / "3 prodotti". */
function countText(count, singular, plural) {
  return `${count} ${count === 1 ? singular : plural}`;
}

/** true se il prodotto è un'idea "solo testo", senza link. */
function isTextOnly(product) {
  return product.source === 'external' && !product.url;
}

/** La carta di un link Cardmarket, se è una carta singola di un gioco supportato. */
function supportedCard(product) {
  if (!product.url || !isCardmarketUrl(product.url)) return null;
  const card = parseCardmarketUrl(product.url);
  return card?.isSingle && CARD_DATABASES[card.game] ? card : null;
}

/**
 * Immagine mancante: la stessa regola del pannello admin (imageIsMissing in
 * site/js/utils.js). Per chi la riceve da solo, solo dopo il primo controllo.
 */
function imageIsMissing(product) {
  if (product.image_url || isTextOnly(product)) return false;
  const automaticShop = ['ebay', 'aliexpress'].includes(detectShop(product.url)); // Etsy si gestisce a mano
  const arrivesByItself = product.source === 'amazon' || automaticShop || Boolean(supportedCard(product));
  return !arrivesByItself || Boolean(product.last_checked_at);
}

/**
 * Prezzo mancante. Non conta Amazon (il prezzo arriva da solo, e se il
 * prodotto è esaurito resta senza) e le idee "solo testo" (il prezzo lì
 * è facoltativo). Per eBay e le carte con prezzo, solo dopo il primo controllo.
 */
function priceIsMissing(product) {
  if (product.price !== null || product.source === 'amazon' || isTextOnly(product)) return false;
  const card = supportedCard(product);
  const arrivesByItself =
    (detectShop(product.url) === 'ebay' && hasEbayKeys()) || Boolean(card && CARD_GAMES_WITH_PRICE.includes(card.game));
  return !arrivesByItself || Boolean(product.last_checked_at);
}

/** Quanti prodotti in più ci sono rispetto a una lista senza doppi. */
function countDuplicates(products) {
  const seen = new Map(); // impronta -> quante volte
  for (const product of products) {
    const key = fingerprint(product);
    if (key) seen.set(key, (seen.get(key) ?? 0) + 1);
  }
  // Ogni prodotto che compare N volte conta come 1 prodotto doppio
  return [...seen.values()].filter((count) => count > 1).length;
}

/**
 * Prodotti doppi con tag diversi, in cui almeno una copia è stata aggiunta
 * dopo `since` (cioè dopo l'aggiornamento precedente): così ogni caso si
 * segnala una volta sola, e i doppi che c'erano già non si segnalano mai.
 * Tag diversi sullo stesso link di solito vogliono dire che è stato
 * incollato il link sbagliato. Restituisce un array di gruppi di prodotti.
 */
export function findSuspiciousDuplicates(products, since) {
  const groups = new Map(); // impronta -> prodotti
  for (const product of products) {
    if (!product.url) continue; // le idee "solo testo" non hanno link
    const key = fingerprint(product);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(product);
  }

  return [...groups.values()].filter((group) => {
    const isNew = group.some((product) => new Date(product.created_at) > since);
    // C'è almeno una coppia di copie con tag diversi?
    const differentTags = group.some((a) => group.some((b) => tagsDiffer(a.tags, b.tags)));
    return group.length > 1 && isNew && differentTags;
  });
}

/** true se due prodotti hanno tag diversi (e tutti e due ne hanno): la stessa regola di site/js/utils.js. */
function tagsDiffer(tagsA, tagsB) {
  const a = [...new Set(tagsA ?? [])].sort().join('|');
  const b = [...new Set(tagsB ?? [])].sort().join('|');
  return a !== '' && b !== '' && a !== b;
}

/** L'"impronta" di un prodotto: la stessa di productFingerprint in site/js/utils.js. */
function fingerprint(product) {
  if (product.source === 'amazon') {
    const asin = product.asin || extractAsin(product.url ?? '');
    if (asin) return `amazon:${asin}`;
  }
  if (!product.url) {
    return product.title ? `testo:${product.title.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim()}` : null;
  }
  const shop = detectShop(product.url);
  const id = itemIdFromUrl(product.url);
  if (shop && id) return `${shop}:${id}`;
  try {
    const url = new URL(product.url);
    const host = url.hostname.toLowerCase().replace(/^www\./, '');
    const path = decodeURIComponent(url.pathname).replace(/\/+$/, '').toLowerCase();
    return `link:${host}${path}`;
  } catch {
    return `link:${product.url.toLowerCase()}`;
  }
}
