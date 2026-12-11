// =====================================================================
//  LINK CARDMARKET
//  Cardmarket blocca la lettura automatica delle sue pagine, ma i suoi
//  link contengono già gioco, espansione e nome della carta, es.:
//    https://www.cardmarket.com/it/Pokemon/Products/Singles/Evolutions/Charizard-V1-EVO11
//                                  gioco              espansione  carta
//  Da questi dati si cerca poi la carta nei database esterni (vedi cards.js).
//
//  La stessa funzione c'è anche in site/js/utils.js
//  (duplicata per tenere separati il sito e l'aggiornatore).
// =====================================================================

/** true se il link è di Cardmarket. */
export function isCardmarketUrl(url) {
  try {
    return /(^|\.)cardmarket\.com$/i.test(new URL(url).hostname);
  } catch {
    return false;
  }
}

/**
 * Legge un link Cardmarket. Restituisce null se non è un link Cardmarket, altrimenti:
 *   { game, isSingle, expansion, name, code, title }
 *   es. { game: 'Pokemon', isSingle: true, expansion: 'Evolutions',
 *         name: 'Charizard', code: 'EVO11', title: 'Charizard (Evolutions)' }
 */
export function parseCardmarketUrl(url) {
  if (!isCardmarketUrl(url)) return null;

  // Le parti del percorso, es. ['it', 'Pokemon', 'Products', 'Singles', 'Evolutions', 'Charizard-V1-EVO11']
  const parts = new URL(url).pathname.split('/').filter(Boolean).map(decodeURIComponent);
  const productsIndex = parts.indexOf('Products');
  if (productsIndex === -1) return null;

  const game = parts[productsIndex - 1] ?? '';
  const category = parts[productsIndex + 1] ?? ''; // "Singles" = carte singole
  const expansionSlug = parts[productsIndex + 2] ?? '';
  const cardSlug = parts[productsIndex + 3] ?? '';

  const { name, code } = splitCardSlug(cardSlug);
  const expansion = expansionSlug.replaceAll('-', ' ');
  const title = name ? (expansion ? `${name} (${expansion})` : name) : expansion;

  return { game, isSingle: category === 'Singles' && name !== '', expansion, name, code, title };
}

/**
 * Separa il nome della carta da versione e codice finali:
 *   "Charizard-V1-EVO11"     -> nome "Charizard",     codice "EVO11"
 *   "Charizard-V1-CELBS-4"   -> nome "Charizard",     codice "CELBS-4"
 *   "Dark-Magician-V-1"      -> nome "Dark Magician", codice ""
 *   "Pikachu-V-SWSH061"      -> nome "Pikachu V",     codice "SWSH061"
 */
function splitCardSlug(slug) {
  const tokens = slug.split('-').filter(Boolean);
  const nameTokens = [];
  let index = 0;

  for (; index < tokens.length; index++) {
    const token = tokens[index];
    const next = tokens[index + 1] ?? '';

    // Versione: "V1", oppure "V" seguito da un numero ("V-1")
    const isVersion = /^V\d+$/.test(token) || (token === 'V' && /^\d+$/.test(next));
    // Codice della carta: lettere MAIUSCOLE con numeri (es. "EVO11", "LORTG03"),
    // oppure maiuscole seguite da un numero (es. "CELBS" + "4")
    const isCode =
      index > 0 && /^[A-Z0-9]+$/.test(token) && /[A-Z]/.test(token) && (/\d/.test(token) || /^\d+$/.test(next));

    if (isVersion || isCode) break;
    nameTokens.push(token);
  }

  const rest = tokens.slice(index).join('-');
  const code = rest.replace(/^V-?\d+-?/, ''); // toglie la versione, resta il codice

  return { name: nameTokens.join(' '), code };
}
