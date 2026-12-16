// =====================================================================
//  CONFIGURAZIONE DELL'AGGIORNATORE
//  Tutti i valori segreti arrivano dalle "variabili d'ambiente":
//  su GitHub dai Secrets del repository, sul PC dal file .env.
// =====================================================================

export const config = {
  supabase: {
    url: process.env.SUPABASE_URL,
    secretKey: process.env.SUPABASE_SECRET_KEY,
  },

  telegram: {
    botToken: process.env.TELEGRAM_BOT_TOKEN,
    chatId: process.env.TELEGRAM_CHAT_ID,
  },

  // Il nome dell'app scritto in cima a ogni messaggio Telegram: serve a
  // capire da dove arriva la notifica se lo stesso bot avvisa per più app.
  appName: process.env.APP_NAME || '🎁 Giftsource',

  // eBay blocca la lettura delle pagine: i dati si chiedono alla sua API
  // ufficiale, con le chiavi che ricevi registrandoti come sviluppatore
  // (developer.ebay.com) e che metti nei Secrets di GitHub.
  // Senza chiavi si controlla solo il link.
  ebay: {
    clientId: process.env.EBAY_CLIENT_ID,
    clientSecret: process.env.EBAY_CLIENT_SECRET,
    // Il "sito" eBay da cui prendere prezzi e disponibilità (EBAY_IT = ebay.it)
    marketplace: process.env.EBAY_MARKETPLACE || 'EBAY_IT',
  },

  amazon: {
    // Il sito Amazon da cui leggere i prodotti
    domain: process.env.AMAZON_DOMAIN || 'www.amazon.it',
    currency: 'EUR',
    // CAP di consegna da indicare ad Amazon prima di leggere le pagine.
    // Senza, Amazon crede che i server di GitHub (che sono in America)
    // vogliano la consegna negli Stati Uniti, e molti prodotti risultano
    // "non disponibili". Va bene un CAP italiano qualsiasi (20121 = Milano):
    // puoi mettere il tuo, ma ricorda che questo file è pubblico su GitHub.
    zipCode: process.env.AMAZON_ZIP || '20121',
    // Se vale "1", le pagine Amazon che non si leggono bene (errore,
    // "non disponibile", disponibilità non chiara) vengono salvate nella
    // cartella updater/pagine-amazon, per capire cosa ha mostrato Amazon.
    // Su GitHub si attiva con la casella "Salva le pagine Amazon" quando
    // avvii il job a mano.
    savePages: process.env.SAVE_AMAZON_PAGES === '1',
  },

  // Dopo quante ore senza riuscire a leggere NESSUN prodotto Amazon
  // arriva l'avviso su Telegram. Un blocco ogni tanto è normale
  // (vedi README), per questo non si avvisa subito.
  amazonAlertAfterHours: Number(process.env.AMAZON_ALERT_AFTER_HOURS) || 24,

  // Per quanti giorni conservare lo storico degli aggiornamenti
  // (quello che vedi nel pannello admin).
  keepRunsForDays: 30,
};

// Le variabili senza le quali l'aggiornatore non può funzionare
const REQUIRED = ['SUPABASE_URL', 'SUPABASE_SECRET_KEY', 'TELEGRAM_BOT_TOKEN', 'TELEGRAM_CHAT_ID'];

/** Si ferma con un messaggio chiaro se manca qualche impostazione obbligatoria. */
export function checkConfig() {
  const missing = REQUIRED.filter((name) => !process.env[name]);
  if (missing.length > 0) {
    throw new Error(`Mancano le variabili d'ambiente: ${missing.join(', ')}. Controlla i Secrets su GitHub.`);
  }
}
