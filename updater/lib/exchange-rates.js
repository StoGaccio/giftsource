// =====================================================================
//  TASSI DI CAMBIO
//  Per i prezzi in altre valute il sito mostra anche "circa X €".
//  I tassi arrivano da Frankfurter (api.frankfurter.dev), un servizio
//  gratuito che pubblica i tassi ufficiali della Banca Centrale Europea
//  una volta al giorno (nei giorni lavorativi). Non serve nessuna chiave.
// =====================================================================

// Le valute che si possono scegliere nel pannello admin (vedi site/js/utils.js)
export const CURRENCIES = ['USD', 'GBP', 'CHF', 'JPY', 'CNY'];

// I tassi si scaricano di nuovo solo se sono più vecchi di così
export const RATES_REFRESH_HOURS = 20;

/**
 * Scarica i tassi di oggi. Restituisce es. { USD: 1.08, GBP: 0.84, ... }:
 * quante unità di quella valuta valgono 1 euro.
 */
export async function downloadRates() {
  const url = `https://api.frankfurter.dev/v1/latest?base=EUR&symbols=${CURRENCIES.join(',')}`;
  const response = await fetch(url, { signal: AbortSignal.timeout(20_000) });
  if (!response.ok) throw new Error(`tassi di cambio non scaricati (codice ${response.status})`);

  const data = await response.json();
  if (!data.rates) throw new Error('tassi di cambio: risposta senza tassi');
  return data.rates;
}

/** true se i tassi salvati (righe della tabella exchange_rates) vanno aggiornati. */
export function ratesAreOld(savedRows) {
  if (savedRows.length < CURRENCIES.length) return true; // manca qualche valuta
  const oldest = Math.min(...savedRows.map((row) => new Date(row.updated_at).getTime()));
  return Date.now() - oldest > RATES_REFRESH_HOURS * 60 * 60 * 1000;
}
