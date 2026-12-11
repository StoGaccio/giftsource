// =====================================================================
//  PROVA MANUALE DELLA RICERCA DELLE CARTE
//  Mostra cosa capisce l'aggiornatore da un link Cardmarket e cosa trova
//  nei database esterni. Non tocca il database.
//
//  Uso (dalla cartella "updater"):
//    node test-card.js "https://www.cardmarket.com/it/Magic/Products/Singles/Magic-2010/Lightning-Bolt"
// =====================================================================

import { parseCardmarketUrl } from './lib/cardmarket.js';
import { CARD_DATABASES, lookupCard } from './lib/cards.js';

const url = process.argv[2];
const card = parseCardmarketUrl(url ?? '');

if (!card) {
  console.log('Scrivi un link Cardmarket, es.: node test-card.js "https://www.cardmarket.com/..."');
} else {
  console.log('Dal link:', card);
  if (!card.isSingle) console.log('Non è una carta singola: niente ricerca.');
  else if (!CARD_DATABASES[card.game]) console.log(`Gioco "${card.game}" non supportato: immagine e prezzo vanno inseriti a mano.`);
  else console.log(`Da ${CARD_DATABASES[card.game]}:`, (await lookupCard(card)) ?? 'carta non trovata');
}
