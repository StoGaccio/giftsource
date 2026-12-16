// =====================================================================
//  GIFTSOURCE – AGGIORNATORE AUTOMATICO
//  Viene eseguito automaticamente da GitHub Actions ogni 3 ore
//  (vedi .github/workflows/update-products.yml).
//
//  Cosa fa:
//   1. legge tutti i prodotti da Supabase
//   2. prodotti Amazon  -> legge prezzo e disponibilità dalla pagina Amazon
//   3. carte Cardmarket -> immagine e prezzo dai database delle carte
//                          (una volta al giorno)
//   4. eBay, AliExpress -> titolo, immagine, prezzo e disponibilità
//                          (vedi lib/shops.js)
//   5. altri negozi (Etsy compreso) -> controlla solo che il link funzioni
//      (le idee "solo testo", senza link, non si controllano)
//   6. tassi di cambio  -> una volta al giorno, per i prezzi in altre valute
//   7. se un prodotto diventa NON disponibile -> messaggio su Telegram
//   8. salva un resoconto dell'esecuzione, visibile nel pannello admin
//   9. se qualcosa non funziona -> messaggio su Telegram, uno per ogni
//      tipo di problema (una volta sola, più un messaggio quando si risolve)
//  In fondo a ogni messaggio Telegram c'è il report "cose da fare" (lib/todo.js).
// =====================================================================

import { checkConfig, config } from './lib/config.js';
import {
  copyImageToStorage,
  deleteOldRuns,
  getAllProducts,
  getLastRun,
  getOptionalTable,
  saveExchangeRates,
  saveRun,
  updateProduct,
} from './lib/database.js';
import { readAmazonProducts, resolveAsinFromShortLink } from './lib/amazon.js';
import { isCardmarketUrl, parseCardmarketUrl } from './lib/cardmarket.js';
import { CARD_DATABASES, lookupCard } from './lib/cards.js';
import { checkLink } from './lib/link-checker.js';
import { detectShop, readShopProduct } from './lib/shops.js';
import { downloadRates, ratesAreOld } from './lib/exchange-rates.js';
import { buildTodoList, findSuspiciousDuplicates } from './lib/todo.js';

// I nomi dei negozi letti in automatico, per i messaggi
// (Etsy non c'è: si gestisce a mano, per Etsy si controlla solo il link)
const SHOP_LABELS = { ebay: 'eBay', aliexpress: 'AliExpress' };

// Le carte si aggiornano al massimo una volta ogni tante ore: i database
// delle carte aggiornano i prezzi circa una volta al giorno.
const CARD_REFRESH_HOURS = 20;
import { escapeTelegramHtml, sendTelegramMessage } from './lib/telegram.js';

// Il resoconto di questa esecuzione: si riempie man mano.
const report = {
  startedAt: new Date(),
  // Problemi veri (es. database irraggiungibile): fanno "fallire" il job
  // su GitHub e fanno partire subito l'avviso su Telegram.
  errors: [],
  // Problemi previsti (es. Amazon ha bloccato una pagina): vengono solo
  // mostrati nel pannello admin.
  warnings: [],
  // unverifiable = letti, ma Amazon pensava che la consegna fosse all'estero
  // (il CAP italiano non è stato impostato: vedi updater/lib/amazon.js)
  amazon: { total: 0, read: 0, blocked: 0, failed: 0, skipped: 0, unverifiable: 0 },
  cards: { total: 0, updated: 0, notFound: 0, manual: 0 },
  // eBay, AliExpress: read = letti, unknown = non verificabili
  shops: { total: 0, read: 0, unknown: 0 },
  links: { total: 0 },
};

// Le righe del report "cose da fare", aggiunte in fondo a ogni messaggio Telegram
let todoList = [];

// Tutti i prodotti letti all'inizio (servono anche alla fine, per i doppi sospetti)
let allProducts = [];

async function main() {
  checkConfig(); // si ferma subito se mancano i Secrets

  try {
    const products = await getAllProducts();
    allProducts = products;
    console.log(`Prodotti nella lista: ${products.length}`);

    // Il report "cose da fare" si prepara subito, così c'è già nei
    // messaggi che partono durante l'aggiornamento
    await prepareTodoList(products);

    // Prodotti di altri negozi (le idee "solo testo" non hanno link: si saltano)
    const external = products.filter((p) => p.source === 'external' && p.url);
    const automaticShop = (p) => Boolean(SHOP_LABELS[detectShop(p.url)]);

    await updateAmazonProducts(products.filter((p) => p.source === 'amazon'));
    await updateCardmarketProducts(external.filter((p) => isCardmarketUrl(p.url)));
    await updateShopProducts(external.filter(automaticShop));
    await updateExternalProducts(external.filter((p) => !isCardmarketUrl(p.url) && !automaticShop(p)));
    await updateExchangeRates();
  } catch (error) {
    // Errore imprevisto (es. Supabase non risponde): lo registriamo
    // comunque, così arriva l'avviso su Telegram.
    logError(error.message);
  }

  await finishRun();

  // Un codice di uscita diverso da 0 fa risultare il job "fallito" su GitHub,
  // che ti avvisa anche via email.
  if (report.errors.length > 0) process.exitCode = 1;
}

// ---------------------------------------------------------------------
// Prodotti Amazon
// ---------------------------------------------------------------------
async function updateAmazonProducts(products) {
  report.amazon.total = products.length;
  if (products.length === 0) return;

  // 1. I link brevi (amzn.eu…) non hanno l'ASIN: lo ricaviamo ora e lo salviamo
  for (const product of products.filter((p) => !p.asin)) {
    try {
      product.asin = await resolveAsinFromShortLink(product.url);
    } catch (error) {
      logWarning(`Link breve ${product.url}: ${error.message}`);
    }
    if (product.asin) await saveProduct(product, { asin: product.asin });
    else {
      report.amazon.failed++;
      logWarning(`Codice prodotto (ASIN) non trovato per il link ${product.url}`);
    }
  }

  // 2. Leggiamo le pagine Amazon (ogni ASIN una volta sola)
  const withAsin = products.filter((p) => p.asin);
  const results = await readAmazonProducts([...new Set(withAsin.map((p) => p.asin))]);

  // 3. Salviamo i nuovi dati per ogni prodotto
  for (const product of withAsin) {
    const info = results.get(product.asin);

    // Saltato perché Amazon ci stava bloccando: non cambiamo nulla
    if (!info) {
      report.amazon.skipped++;
      continue;
    }

    // Pagina non letta: aggiorniamo solo il messaggio (lo vedi nell'admin).
    // Disponibilità, prezzo e data dell'ultimo controllo restano quelli di prima.
    if (info.outcome !== 'letto') {
      if (info.outcome === 'bloccato') report.amazon.blocked++;
      else {
        report.amazon.failed++;
        logWarning(`Amazon, ${describe(product)}: ${info.message}`);
      }
      await saveProduct(product, { availability_message: info.message });
      continue;
    }

    report.amazon.read++;
    const changes = {
      availability_message: info.message,
      last_checked_at: new Date().toISOString(),
    };
    if (info.isAvailable !== null) changes.is_available = info.isAvailable;
    // Disponibilità non verificabile (Amazon pensa che siamo all'estero):
    // la cancelliamo, così sul sito non resta un "Non disponibile" sbagliato
    if (info.unverifiable) {
      changes.is_available = null;
      report.amazon.unverifiable++;
    }
    // Il prezzo si aggiorna solo se l'abbiamo trovato (se il prodotto è
    // esaurito resta l'ultimo prezzo conosciuto)
    if (info.price !== null) {
      changes.price = info.price;
      changes.currency = info.currency;
    }
    // Titolo e immagine: solo se non li hai già scritti tu nell'admin
    if (!product.title && info.title) changes.title = info.title;
    if (!product.image_url && info.imageUrl) changes.image_url = info.imageUrl;

    await saveAndNotify(product, changes);
  }

  const { blocked, skipped, total, unverifiable } = report.amazon;
  if (blocked > 0 || skipped > 0) {
    logWarning(`Prodotti Amazon bloccati: ${blocked} su ${total}` + (skipped > 0 ? `, saltati: ${skipped}` : ''));
  }
  if (unverifiable > 0) logWarning(capFailedText());
}

/** Il testo dell'avviso "CAP non impostato" (usato anche nel messaggio Telegram). */
function capFailedText() {
  return (
    `CAP italiano non impostato su Amazon: disponibilità non verificabile per ` +
    `${report.amazon.unverifiable} prodotti (Amazon pensa che la consegna sia negli Stati Uniti)`
  );
}

// ---------------------------------------------------------------------
// Carte Cardmarket
// Cardmarket blocca i controlli automatici, quindi il link non si
// controlla: immagine e prezzo arrivano dai database delle carte.
// ---------------------------------------------------------------------
async function updateCardmarketProducts(products) {
  for (const product of products) {
    // Già aggiornata da poco: si salta (il prezzo non sarebbe cambiato)
    const hoursSinceCheck = (Date.now() - new Date(product.last_checked_at ?? 0)) / (60 * 60 * 1000);
    if (hoursSinceCheck < CARD_REFRESH_HOURS) continue;

    report.cards.total++;
    const card = parseCardmarketUrl(product.url);
    const now = new Date().toISOString();

    // Non è una carta singola (es. un box di buste) o il gioco non è supportato
    const database = card?.isSingle ? CARD_DATABASES[card.game] : null;
    if (!database) {
      report.cards.manual++;
      const message = card?.isSingle ? `Gioco "${card.game}" non supportato: dati da inserire a mano` : 'Prodotto Cardmarket: dati da inserire a mano';
      const changes = { availability_message: message, last_checked_at: now };
      if (!product.title && card?.title) changes.title = card.title; // titolo ricavato dal link
      await saveProduct(product, changes);
      continue;
    }

    let info;
    try {
      info = await lookupCard(card);
    } catch (error) {
      // Database non raggiungibile: si riprova al prossimo giro
      logWarning(`Carta ${describe(product)}: ${database} non risponde (${error.message})`);
      continue;
    }

    if (!info) {
      report.cards.notFound++;
      logWarning(`Carta ${describe(product)}: non trovata su ${database}`);
      await saveProduct(product, { availability_message: `Carta non trovata su ${database}`, last_checked_at: now });
      continue;
    }

    report.cards.updated++;
    const changes = { availability_message: info.message, last_checked_at: now };
    if (info.price !== null) {
      changes.price = info.price;
      changes.currency = 'EUR';
    }
    // Titolo e immagine: solo se non li hai già scritti tu nell'admin
    if (!product.title) changes.title = card.title;
    if (!product.image_url && info.imageUrl) changes.image_url = await prepareImage(product, info);
    // Il database non ha l'immagine: lo scriviamo, così nell'admin sai che va aggiunta a mano
    if (!product.image_url && !info.imageUrl) changes.availability_message += ` · immagine non disponibile su ${database}`;

    await saveProduct(product, changes);
    await new Promise((resolve) => setTimeout(resolve, 150)); // piccola pausa per non sovraccaricare i database
  }
}

/** L'immagine da salvare: quella del database, o una sua copia su Supabase se il database lo richiede. */
async function prepareImage(product, info) {
  if (!info.rehostPath) return info.imageUrl;
  try {
    return await copyImageToStorage(info.imageUrl, info.rehostPath);
  } catch (error) {
    logWarning(`Immagine di ${describe(product)} non salvata: ${error.message}. Hai creato lo spazio "card-images"? (vedi README)`);
    return undefined; // undefined = la colonna non viene modificata
  }
}

// ---------------------------------------------------------------------
// eBay e AliExpress (vedi lib/shops.js)
// ---------------------------------------------------------------------
async function updateShopProducts(products) {
  const linkOnly = []; // negozi senza chiavi: si controlla solo il link
  const badKeys = new Set(); // negozi con chiavi sbagliate: l'errore si scrive una volta sola

  for (const product of products) {
    const shop = detectShop(product.url);
    const label = SHOP_LABELS[shop];
    if (badKeys.has(shop)) continue;

    let info;
    try {
      info = await readShopProduct(shop, product.url);
    } catch (error) {
      if (error.badKeys) {
        badKeys.add(shop);
        logError(error.message); // chiavi sbagliate: arriva l'avviso su Telegram
      } else {
        // Negozio che non risponde: si riprova al prossimo giro
        logWarning(`${label}, ${describe(product)}: ${error.message}`);
      }
      continue;
    }

    if (info === null) {
      linkOnly.push(product);
      continue;
    }

    report.shops.total++;
    if (info.isAvailable === null) report.shops.unknown++;
    else report.shops.read++;
    console.log(`[${shop}] ${product.url} -> ${info.message}`);

    const changes = { availability_message: info.message, last_checked_at: new Date().toISOString() };
    if (info.isAvailable !== null) changes.is_available = info.isAvailable;
    if (info.price != null && !Number.isNaN(info.price)) {
      changes.price = info.price;
      changes.currency = info.currency || 'EUR';
    }
    // Titolo e immagine: solo se non li hai già scritti tu nell'admin
    if (!product.title && info.title) changes.title = info.title;
    if (!product.image_url && info.imageUrl) changes.image_url = info.imageUrl;

    await saveAndNotify(product, changes);
    // Piccola pausa: le pagine AliExpress si leggono con calma
    if (shop === 'aliexpress') await new Promise((resolve) => setTimeout(resolve, 1500));
  }

  await updateExternalProducts(linkOnly);
}

// ---------------------------------------------------------------------
// Tassi di cambio (una volta al giorno)
// ---------------------------------------------------------------------
async function updateExchangeRates() {
  try {
    const saved = await getOptionalTable('exchange_rates');
    if (saved === null) return; // tabella non ancora creata: lo dice il report "cose da fare"
    if (!ratesAreOld(saved)) return;

    const rates = await downloadRates();
    const now = new Date().toISOString();
    const rows = Object.entries(rates).map(([currency, perEuro]) => ({ currency, per_euro: perEuro, updated_at: now }));
    await saveExchangeRates(rows);
    console.log(`[cambio] tassi aggiornati: ${rows.map((row) => `${row.currency} ${row.per_euro}`).join(', ')}`);
  } catch (error) {
    // Non grave: il sito continua a usare i tassi di ieri
    logWarning(`Tassi di cambio non aggiornati: ${error.message}`);
  }
}

// ---------------------------------------------------------------------
// Report "cose da fare"
// ---------------------------------------------------------------------
async function prepareTodoList(products) {
  try {
    const tagTranslations = await getOptionalTable('tag_translations');
    const siteInfo = await getOptionalTable('site_info');
    todoList = buildTodoList(products, { tagTranslations, siteInfo });
  } catch (error) {
    logWarning(`Report "cose da fare" non preparato: ${error.message}`);
  }
}

/** Il report da mettere in fondo ai messaggi Telegram ('' se non c'è niente da fare). */
function todoFooter() {
  if (todoList.length === 0) return '';
  return `\n\n📝 <b>Cose da fare</b>\n${todoList.map((line) => `• ${escapeTelegramHtml(line)}`).join('\n')}`;
}

// ---------------------------------------------------------------------
// Prodotti di altri negozi
// ---------------------------------------------------------------------
async function updateExternalProducts(products) {
  report.links.total += products.length;

  for (const product of products) {
    const result = await checkLink(product.url);
    console.log(`[link] ${product.url} -> ${result.message}`);

    const changes = {
      availability_message: result.message,
      last_checked_at: new Date().toISOString(),
    };
    if (result.isAvailable !== null) changes.is_available = result.isAvailable;

    await saveAndNotify(product, changes);
  }
}

// ---------------------------------------------------------------------
// Salvataggio + notifica "prodotto non disponibile"
// ---------------------------------------------------------------------
async function saveAndNotify(product, changes) {
  // Notifica SOLO nel momento in cui passa a "non disponibile",
  // così non ricevi lo stesso messaggio ogni 3 ore.
  // La notifica parte PRIMA del salvataggio: se Telegram fallisce, il
  // "non disponibile" non viene salvato e al prossimo giro si riprova.
  const becameUnavailable = changes.is_available === false && product.is_available !== false;
  if (becameUnavailable) {
    const title = changes.title || product.title || product.url;
    const sent = await notify(
      `⚠️ <b>Prodotto non più disponibile</b>\n\n` +
        `${escapeTelegramHtml(title)}\n` +
        `<i>${escapeTelegramHtml(changes.availability_message)}</i>\n\n` +
        `<a href="${escapeTelegramHtml(product.url)}">Apri il link</a>`,
    );
    if (!sent) {
      delete changes.is_available;
      delete changes.availability_message;
    }
  }

  await saveProduct(product, changes);
}

/** Salva le modifiche di un prodotto; se non ci riesce, registra l'errore. */
async function saveProduct(product, changes) {
  try {
    await updateProduct(product.id, changes);
    // Anche la copia in memoria si aggiorna: così i messaggi di fine giro
    // usano già il titolo appena letto (es. avviso dei doppi sospetti)
    Object.assign(product, changes);
  } catch (error) {
    logError(error.message);
  }
}

// ---------------------------------------------------------------------
// Resoconto finale + avviso Telegram se l'aggiornamento non funziona
// ---------------------------------------------------------------------
async function finishRun() {
  const finishedAt = new Date();

  // L'esecuzione precedente ci dice se un avviso è già "aperto",
  // così non mandiamo lo stesso avviso ogni 3 ore.
  let previous = null;
  try {
    previous = await getLastRun();
  } catch (error) {
    logError(error.message);
  }

  // Quando abbiamo letto Amazon con successo l'ultima volta?
  // (Se non ci sono prodotti Amazon, non c'è niente da leggere: va bene così.)
  const amazonOk = report.amazon.total === 0 || report.amazon.read > 0;
  const lastAmazonSuccess = amazonOk
    ? finishedAt
    : new Date(previous?.last_amazon_success_at ?? report.startedAt);
  const hoursWithoutAmazon = (finishedAt - lastAmazonSuccess) / (60 * 60 * 1000);
  const amazonTooLong = hoursWithoutAmazon >= config.amazonAlertAfterHours;
  if (amazonTooLong) logWarning(`Nessun prodotto Amazon letto da ${Math.floor(hoursWithoutAmazon)} ore`);

  // Avvisi su Telegram: ognuno per conto suo (vedi sendAlerts qui sotto)
  const openAlerts = await sendAlerts(previous, { amazonTooLong, hoursWithoutAmazon });
  await warnAboutSuspiciousDuplicates(previous);

  // Esito: 'errore' se ci sono errori, 'avvisi' se ci sono solo avvisi, altrimenti 'ok'
  let status = 'ok';
  if (report.warnings.length > 0) status = 'avvisi';
  if (report.errors.length > 0) status = 'errore';

  console.log(`\n${summaryText()}`);
  console.log(`Esito: ${status}`);

  try {
    await saveRun({
      started_at: report.startedAt.toISOString(),
      finished_at: finishedAt.toISOString(),
      status,
      summary: summaryText(),
      errors: report.errors,
      warnings: report.warnings,
      last_amazon_success_at: lastAmazonSuccess.toISOString(),
      open_alerts: openAlerts,
      alert_open: openAlerts.length > 0, // usato dal pannello admin
    });
    await deleteOldRuns(config.keepRunsForDays);
  } catch (error) {
    logError(error.message);
  }
}

// ---------------------------------------------------------------------
// Avvisi su Telegram
// Ogni tipo di problema ha il suo avviso, indipendente dagli altri:
//  - quando il problema compare      -> messaggio ❌ (una volta sola)
//  - finché dura                     -> nessun messaggio (niente ripetizioni ogni 3 ore)
//  - quando si risolve               -> messaggio ✅
// Gli avvisi "aperti" si salvano nella colonna open_alerts dello storico,
// così il giro successivo sa quali sono già stati mandati.
// ---------------------------------------------------------------------

/** Manda gli avvisi necessari e restituisce l'elenco di quelli ancora aperti (es. ['cap']). */
async function sendAlerts(previous, { amazonTooLong, hoursWithoutAmazon }) {
  const footer = '\n\nTrovi i dettagli nel pannello admin. Riceverai un messaggio quando sarà risolto.';
  const alerts = [
    {
      key: 'errori', // qualcosa si è rotto (es. Supabase o Telegram non rispondono)
      active: report.errors.length > 0,
      started: `❌ <b>Errore durante l'aggiornamento</b>\n\n${bulletList(report.errors)}${footer}`,
      ended: '✅ <b>Gli errori sono risolti</b>',
    },
    {
      key: 'amazon-fermo', // nessun prodotto Amazon letto da troppe ore
      active: amazonTooLong,
      started: `❌ <b>Amazon non si legge da ${Math.floor(hoursWithoutAmazon)} ore</b>\n\n${bulletList(report.warnings)}${footer}`,
      ended: '✅ <b>Amazon si legge di nuovo</b>',
    },
    {
      key: 'cap', // il CAP italiano non è stato impostato (vedi capFailedText)
      active: report.amazon.unverifiable > 0,
      // Nessuna pagina Amazon letta (es. tutte bloccate): non sappiamo se il
      // CAP funziona, quindi non diciamo né "problema" né "risolto"
      unknown: report.amazon.total > 0 && report.amazon.read === 0,
      started: `❌ <b>CAP italiano non impostato su Amazon</b>\n\n${escapeTelegramHtml(capFailedText())}${footer}`,
      ended: '✅ <b>Il CAP italiano funziona di nuovo</b>',
    },
  ];

  const wasOpen = previous?.open_alerts ?? [];
  const stillOpen = [];

  for (const alert of alerts) {
    const alreadySent = wasOpen.includes(alert.key);

    if (alert.unknown) {
      if (alreadySent) stillOpen.push(alert.key); // non si sa: resta com'era
    } else if (alert.active && !alreadySent) {
      // Il problema è appena comparso: se l'invio fallisce, si riprova al prossimo giro
      if (await notify(alert.started)) stillOpen.push(alert.key);
    } else if (alert.active && alreadySent) {
      stillOpen.push(alert.key); // già avvisato: non si ripete
    } else if (!alert.active && alreadySent) {
      // Il problema è risolto: se l'invio fallisce, resta aperto e si riprova
      if (!(await notify(`${alert.ended}\n\n${escapeTelegramHtml(summaryText())}`))) stillOpen.push(alert.key);
    }
  }

  // Errori NUOVI mentre l'avviso "errori" era già aperto: avvisiamo anche di questi
  const previousErrors = previous?.errors ?? [];
  const newErrors = report.errors.filter((error) => !previousErrors.includes(error));
  if (wasOpen.includes('errori') && newErrors.length > 0) {
    await notify(`❌ <b>Nuovi errori</b>\n\n${bulletList(newErrors)}`);
  }

  return stillOpen;
}

/**
 * Prodotti doppi con tag diversi: forse è stato incollato il link sbagliato.
 * Si segnalano solo i doppi nati dopo l'aggiornamento precedente (vedi
 * findSuspiciousDuplicates in lib/todo.js), quindi ogni caso una volta sola.
 */
async function warnAboutSuspiciousDuplicates(previous) {
  // Senza un aggiornamento precedente non sappiamo cosa è nuovo: non si segnala niente
  if (!previous?.started_at) return;

  const hashtags = (tags) => tags.map((tag) => `#${tag.replace(/(^|\s)(\p{L})/gu, (m) => m.toUpperCase())}`).join(' ');

  for (const group of findSuspiciousDuplicates(allProducts, new Date(previous.started_at))) {
    const name = group.find((product) => product.title)?.title || group[0].url;
    await notify(
      `⚠️ <b>Possibile link sbagliato</b>\n\n` +
        `«${escapeTelegramHtml(name)}» è nella lista ${group.length} volte, ma con tag diversi:\n` +
        group.map((product) => `• ${escapeTelegramHtml(hashtags(product.tags ?? []) || 'nessun tag')}`).join('\n') +
        `\n\nForse uno dei link è sbagliato: controllalo nel pannello admin.`,
    );
  }
}

/** Un elenco puntato per Telegram, al massimo 5 righe. */
function bulletList(lines) {
  return lines
    .slice(0, 5)
    .map((line) => `• ${escapeTelegramHtml(line)}`)
    .join('\n');
}

/** Una riga che riassume l'esecuzione, es. "Amazon: letti 8 su 10 (bloccati: 2) · Altri negozi: link controllati 5". */
function summaryText() {
  const parts = [];

  const a = report.amazon;
  if (a.total > 0) {
    const details = [
      a.blocked > 0 && `bloccati: ${a.blocked}`,
      a.failed > 0 && `non letti: ${a.failed}`,
      a.skipped > 0 && `saltati: ${a.skipped}`,
      a.unverifiable > 0 && `non verificabili: ${a.unverifiable}`,
    ].filter(Boolean);
    parts.push(`Amazon: letti ${a.read} su ${a.total}` + (details.length > 0 ? ` (${details.join(', ')})` : ''));
  }

  const c = report.cards;
  if (c.total > 0) {
    const details = [c.notFound > 0 && `non trovate: ${c.notFound}`, c.manual > 0 && `da compilare a mano: ${c.manual}`].filter(Boolean);
    parts.push(`Carte Cardmarket: aggiornate ${c.updated} su ${c.total}` + (details.length > 0 ? ` (${details.join(', ')})` : ''));
  }

  const s = report.shops;
  if (s.total > 0) {
    parts.push(`eBay/AliExpress: letti ${s.read} su ${s.total}` + (s.unknown > 0 ? ` (non verificabili: ${s.unknown})` : ''));
  }

  if (report.links.total > 0) parts.push(`Altri negozi: link controllati ${report.links.total}`);

  return parts.join(' · ') || 'Nessun prodotto nella lista';
}

// ---------------------------------------------------------------------
// Piccole funzioni di aiuto
// ---------------------------------------------------------------------

/**
 * Invia un messaggio Telegram, con in fondo il report "cose da fare".
 * Restituisce true se è partito, false se no.
 */
async function notify(text) {
  try {
    await sendTelegramMessage(text + todoFooter());
    console.log('[telegram] messaggio inviato');
    return true;
  } catch (error) {
    logError(error.message);
    return false;
  }
}

/** Un nome leggibile per un prodotto, da usare nei messaggi. */
function describe(product) {
  return `"${product.title || product.url}"`;
}

function logError(message) {
  report.errors.push(message);
  console.error(`ERRORE: ${message}`);
}

function logWarning(message) {
  report.warnings.push(message);
  console.warn(`AVVISO: ${message}`);
}

main().catch((error) => {
  // Arriviamo qui solo se mancano i Secrets: GitHub ti avvisa via email
  console.error(error.message);
  process.exitCode = 1;
});
