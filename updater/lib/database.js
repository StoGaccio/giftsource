// =====================================================================
//  ACCESSO AL DATABASE (Supabase)
//  Usa direttamente l'API REST di Supabase con fetch, senza librerie.
//  La chiave "secret" ha pieni poteri: si usa solo qui, mai nel sito.
//
//  Tabelle usate (vedi supabase/schema.sql):
//   - products      -> i prodotti della lista
//   - updater_runs  -> lo storico degli aggiornamenti (per il pannello admin)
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

/** Cancella i resoconti più vecchi di `days` giorni. */
export async function deleteOldRuns(days) {
  const limit = new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();
  await request(
    `updater_runs?started_at=lt.${encodeURIComponent(limit)}`,
    { method: 'DELETE', headers: { Prefer: 'return=minimal' } },
    'la pulizia dello storico',
  );
}
