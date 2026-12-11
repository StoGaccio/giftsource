// =====================================================================
//  CARTE COLLEZIONABILI: RICERCA NEI DATABASE ESTERNI
//  Cardmarket non si lascia leggere, ma esistono database pubblici e
//  gratuiti con immagini e prezzi Cardmarket delle carte:
//
//    Gioco       Database      Sito
//    Magic       Scryfall      https://scryfall.com/docs/api
//    Pokémon     TCGdex        https://tcgdex.dev
//    Yu-Gi-Oh!   YGOPRODeck    https://ygoprodeck.com/api-guide/
//
//  I prezzi sono il "prezzo di tendenza" di Cardmarket, che questi
//  database aggiornano circa una volta al giorno (per Yu-Gi-Oh! solo
//  l'immagine: vedi lookupYugioh). Per gli altri giochi immagine e
//  prezzo si inseriscono a mano.
// =====================================================================

// I giochi supportati: nome del gioco nel link Cardmarket -> database
export const CARD_DATABASES = {
  Magic: 'Scryfall',
  Pokemon: 'TCGdex',
  YuGiOh: 'YGOPRODeck',
};

// Scryfall chiede di presentarsi con un nome riconoscibile
const HEADERS = { 'User-Agent': 'GiftsourceUpdater/1.0', Accept: 'application/json' };
const TIMEOUT_MS = 20_000;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Cerca una carta (letta da un link Cardmarket, vedi cardmarket.js).
 * Restituisce null se non la trova, altrimenti:
 *   { imageUrl, price, message, rehostPath }
 *   rehostPath: se c'è, l'immagine va copiata su Supabase prima di usarla
 *               (YGOPRODeck vieta di mostrare le immagini dal suo sito).
 */
export async function lookupCard(card) {
  if (card.game === 'Magic') return lookupMagic(card);
  if (card.game === 'Pokemon') return lookupPokemon(card);
  if (card.game === 'YuGiOh') return lookupYugioh(card);
  return null;
}

// ---------------------------------------------------------------------
// Magic: Scryfall
// ---------------------------------------------------------------------
async function lookupMagic(card) {
  // 1. Trova la carta per nome (anche se il nome non è scritto perfetto)
  const named = await getJson(`https://api.scryfall.com/cards/named?fuzzy=${encodeURIComponent(card.name)}`);
  if (!named) return null;

  // 2. Tra tutte le sue stampe, prende quella dell'espansione del link
  await sleep(100); // Scryfall chiede 50-100 ms tra una richiesta e l'altra
  const prints = await getJson(named.prints_search_uri);
  const print = findByName(prints?.data ?? [], card.expansion, (p) => p.set_name);
  const chosen = print ?? named;

  return {
    imageUrl: chosen.image_uris?.normal ?? chosen.card_faces?.[0]?.image_uris?.normal ?? null,
    price: toPrice(chosen.prices?.eur ?? chosen.prices?.eur_foil),
    message: priceMessage('Scryfall', print),
  };
}

// ---------------------------------------------------------------------
// Pokémon: TCGdex
// ---------------------------------------------------------------------
let pokemonSets = null; // elenco delle espansioni, scaricato una volta sola

async function lookupPokemon(card) {
  const api = 'https://api.tcgdex.net/v2/en';

  // 1. Cerca la carta nelle espansioni con quel nome. Possono essere più
  //    di una: es. "Lost Origin" e "Lost Origin Trainer Gallery".
  pokemonSets ??= (await getJson(`${api}/sets`)) ?? [];
  const sets = findAllByName(pokemonSets, card.expansion, (s) => s.name).slice(0, 3);
  let candidates = [];
  for (const set of sets) {
    const setDetail = await getJson(`${api}/sets/${encodeURIComponent(set.id)}`);
    candidates = (setDetail?.cards ?? []).filter((c) => normalize(c.name) === normalize(card.name));
    if (candidates.length > 0) break;
  }
  const foundInExpansion = candidates.length > 0;

  // 2. Non trovata: cerca la carta per nome in tutte le espansioni
  if (!foundInExpansion) {
    candidates = (await getJson(`${api}/cards?name=eq:${encodeURIComponent(card.name)}`)) ?? [];
  }
  if (candidates.length === 0) return null;

  // 3. Se ci sono più carte con lo stesso nome, usa il numero della carta
  //    (es. codice "EVO11" -> carta numero 11; codice "LORTG03" -> carta "TG03").
  //    Il confronto vale solo dentro l'espansione giusta: tra tutte le
  //    espansioni ci sarebbero troppe carte con lo stesso numero.
  const code = normalize(card.code);
  const sameNumber = (c) => code && code.endsWith(normalize(c.localId).replace(/^0+/, ''));
  const chosen = (foundInExpansion && candidates.find(sameNumber)) || candidates[0];

  // 4. Dettagli della carta: immagine e prezzi Cardmarket
  const detail = await getJson(`${api}/cards/${encodeURIComponent(chosen.id)}`);
  if (!detail) return null;
  const prices = detail.pricing?.cardmarket ?? {};

  return {
    imageUrl: detail.image ? `${detail.image}/high.webp` : null,
    price: toPrice(prices.trend ?? prices.avg ?? prices['trend-holo'] ?? prices['avg-holo']),
    message: priceMessage('TCGdex', foundInExpansion),
  };
}

// ---------------------------------------------------------------------
// Yu-Gi-Oh!: YGOPRODeck
// ---------------------------------------------------------------------
async function lookupYugioh(card) {
  const api = 'https://db.ygoprodeck.com/api/v7/cardinfo.php';

  // 1. Cerca il nome esatto
  let result = await getJson(`${api}?name=${encodeURIComponent(card.name)}`);
  let match = result?.data?.[0];

  // 2. Nel link mancano i trattini dei nomi (es. "Blue-Eyes" diventa "Blue Eyes"):
  //    cerca tutte le carte che contengono la prima parola e confronta i nomi
  //    senza spazi né trattini
  if (!match) {
    const firstWord = card.name.split(' ')[0];
    result = await getJson(`${api}?fname=${encodeURIComponent(firstWord)}`);
    match = result?.data?.find((c) => normalize(c.name) === normalize(card.name));
  }
  if (!match) return null;

  return {
    imageUrl: match.card_images?.[0]?.image_url ?? null,
    rehostPath: `yugioh/${match.id}.jpg`,
    // YGOPRODeck dà un solo prezzo per carta (il più basso tra tutte le
    // espansioni): per una carta rara sarebbe fuorviante, es. 0,02 € invece
    // di 80 €. Per questo il prezzo delle carte Yu-Gi-Oh! si inserisce a mano.
    price: null,
    message: 'Immagine da YGOPRODeck, prezzo da inserire a mano',
  };
}

// ---------------------------------------------------------------------
// Piccole funzioni di aiuto
// ---------------------------------------------------------------------

/** Scarica un JSON. null se "non trovato"; errore se il database non risponde. */
async function getJson(url) {
  const response = await fetch(url, { headers: HEADERS, signal: AbortSignal.timeout(TIMEOUT_MS) });
  // 404 = non trovato; YGOPRODeck risponde 400 quando non trova la carta
  if (response.status === 404 || response.status === 400) return null;
  if (!response.ok) throw new Error(`il database ha risposto con il codice ${response.status}`);
  return response.json();
}

/**
 * Gli elementi il cui nome corrisponde a `wanted` (es. il nome
 * dell'espansione): prima quelli con il nome uguale, poi quelli in cui
 * un nome contiene l'altro (es. "Unlimited" e "Unlimited Edition").
 */
function findAllByName(items, wanted, getName) {
  const target = normalize(wanted);
  if (!target) return [];
  const same = items.filter((item) => normalize(getName(item)) === target);
  const similar = items.filter((item) => {
    const name = normalize(getName(item));
    return name && name !== target && (name.includes(target) || target.includes(name));
  });
  return [...same, ...similar];
}

/** Come findAllByName, ma solo il primo risultato (o null). */
function findByName(items, wanted, getName) {
  return findAllByName(items, wanted, getName)[0] ?? null;
}

/** Per confrontare i nomi: minuscole, senza accenti, spazi e simboli. "Poké-Kyun!" -> "pokekyun" */
function normalize(text) {
  return String(text ?? '')
    .toLowerCase()
    .normalize('NFD') // separa le lettere dagli accenti...
    .replace(/[^a-z0-9]/g, ''); // ...che poi vengono tolti insieme a spazi e simboli
}

function toPrice(value) {
  const price = Number(value);
  return Number.isFinite(price) && price > 0 ? price : null;
}

function priceMessage(source, expansionFound) {
  return expansionFound
    ? `Prezzo di tendenza Cardmarket (fonte: ${source})`
    : `Prezzo di tendenza Cardmarket (fonte: ${source}, espansione non riconosciuta)`;
}
