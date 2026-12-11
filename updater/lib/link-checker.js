// =====================================================================
//  CONTROLLO LINK (prodotti di altri negozi)
//  Non legge prezzi né altro: verifica solo che la pagina esista ancora.
// =====================================================================

const TIMEOUT_MS = 15_000;

/**
 * Restituisce { isAvailable, message }:
 *   true  -> la pagina risponde correttamente
 *   false -> la pagina non esiste più (404/410) o il sito non esiste
 *   null  -> non si può dire (sito che blocca i bot, errore temporaneo…):
 *            in questo caso NON cambiamo lo stato, per evitare falsi allarmi
 */
export async function checkLink(url) {
  try {
    const response = await fetch(url, {
      method: 'GET', // alcuni siti non rispondono bene a HEAD
      redirect: 'follow',
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; GiftsourceLinkChecker/1.0)' },
    });
    await response.body?.cancel(); // non ci serve il contenuto della pagina

    if (response.ok) return { isAvailable: true, message: 'Link attivo' };
    if (response.status === 404 || response.status === 410) {
      return { isAvailable: false, message: `Pagina non trovata (errore ${response.status})` };
    }
    // 403, 429, 5xx…: spesso sono protezioni anti-bot o problemi temporanei
    return { isAvailable: null, message: `Non verificabile (codice ${response.status})` };
  } catch (error) {
    // Il dominio non esiste più
    if (error.cause?.code === 'ENOTFOUND') {
      return { isAvailable: false, message: 'Sito non raggiungibile (dominio inesistente)' };
    }
    return { isAvailable: null, message: `Non verificabile (${error.name === 'TimeoutError' ? 'timeout' : error.message})` };
  }
}
