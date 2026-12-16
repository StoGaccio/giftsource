// =====================================================================
//  NEGOZI LETTI IN AUTOMATICO (oltre ad Amazon e Cardmarket)
//
//   - eBay       -> API ufficiale "Browse" (servono EBAY_CLIENT_ID e
//                   EBAY_CLIENT_SECRET): titolo, prezzo, immagine, disponibilità
//   - AliExpress -> la pagina del prodotto: titolo e immagine
//                   (il prezzo non c'è nella pagina: si scrive a mano)
//
//  Etsy invece si gestisce a mano: blocca la lettura delle pagine e per
//  la sua API serve un negozio Etsy. Per Etsy si controlla solo il link.
//  (detectShop e itemIdFromUrl lo riconoscono comunque, per trovare i doppi.)
//
//  readShopProduct() restituisce un oggetto con i dati letti, oppure null
//  se per quel negozio mancano le chiavi: in quel caso si controlla solo
//  che il link funzioni (vedi link-checker.js).
// =====================================================================

import { config } from './config.js';
import { decodeEntities } from './amazon.js';

const TIMEOUT_MS = 20_000;

/** Il negozio di un link: 'ebay', 'etsy', 'aliexpress' oppure null. */
export function detectShop(url) {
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

/** Il numero dell'oggetto dentro il link (es. ".../itm/123456789012" -> "123456789012"). */
export function itemIdFromUrl(url) {
  const text = String(url ?? '');
  return (
    text.match(/ebay\.[a-z.]+\/itm\/(?:[^/?#]+\/)?(\d{9,})/i)?.[1] ??
    text.match(/etsy\.com\/(?:[a-z-]+\/)?listing\/(\d+)/i)?.[1] ??
    text.match(/aliexpress\.[a-z.]+\/item\/(\d+)/i)?.[1] ??
    null
  );
}

/** true se per eBay sono state messe le chiavi delle API. */
export const hasEbayKeys = () => Boolean(config.ebay.clientId && config.ebay.clientSecret);

/**
 * Legge un prodotto di eBay o AliExpress.
 * Restituisce { title, imageUrl, price, currency, isAvailable, message }
 * (isAvailable: true / false / null = non si sa), oppure null se mancano
 * le chiavi. Se il negozio non risponde, si ferma con un errore.
 */
export async function readShopProduct(shop, url) {
  const id = itemIdFromUrl(url);
  if (shop === 'ebay') return hasEbayKeys() ? readEbay(id) : null;
  if (shop === 'aliexpress') return readAliExpress(url);
  return null;
}

/**
 * Un errore "chiavi sbagliate": update.js lo riconosce da badKeys, lo scrive
 * una volta sola (non per ogni prodotto) e manda l'avviso su Telegram.
 */
function keyError(message) {
  const error = new Error(message);
  error.badKeys = true;
  return error;
}

/** Risultato "non si sa" per i link da cui non si ricava il numero dell'oggetto. */
function noId(shopLabel) {
  return { isAvailable: null, message: `Non verificabile: nel link non c'è il numero dell'oggetto ${shopLabel}` };
}

// ---------------------------------------------------------------------
// eBay
// ---------------------------------------------------------------------

// Il "permesso" (token) di eBay vale 2 ore: lo chiediamo una volta sola
let ebayToken = null;

/** Chiede a eBay un token per l'API, usando le due chiavi. */
async function getEbayToken() {
  if (ebayToken) return ebayToken;

  const credentials = Buffer.from(`${config.ebay.clientId}:${config.ebay.clientSecret}`).toString('base64');
  const response = await fetch('https://api.ebay.com/identity/v1/oauth2/token', {
    method: 'POST',
    headers: {
      Authorization: `Basic ${credentials}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: 'grant_type=client_credentials&scope=' + encodeURIComponent('https://api.ebay.com/oauth/api_scope'),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!response.ok) {
    throw keyError(`eBay: chiavi non accettate (codice ${response.status}). Controlla i Secrets EBAY_CLIENT_ID e EBAY_CLIENT_SECRET`);
  }
  ebayToken = (await response.json()).access_token;
  return ebayToken;
}

/** Una richiesta all'API "Browse" di eBay. Restituisce { status, data }. */
async function ebayRequest(path) {
  const response = await fetch(`https://api.ebay.com/buy/browse/v1/${path}`, {
    headers: {
      Authorization: `Bearer ${await getEbayToken()}`,
      'X-EBAY-C-MARKETPLACE-ID': config.ebay.marketplace,
    },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const data = await response.json().catch(() => ({}));
  return { status: response.status, data };
}

async function readEbay(id) {
  if (!id) return noId('eBay');

  let { status, data } = await ebayRequest(`item/get_item_by_legacy_id?legacy_item_id=${id}`);

  // Oggetto con varianti (es. taglie o colori): eBay vuole il "gruppo",
  // e noi prendiamo la variante meno cara
  const errorIds = (data.errors ?? []).map((error) => error.errorId);
  if (errorIds.includes(11006)) {
    ({ status, data } = await ebayRequest(`item/get_items_by_item_group?item_group_id=${id}`));
    if (status === 200) {
      const items = (data.items ?? []).filter((item) => item.price);
      items.sort((a, b) => Number(a.price.value) - Number(b.price.value));
      data = items[0] ?? {};
    }
  }

  // Oggetto non trovato: l'inserzione è finita o è stata tolta
  if (status === 404) return { isAvailable: false, message: 'Inserzione eBay terminata o rimossa' };
  if (status !== 200) throw new Error(`eBay ha risposto con il codice ${status}`);

  const availability = data.estimatedAvailabilities?.[0]?.estimatedAvailabilityStatus;
  const ended = data.itemEndDate && new Date(data.itemEndDate) < new Date();
  const soldOut = availability === 'OUT_OF_STOCK' || ended;

  return {
    title: data.title ?? null,
    imageUrl: data.image?.imageUrl ?? null,
    price: data.price ? Number(data.price.value) : null,
    currency: data.price?.currency ?? null,
    isAvailable: !soldOut,
    message: soldOut
      ? 'Non disponibile su eBay'
      : availability === 'LIMITED_STOCK'
        ? 'Disponibile su eBay (pochi pezzi)'
        : 'Disponibile su eBay',
  };
}

// ---------------------------------------------------------------------
// AliExpress (pagina del prodotto)
// ---------------------------------------------------------------------

async function readAliExpress(url) {
  const response = await fetch(url, {
    headers: {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36',
      Accept: 'text/html,application/xhtml+xml',
      'Accept-Language': 'it-IT,it;q=0.9',
    },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });

  if (response.status === 404 || response.status === 410) {
    await response.body?.cancel();
    return { isAvailable: false, message: `Pagina AliExpress non trovata (errore ${response.status})` };
  }
  if (!response.ok) {
    await response.body?.cancel();
    return { isAvailable: null, message: `Non verificabile (codice ${response.status})` };
  }

  const html = await response.text();
  const title = metaContent(html, 'og:title');
  const imageUrl = metaContent(html, 'og:image');

  // Pagina senza titolo: prodotto rimosso oppure pagina "anti-robot".
  // Non si può dire quale dei due: lo stato non si cambia.
  if (!title) return { isAvailable: null, message: 'Non verificabile: la pagina AliExpress non mostra il prodotto' };

  return {
    title,
    imageUrl: imageUrl || null,
    price: null, // non è nella pagina: si inserisce a mano nel pannello admin
    currency: null,
    isAvailable: true,
    message: 'Pagina AliExpress attiva',
  };
}

/** Il valore di un <meta property="..." content="...">, o '' se non c'è. */
function metaContent(html, property) {
  const match =
    html.match(new RegExp(`<meta[^>]+property="${property}"[^>]+content="([^"]*)"`, 'i')) ??
    html.match(new RegExp(`<meta[^>]+content="([^"]*)"[^>]+property="${property}"`, 'i'));
  return decodeEntities(match?.[1] ?? '').trim();
}
