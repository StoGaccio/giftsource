// =====================================================================
//  PANNELLO ADMIN – DATI CONDIVISI
//  Tutte le sezioni del pannello (modulo, elenco, statistiche,
//  traduzioni…) usano gli stessi dati: li scarichiamo qui una volta sola.
//
//  Come si usa:
//    import { data, loadData, onDataChange } from './admin-data.js';
//    onDataChange(() => disegnaLaMiaSezione());  // ridisegna quando cambiano
//    await loadData();                           // riscarica tutto da Supabase
// =====================================================================

import { supabase } from './supabase.js';

/** I dati attuali. Si leggono da qui in tutte le sezioni. */
export const data = {
  products: [], // i prodotti della lista
  tagTranslations: {}, // es. { libri: 'books' }
  siteInfo: [], // le righe di "Buono a sapersi"
  rates: {}, // tassi di cambio, es. { USD: 1.05 }
  runs: [], // ultimi resoconti dell'aggiornatore (il più recente per primo)
  missingTables: [], // tabelle che non esistono ancora (SQL da eseguire)
};

const listeners = [];

/** Registra una funzione da chiamare ogni volta che i dati vengono riscaricati. */
export function onDataChange(listener) {
  listeners.push(listener);
}

/** Riscarica tutti i dati da Supabase e avvisa le sezioni. */
export async function loadData() {
  const [products, translations, info, exchange, runs] = await Promise.all([
    supabase.from('products').select('*').order('created_at', { ascending: false }),
    supabase.from('tag_translations').select('*'),
    supabase.from('site_info').select('*').order('position').order('id'),
    supabase.from('exchange_rates').select('*'),
    supabase.from('updater_runs').select('*').order('started_at', { ascending: false }).limit(20),
  ]);

  // Senza prodotti non ha senso continuare: l'errore lo mostra chi ci ha chiamato
  if (products.error) throw products.error;

  data.products = products.data;
  data.tagTranslations = Object.fromEntries((translations.data ?? []).map((row) => [row.tag, row.en]));
  data.siteInfo = info.data ?? [];
  data.rates = Object.fromEntries((exchange.data ?? []).map((row) => [row.currency, Number(row.per_euro)]));
  data.runs = runs.data ?? [];
  data.runsError = runs.error ?? null;

  // Le tabelle nuove potrebbero non esistere ancora (SQL non eseguito)
  data.missingTables = [
    translations.error && 'tag_translations',
    info.error && 'site_info',
    exchange.error && 'exchange_rates',
  ].filter(Boolean);

  for (const listener of listeners) listener();
}

/** Tutti i tag usati nella lista, senza doppioni, in ordine alfabetico. */
export function allTags() {
  return [...new Set(data.products.flatMap((p) => p.tags))].sort((a, b) => a.localeCompare(b, 'it'));
}
