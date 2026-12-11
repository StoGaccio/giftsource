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
