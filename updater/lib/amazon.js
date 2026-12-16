// =====================================================================
//  AMAZON: LETTURA DELLE PAGINE PRODOTTO ("scraper")
//  Non usiamo un'API: l'aggiornatore scarica la pagina del prodotto,
//  come farebbe un browser, e ne legge titolo, prezzo, immagine e
//  disponibilità.
//
//  Da sapere:
//   - Amazon a volte capisce che non è una persona e mostra un captcha
//     ("bloccato"). In quel caso NON cambiamo nulla: si riprova al giro dopo.
//   - Se Amazon cambia la struttura delle sue pagine, i punti di riferimento
//     cercati nella pagina (es. id="productTitle") potrebbero non funzionare
//     più. Sono tutti raccolti nella sezione 3, così si correggono facilmente.
//   - I server di GitHub sono in America: prima di leggere le pagine
//     indichiamo ad Amazon un CAP italiano (sezione 1b), altrimenti molti
//     prodotti risulterebbero "non disponibili" perché non spediti negli USA.
//   - Le condizioni d'uso di Amazon vietano la lettura automatica delle
//     pagine: va bene per una lista personale, con poche richieste (vedi README).
// =====================================================================

import { mkdirSync, writeFileSync } from 'node:fs';
import { config } from './config.js';

// Dove salvare le pagine con problemi (solo se config.amazon.savePages è attivo).
// L'indirizzo è calcolato a partire da questo file: updater/pagine-amazon
const PAGES_FOLDER = new URL('../pagine-amazon/', import.meta.url);

const TIMEOUT_MS = 20_000;

// Pausa casuale tra una pagina e l'altra: richieste poche e distanziate
// riducono la probabilità di essere bloccati.
const MIN_PAUSE_MS = 3_000;
const MAX_PAUSE_MS = 6_000;

// Dopo questi blocchi di fila ci fermiamo: insistere peggiorerebbe le cose.
// (Dai server di GitHub circa una pagina su due è bloccata, a caso:
// con un numero troppo basso ci fermeremmo quasi sempre.)
const MAX_BLOCKS_IN_A_ROW = 5;

// Le "intestazioni" che manda un normale browser Chrome su Windows.
// Se i blocchi aumentano, prova ad aggiornare il numero di versione di Chrome.
const BROWSER_HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36',
  Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
  'Accept-Language': 'it-IT,it;q=0.9,en;q=0.8',
};

// Intestazioni in più per le richieste che una pagina fa "da sola" (in
// JavaScript), come l'apertura del riquadro "Aggiorna posizione".
const AJAX_HEADERS = { 'X-Requested-With': 'XMLHttpRequest', Accept: 'text/html,*/*' };

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const randomBetween = (min, max) => min + Math.random() * (max - min);

// I "cookie" ricevuti da Amazon. Come fa un browser, li rimandiamo a ogni
// richiesta: è così che Amazon si ricorda il CAP di consegna scelto.
// Valgono solo per un giro di aggiornamento (al giro dopo si ricomincia).
const cookies = new Map();

/** Scarica un indirizzo di Amazon (es. "/dp/B0C4YNQMFF") mandando e salvando i cookie. */
async function amazonFetch(path, { headers = {}, ...options } = {}) {
  const allHeaders = { ...BROWSER_HEADERS, ...headers };
  if (cookies.size > 0) allHeaders.Cookie = [...cookies].map(([name, value]) => `${name}=${value}`).join('; ');

  const response = await fetch(`https://${config.amazon.domain}${path}`, {
    ...options,
    headers: allHeaders,
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });

  // Ogni cookie arriva come "nome=valore; altre informazioni": teniamo nome e valore
  for (const cookie of response.headers.getSetCookie()) {
    const pair = cookie.split(';')[0];
    const equals = pair.indexOf('=');
    cookies.set(pair.slice(0, equals), pair.slice(equals + 1));
  }
  return response;
}

// ---------------------------------------------------------------------
// 1. Lettura di più prodotti
// ---------------------------------------------------------------------

/**
 * Legge da Amazon i dati di una lista di ASIN, uno alla volta.
 * Restituisce una Map: ASIN -> risultato (vedi readProduct qui sotto).
 * Gli ASIN saltati (dopo troppi blocchi di fila) NON sono nella Map.
 */
export async function readAmazonProducts(asins) {
  const results = new Map();
  let blocksInARow = 0;

  for (const [index, asin] of asins.entries()) {
    if (blocksInARow >= MAX_BLOCKS_IN_A_ROW) {
      console.warn(`[amazon] ${MAX_BLOCKS_IN_A_ROW} blocchi di fila: salto gli altri ${asins.length - index} prodotti`);
      break;
    }
    if (index > 0) await sleep(randomBetween(MIN_PAUSE_MS, MAX_PAUSE_MS));

    const result = await readProduct(asin);
    console.log(`[amazon] ${asin} -> ${result.outcome}: ${result.message}`);
    results.set(asin, result);

    blocksInARow = result.outcome === 'bloccato' ? blocksInARow + 1 : 0;
  }

  // Secondo tentativo per:
  //  - le pagine bloccate: dai server di GitHub i blocchi arrivano soprattutto
  //    all'inizio del giro; dopo qualche pagina letta Amazon "conosce" la
  //    sessione (grazie ai cookie) e di solito le lascia passare
  //  - le pagine lette prima che il CAP fosse impostato ("non verificabile")
  const retry = [...results]
    .filter(([, result]) => result.outcome === 'bloccato' || result.unverifiable)
    .map(([asin]) => asin);
  const someRead = [...results.values()].some((result) => result.outcome === 'letto');
  if (retry.length > 0 && someRead) {
    console.log(`[amazon] secondo tentativo per ${retry.length} pagine`);
    for (const asin of retry) {
      await sleep(randomBetween(MIN_PAUSE_MS, MAX_PAUSE_MS));
      const result = await readProduct(asin);
      console.log(`[amazon] ${asin} -> ${result.outcome}: ${result.message} (secondo tentativo)`);
      results.set(asin, result);
    }
  }

  return results;
}

// ---------------------------------------------------------------------
// 1b. CAP di consegna
//     Facciamo quello che fai tu nel browser: "Aggiorna posizione" in alto
//     a sinistra, scrivi il CAP, "Applica".
//     Si fa solo quando serve: la prima volta che una pagina prodotto dice
//     che la consegna è all'estero (vedi readProduct). Da lì in poi Amazon
//     se lo ricorda grazie ai cookie, fino alla fine del giro.
// ---------------------------------------------------------------------

// Quante volte, al massimo, proviamo a impostare il CAP in un giro
let zipAttemptsLeft = 3;

/**
 * Imposta il CAP di config.amazon.zipCode partendo da una pagina prodotto
 * appena scaricata (contiene i codici necessari). true se è riuscito.
 */
async function setDeliveryZip(pageHtml) {
  const zip = config.amazon.zipCode;
  if (!zip || zipAttemptsLeft <= 0) return false;
  zipAttemptsLeft--;

  try {
    const problem = await trySetDeliveryZip(pageHtml, zip);
    if (!problem) {
      console.log(`[amazon] CAP di consegna impostato: ${zip}`);
      return true;
    }
    console.warn(`[amazon] CAP non impostato: ${problem}`);
  } catch (error) {
    console.warn(`[amazon] CAP non impostato: ${error.message}`);
  }
  return false;
}

/** I tre passi per impostare il CAP. Restituisce null se è andato tutto bene, altrimenti cosa non ha funzionato. */
async function trySetDeliveryZip(pageHtml, zip) {
  // 1. La pagina prodotto contiene il codice di sicurezza del riquadro
  //    "Aggiorna posizione" e l'indirizzo per aprirlo
  const page = decodeEntities(pageHtml);
  const pageToken = firstMatch(page, PATTERNS.zipPageToken);
  const boxPath = firstMatch(page, PATTERNS.zipBoxPath);
  if (!pageToken || !boxPath) return 'passo 1, codici non trovati nella pagina prodotto';
  await sleep(randomBetween(1_000, 2_000)); // come una persona che fa clic

  // 2. Apriamo il riquadro: contiene un secondo codice, quello per salvare il CAP
  const boxResponse = await amazonFetch(boxPath, { headers: { ...AJAX_HEADERS, 'anti-csrftoken-a2z': pageToken } });
  const saveToken = firstMatch(await boxResponse.text(), PATTERNS.zipSaveToken);
  if (!saveToken) return `passo 2, riquadro senza codice (risposta ${boxResponse.status})`;
  await sleep(randomBetween(1_000, 2_000));

  // 3. Mandiamo il CAP, come quando premi "Applica"
  const response = await amazonFetch('/portal-migration/hz/glow/address-change?actionSource=glow', {
    method: 'POST',
    headers: { ...AJAX_HEADERS, 'anti-csrftoken-a2z': saveToken, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      locationType: 'LOCATION_INPUT',
      zipCode: zip,
      deviceType: 'web',
      storeContext: 'generic',
      pageType: 'Detail',
      actionSource: 'glow',
    }),
  });
  // Amazon risponde con un oggetto JSON: "successful": 1 vuol dire fatto
  const answer = await response.json().catch(() => null);
  return answer?.successful === 1 ? null : `passo 3, CAP rifiutato (risposta ${response.status})`;
}

// ---------------------------------------------------------------------
// 2. Lettura di un prodotto
// ---------------------------------------------------------------------

/**
 * Scarica e legge la pagina di un prodotto. Restituisce un oggetto con:
 *   outcome: 'letto'    -> pagina letta correttamente
 *            'bloccato' -> Amazon ha mostrato un captcha
 *            'errore'   -> pagina non scaricata o non riconosciuta
 *   message: testo leggibile (es. "Disponibilità immediata")
 *   e, solo se 'letto': title, imageUrl, price, currency, isAvailable
 *     (isAvailable: true / false / null = "non si capisce, non cambiare nulla")
 */
async function readProduct(asin) {
  let response;
  let html;
  let result;
  try {
    response = await amazonFetch(`/dp/${asin}`);
    html = await response.text();
    result = interpretPage(response, html);

    // Amazon crede che la consegna sia all'estero: impostiamo il CAP
    // italiano usando questa pagina, poi la scarichiamo di nuovo
    if (result.unverifiable && (await setDeliveryZip(html))) {
      await sleep(randomBetween(1_000, 2_000));
      response = await amazonFetch(`/dp/${asin}`);
      html = await response.text();
      result = interpretPage(response, html);
    }
  } catch (error) {
    const reason = error.name === 'TimeoutError' ? 'timeout' : error.message;
    return { outcome: 'errore', message: `Amazon non raggiungibile (${reason})` };
  }

  // Pagina letta male o prodotto "non disponibile": se richiesto, la salviamo
  // per poterla guardare con calma (vedi config.amazon.savePages)
  const looksWrong = result.outcome !== 'letto' || result.isAvailable !== true;
  if (config.amazon.savePages && looksWrong) savePage(asin, html, result);

  return result;
}

/** Decide cosa contiene la pagina scaricata: prodotto, captcha, errore… */
function interpretPage(response, html) {
  // Pagina "non trovata": il prodotto è stato tolto da Amazon
  if (response.status === 404) {
    return { outcome: 'letto', isAvailable: false, message: 'Prodotto non più presente su Amazon', title: null, imageUrl: null, price: null };
  }

  if (isCaptchaPage(response, html)) {
    return { outcome: 'bloccato', message: 'Amazon ha bloccato il controllo automatico' };
  }

  if (!response.ok) {
    return { outcome: 'errore', message: `Amazon ha risposto con il codice ${response.status}` };
  }

  return parseProductPage(html);
}

/** Salva la pagina in updater/pagine-amazon/ASIN.html (con l'esito scritto in cima). */
function savePage(asin, html, result) {
  try {
    mkdirSync(PAGES_FOLDER, { recursive: true });
    // Il commento in cima dice cosa ha capito l'aggiornatore; il browser non lo mostra
    const note = `<!-- ${asin}: ${result.outcome} – ${result.message.replaceAll('--', '-')} -->\n`;
    writeFileSync(new URL(`${asin}.html`, PAGES_FOLDER), note + html);
    console.log(`[amazon] ${asin}: pagina salvata in updater/pagine-amazon`);
  } catch (error) {
    // Il salvataggio serve solo per controllare: se non riesce, si va avanti
    console.warn(`[amazon] ${asin}: pagina non salvata (${error.message})`);
  }
}

/** La pagina è il captcha "Non sono un robot" invece del prodotto? */
function isCaptchaPage(response, html) {
  // 503 = "servizio non disponibile", la risposta tipica di Amazon ai bot;
  // validateCaptcha = l'indirizzo del modulo del captcha. Compare sia nel
  // captcha con le lettere (/errors/validateCaptcha) sia nella pagina
  // "Fai clic sul pulsante qui sotto per continuare a fare acquisti"
  // (/errors_page/validateCaptcha).
  return response.status === 503 || html.includes('validateCaptcha');
}

// ---------------------------------------------------------------------
// 3. Lettura dei dati dalla pagina
//    Qui sotto ci sono i "punti di riferimento" cercati nell'HTML della
//    pagina Amazon. Se un giorno smettono di funzionare, si cambia qui.
// ---------------------------------------------------------------------

const PATTERNS = {
  // Titolo: <span id="productTitle" ...> Nome del prodotto </span>
  title: /<span[^>]*id="productTitle"[^>]*>([\s\S]*?)<\/span>/,

  // Prezzo nel campo nascosto del pulsante "Aggiungi al carrello":
  // <input type="hidden" name="items[0.base][customerVisiblePrice][amount]" value="224.99">
  hiddenPrice: /name="items\[0\.base\]\[customerVisiblePrice\]\[amount\]"[^>]*value="([\d.]+)"/,

  // Riquadro del prezzo principale, e il prezzo scritto dentro:
  // <span class="a-offscreen">224,99 €</span>
  priceBox: /id="(?:corePriceDisplay_desktop_feature_div|corePrice_feature_div|apex_offerDisplay_desktop)"/,
  visiblePrice: /<span class="a-offscreen">([^<]+)<\/span>/,

  // Immagine principale: <img id="landingImage" data-old-hires="https://..."> (per i libri: id="imgBlkFront")
  imageTag: /<img[^>]*id="(?:landingImage|imgBlkFront|ebooksImgBlkFront)"[^>]*>/,

  // Riquadro della disponibilità, es. "Disponibilità immediata"
  availability: /<div[^>]*id="availability"[^>]*>([\s\S]*?)<\/div>/,

  // Pulsanti "Aggiungi al carrello" / "Acquista ora": se ci sono, si può comprare
  buyButton: /id="(?:add-to-cart-button|buy-now-button)"/,

  // Riquadro "Attualmente non disponibile"
  outOfStock: /id="outOfStock"/,

  // Indirizzo di consegna in alto nella pagina, su due righe:
  //   dal PC in Italia: "In consegna a <città>" / "Aggiorna posizione"
  //   con il CAP impostato: "Il tuo indirizzo di consegna:" / "20121"
  //   dai server di GitHub, senza CAP: "Il tuo indirizzo di consegna:" / "Stati Uniti"
  deliveryLine1: /id="glow-ingress-line1"[^>]*>([\s\S]*?)<\/span>/,
  deliveryLine2: /id="glow-ingress-line2"[^>]*>([\s\S]*?)<\/span>/,

  // Per impostare il CAP (sezione 1b). Si cercano nella pagina dopo aver
  // convertito i codici HTML (&quot; -> "), per questo ci sono le virgolette.
  //  - codice di sicurezza del riquadro: "anti-csrftoken-a2z":"…"}, "name":"glow-modal"
  zipPageToken: /"anti-csrftoken-a2z":"([^"]+)"\},\s*"name":"glow-modal"/,
  //  - indirizzo del riquadro: "url":"/portal-migration/hz/glow/get-rendered-address-selections?…"
  zipBoxPath: /"url":"(\/portal-migration\/hz\/glow\/get-rendered-address-selections[^"]+)"/,
  //  - nel riquadro, il codice per salvare: CSRF_TOKEN : "…"
  zipSaveToken: /CSRF_TOKEN\s*:\s*"([^"]+)"/,
};

function parseProductPage(html) {
  const title = textOf(firstMatch(html, PATTERNS.title));

  // Senza titolo non è una pagina prodotto che sappiamo leggere:
  // meglio non cambiare nulla che salvare dati sbagliati.
  if (!title) {
    return { outcome: 'errore', message: 'Pagina Amazon non riconosciuta (titolo non trovato)' };
  }

  return {
    outcome: 'letto',
    title,
    imageUrl: readImage(html),
    price: readPrice(html),
    currency: config.amazon.currency,
    ...readAvailability(html), // aggiunge isAvailable e message
  };
}

function readPrice(html) {
  // 1° tentativo: il campo nascosto, già nel formato 224.99
  const hidden = Number(firstMatch(html, PATTERNS.hiddenPrice));
  if (hidden > 0) return hidden;

  // 2° tentativo: il prezzo scritto nel riquadro principale, es. "224,99 €".
  // Se non si trova (es. prodotto esaurito) restituiamo null e
  // l'aggiornatore tiene l'ultimo prezzo conosciuto.
  const boxStart = html.search(PATTERNS.priceBox);
  if (boxStart === -1) return null;
  const nearbyHtml = html.slice(boxStart, boxStart + 10_000);
  return parsePrice(firstMatch(nearbyHtml, PATTERNS.visiblePrice));
}

function readImage(html) {
  const tag = html.match(PATTERNS.imageTag)?.[0];
  if (!tag) return null;
  // data-old-hires è l'immagine grande; se manca usiamo quella normale (src)
  const url = attributeOf(tag, 'data-old-hires') || attributeOf(tag, 'src');
  return url?.startsWith('https://') ? decodeEntities(url) : null;
}

function readAvailability(html) {
  const text = textOf(firstMatch(html, PATTERNS.availability)).slice(0, 150);
  const lowerText = text.toLowerCase();

  // C'è il pulsante per comprare: disponibile
  if (PATTERNS.buyButton.test(html)) {
    return { isAvailable: true, message: text || 'Disponibile' };
  }
  // Amazon crede che la consegna sia all'estero (succede dai server di
  // GitHub, che sono negli Stati Uniti): molti prodotti risultano "non
  // disponibili" solo perché non vengono spediti lì. Non possiamo sapere
  // se in Italia si possono comprare: "unverifiable" dice all'aggiornatore
  // di cancellare la disponibilità invece di segnarla come "non disponibile".
  const country = deliveryCountry(html);
  if (country) {
    return { isAvailable: null, unverifiable: true, message: `Disponibilità non verificabile (Amazon pensa che la consegna sia in ${country})` };
  }
  // Amazon dice esplicitamente che non è disponibile
  if (PATTERNS.outOfStock.test(html) || lowerText.includes('non disponibile')) {
    return { isAvailable: false, message: text || 'Non disponibile' };
  }
  // Es. "Disponibile presso questi venditori" (solo venditori terzi)
  if (lowerText.includes('disponibil')) {
    return { isAvailable: true, message: text };
  }
  // Non si capisce: null = non cambiare lo stato (niente falsi allarmi)
  return { isAvailable: null, message: text || 'Disponibilità non indicata' };
}

/**
 * Se Amazon mostra come indirizzo di consegna un paese diverso dall'Italia,
 * restituisce il nome del paese (es. "Stati Uniti"); altrimenti null.
 */
function deliveryCountry(html) {
  const line1 = textOf(firstMatch(html, PATTERNS.deliveryLine1)).toLowerCase();
  const line2 = textOf(firstMatch(html, PATTERNS.deliveryLine2));
  // Il paese compare solo nella forma "Il tuo indirizzo di consegna: <paese>"
  if (!line1.includes('indirizzo di consegna') || !line2) return null;
  // Un CAP (contiene numeri, es. "20121") o "Italia": la consegna è in Italia
  if (/\d/.test(line2) || line2.toLowerCase().includes('italia')) return null;
  return line2;
}

// ---------------------------------------------------------------------
// 4. Piccole funzioni di aiuto per leggere l'HTML
// ---------------------------------------------------------------------

/** Il primo gruppo tra parentesi trovato dall'espressione, o null. */
function firstMatch(text, pattern) {
  return text.match(pattern)?.[1] ?? null;
}

/** Il valore di un attributo dentro un tag, es. src="..." */
function attributeOf(tag, name) {
  return tag.match(new RegExp(`\\s${name}="([^"]*)"`))?.[1] ?? null;
}

/** Toglie i tag HTML e gli spazi in eccesso: resta solo il testo leggibile. */
function textOf(html) {
  if (!html) return '';
  const withoutTags = html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ') // anche gli stili (CSS) non sono testo da leggere
    .replace(/<[^>]+>/g, ' ');
  return decodeEntities(withoutTags).replace(/\s+/g, ' ').trim();
}

/** Converte i codici HTML in caratteri, es. "&#34;" -> '"' e "&amp;" -> "&". */
export function decodeEntities(text) {
  return text
    .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_, code) => String.fromCodePoint(parseInt(code, 16)))
    .replaceAll('&quot;', '"')
    .replaceAll('&#39;', "'")
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&nbsp;', ' ')
    .replaceAll('&amp;', '&'); // per ultimo, altrimenti "&amp;lt;" diventerebbe "<"
}

/** "1.299,99 €" -> 1299.99 (funziona anche col formato inglese "1,299.99"). */
export function parsePrice(text) {
  const digits = String(text ?? '').replace(/[^\d.,]/g, '');
  if (!digits) return null;

  // Il separatore dei decimali è l'ultimo tra "," e "."
  const decimalSeparator = digits.lastIndexOf(',') > digits.lastIndexOf('.') ? ',' : '.';
  const thousandsSeparator = decimalSeparator === ',' ? '.' : ',';
  const price = Number(digits.replaceAll(thousandsSeparator, '').replace(decimalSeparator, '.'));

  return Number.isFinite(price) && price > 0 ? price : null;
}

// ---------------------------------------------------------------------
// 5. Link brevi (amzn.to, amzn.eu, a.co)
// ---------------------------------------------------------------------

/**
 * I link brevi non contengono l'ASIN: bisogna seguire il reindirizzamento
 * per scoprire il link completo. Restituisce l'ASIN o null.
 */
export async function resolveAsinFromShortLink(url) {
  let current = url;
  for (let hop = 0; hop < 5; hop++) {
    const asin = extractAsin(current);
    if (asin) return asin;

    // Richiesta normale (GET): amzn.eu risponde 404 alle richieste "solo
    // intestazioni" (HEAD), anche se il link funziona
    const response = await fetch(current, {
      redirect: 'manual', // vogliamo leggere noi dove porta il reindirizzamento
      headers: BROWSER_HEADERS,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    await response.body?.cancel(); // il contenuto non ci serve, solo l'indirizzo di destinazione
    const next = response.headers.get('location');
    if (!next) return null;
    current = new URL(next, current).href; // gestisce anche i reindirizzamenti relativi
  }
  return extractAsin(current);
}

/** Stessa funzione di site/js/utils.js (duplicata per tenere separate le due parti). */
export function extractAsin(url) {
  const match = String(url).match(/\/(?:dp|gp\/product|gp\/aw\/d|product)\/([A-Z0-9]{10})(?:[/?#]|$)/i);
  return match ? match[1].toUpperCase() : null;
}

// Usata anche dalla prova manuale (updater/test-amazon.js)
export { parseProductPage };
