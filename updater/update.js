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
//   4. altri negozi     -> controlla solo che il link funzioni
//   5. se un prodotto diventa NON disponibile -> messaggio su Telegram
//   6. salva un resoconto dell'esecuzione, visibile nel pannello admin
//   7. se l'aggiornamento non funziona -> messaggio su Telegram
//      (una volta sola, più un messaggio quando torna a funzionare)
// =====================================================================

import { checkConfig, config } from './lib/config.js';
import { copyImageToStorage, deleteOldRuns, getAllProducts, getLastRun, saveRun, updateProduct } from './lib/database.js';
import { readAmazonProducts, resolveAsinFromShortLink } from './lib/amazon.js';
import { isCardmarketUrl, parseCardmarketUrl } from './lib/cardmarket.js';
import { CARD_DATABASES, lookupCard } from './lib/cards.js';
import { checkLink } from './lib/link-checker.js';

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
  links: { total: 0 },
};

async function main() {
  checkConfig(); // si ferma subito se mancano i Secrets

  try {
    const products = await getAllProducts();
    console.log(`Prodotti nella lista: ${products.length}`);

    const external = products.filter((p) => p.source === 'external');
    await updateAmazonProducts(products.filter((p) => p.source === 'amazon'));
    await updateCardmarketProducts(external.filter((p) => isCardmarketUrl(p.url)));
    await updateExternalProducts(external.filter((p) => !isCardmarketUrl(p.url)));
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
// Prodotti di altri negozi
// ---------------------------------------------------------------------
async function updateExternalProducts(products) {
  report.links.total = products.length;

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
      `⚠️ <b>Giftsource: prodotto non più disponibile</b>\n\n` +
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

  // Il sistema del CAP italiano non ha funzionato: alcuni prodotti sono
  // rimasti "non verificabili" (e per loro non arriverebbe l'avviso se
  // finissero davvero esauriti)
  const capFailed = report.amazon.unverifiable > 0;

  // C'è un problema da segnalare? Errori veri, Amazon bloccato da troppo
  // tempo, oppure il CAP non impostato.
  const hasProblem = report.errors.length > 0 || amazonTooLong || capFailed;
  const alertWasOpen = previous?.alert_open ?? false;
  let alertOpen = alertWasOpen;

  if (hasProblem && !alertWasOpen) {
    // Il problema è appena iniziato: avvisiamo (una volta sola).
    // L'avviso del CAP va in cima, così non si perde tra gli altri.
    const capReason = capFailed ? [capFailedText()] : [];
    const otherWarnings = report.warnings.filter((w) => !capReason.includes(w));
    const reasons = [...report.errors, ...capReason, ...otherWarnings].slice(0, 5);
    const sent = await notify(
      `❌ <b>Giftsource: l'aggiornamento non funziona</b>\n\n` +
        reasons.map((r) => `• ${escapeTelegramHtml(r)}`).join('\n') +
        `\n\nTrovi i dettagli nel pannello admin. Riceverai un messaggio quando tornerà a funzionare.`,
    );
    alertOpen = sent; // se l'invio fallisce, riproviamo al prossimo giro
  }

  if (!hasProblem && alertWasOpen) {
    // Il problema è risolto
    const sent = await notify(`✅ <b>Giftsource: l'aggiornamento funziona di nuovo</b>\n\n${escapeTelegramHtml(summaryText())}`);
    alertOpen = !sent;
  }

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
      alert_open: alertOpen,
    });
    await deleteOldRuns(config.keepRunsForDays);
  } catch (error) {
    logError(error.message);
  }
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

  if (report.links.total > 0) parts.push(`Altri negozi: link controllati ${report.links.total}`);

  return parts.join(' · ') || 'Nessun prodotto nella lista';
}

// ---------------------------------------------------------------------
// Piccole funzioni di aiuto
// ---------------------------------------------------------------------

/** Invia un messaggio Telegram. Restituisce true se è partito, false se no. */
async function notify(text) {
  try {
    await sendTelegramMessage(text);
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
