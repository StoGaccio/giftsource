// =====================================================================
//  ACCESSO AL DATABASE (Supabase)
//  Usa direttamente l'API REST di Supabase con fetch, senza librerie.
//  La chiave "secret" ha pieni poteri: si usa solo qui, mai nel sito.
//
//  Tabelle usate (vedi supabase/schema.sql):
//   - products      -> i prodotti della lista
//   - updater_runs  -> lo storico degli aggiornamenti (per il pannello admin)
//   - tag_translations, site_info -> letti per il report "cose da fare"
//   - exchange_rates -> i tassi di cambio, aggiornati una volta al giorno
// =====================================================================

import { config } from './config.js';

/** Fa una richiesta a Supabase e si ferma con un errore chiaro se qualcosa va storto. */
async function request(path, options, description) {
  const key = config.supabase.secretKey;
  const headers = { apikey: key, 'Content-Type': 'application/json', ...options.headers };
  // Le chiavi "legacy" (service_role, un JWT che inizia con "eyJ")
  // vanno messe anche in Authorization. Le nuove "sb_secret_..." no.
  if (!key.startsWith('sb_')) headers.Authorization = `Bearer ${key}`;

  const response = await fetch(`${config.supabase.url}/rest/v1/${path}`, { ...options, headers });
  if (!response.ok) {
    throw new Error(`Supabase: errore durante ${description} (${response.status}) ${await response.text()}`);
  }
  return response;
}

// ---------------------------------------------------------------------
// Prodotti
// ---------------------------------------------------------------------

/** Legge tutti i prodotti. */
export async function getAllProducts() {
  const response = await request('products?select=*&order=id', {}, 'la lettura dei prodotti');
  return response.json();
}

/** Aggiorna alcune colonne di un prodotto. `changes` è es. { price: 19.9 }. */
export async function updateProduct(id, changes) {
  await request(
    `products?id=eq.${id}`,
    { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify(changes) },
    `l'aggiornamento del prodotto ${id}`,
  );
}

// ---------------------------------------------------------------------
// Tabelle aggiunte dopo (traduzioni, "Buono a sapersi", tassi di cambio)
// ---------------------------------------------------------------------

/**
 * Legge tutte le righe di una tabella. Restituisce null se la tabella non
 * esiste ancora (cioè se non hai eseguito in Supabase l'SQL che la crea).
 */
export async function getOptionalTable(table) {
  try {
    const response = await request(`${table}?select=*`, {}, `la lettura di ${table}`);
    return await response.json();
  } catch (error) {
    // PGRST205 = "tabella non trovata"
    if (error.message.includes('PGRST205') || error.message.includes('(404)')) return null;
    throw error;
  }
}

/** Salva i tassi di cambio: rows = [{ currency: 'USD', per_euro: 1.08, updated_at }, ...]. */
export async function saveExchangeRates(rows) {
  await request(
    'exchange_rates',
    {
      method: 'POST',
      // merge-duplicates = se la valuta c'è già, aggiorna la riga invece di dare errore
      headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
      body: JSON.stringify(rows),
    },
    'il salvataggio dei tassi di cambio',
  );
}

// ---------------------------------------------------------------------
// Storico degli aggiornamenti
// ---------------------------------------------------------------------

/** L'ultimo aggiornamento registrato, o null se non ce ne sono. */
export async function getLastRun() {
  const response = await request('updater_runs?select=*&order=started_at.desc&limit=1', {}, 'la lettura dello storico');
  const rows = await response.json();
  return rows[0] ?? null;
}

/** Registra il resoconto di un aggiornamento. */
export async function saveRun(run) {
  await request(
    'updater_runs',
    { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify(run) },
    'il salvataggio del resoconto',
  );
}

// ---------------------------------------------------------------------
// Immagini delle carte (spazio file "card-images" di Supabase Storage)
// ---------------------------------------------------------------------

const IMAGES_BUCKET = 'card-images';

/**
 * Copia un'immagine da un altro sito nello spazio file pubblico di Supabase
 * e restituisce il nuovo link. Serve per i siti che vietano di mostrare
 * le loro immagini direttamente (es. YGOPRODeck).
 * `path` è il nome del file, es. "yugioh/46986414.jpg".
 */
export async function copyImageToStorage(sourceUrl, path) {
  const image = await fetch(sourceUrl, { signal: AbortSignal.timeout(20_000) });
  if (!image.ok) throw new Error(`immagine non scaricata (codice ${image.status})`);

  const key = config.supabase.secretKey;
  const headers = {
    apikey: key,
    'Content-Type': image.headers.get('content-type') || 'image/jpeg',
    'x-upsert': 'true', // se il file c'è già, lo sostituisce
  };
  if (!key.startsWith('sb_')) headers.Authorization = `Bearer ${key}`;

  const response = await fetch(`${config.supabase.url}/storage/v1/object/${IMAGES_BUCKET}/${path}`, {
    method: 'POST',
    headers,
    body: await image.arrayBuffer(),
  });
  if (!response.ok) {
    throw new Error(`Supabase: errore durante il salvataggio dell'immagine (${response.status}) ${await response.text()}`);
  }

  return `${config.supabase.url}/storage/v1/object/public/${IMAGES_BUCKET}/${path}`;
}

/** Cancella i resoconti più vecchi di `days` giorni. */
export async function deleteOldRuns(days) {
  const limit = new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();
  await request(
    `updater_runs?started_at=lt.${encodeURIComponent(limit)}`,
    { method: 'DELETE', headers: { Prefer: 'return=minimal' } },
    'la pulizia dello storico',
  );
}
