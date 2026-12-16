// =====================================================================
//  LINGUE DELLA PAGINA PUBBLICA (italiano / inglese)
//
//  Come funziona:
//   - I testi italiani "fissi" della pagina stanno in index.html, come
//     prima: puoi continuare a modificarli lì. Gli elementi traducibili
//     hanno l'attributo data-i18n="nome-del-testo".
//   - Le traduzioni inglesi stanno qui sotto, in TEXTS.en, con lo stesso nome.
//   - I testi creati da JavaScript (es. "Disponibile") hanno qui sia
//     l'italiano sia l'inglese.
//   - Tag, note e info generali NON sono qui: si traducono dal pannello
//     admin, sezione "Da tradurre" (e finiscono nel database).
//
//  Per aggiungere una lingua: aggiungi un blocco in TEXTS (es. "fr") e
//  un pulsante nel selettore della lingua in index.html.
// =====================================================================

const TEXTS = {
  // Solo i testi creati da JavaScript: quelli fissi sono in index.html
  it: {
    allTags: 'Tutti',
    loading: 'Caricamento…',
    loadError: 'Impossibile caricare la lista. Riprova più tardi.',
    noProducts: 'Nessun prodotto da mostrare.',
    noResults: 'Nessun prodotto trovato per «{query}».',
    noRandom: 'Nessun prodotto disponibile da estrarre tra quelli mostrati.',
    badgeToCheck: 'Da verificare',
    badgeAvailable: 'Disponibile',
    badgeUnavailable: 'Non disponibile',
    badgeCard: 'Carta',
    badgeIdea: 'Idea',
    amazonUpdating: 'Prodotto Amazon (in aggiornamento…)',
    product: 'Prodotto',
    otherShop: 'Altro negozio',
    ideaShop: 'Idea regalo',
    priceUpdated: 'Prezzo aggiornato il {date}',
    cardPrice: 'Prezzo medio Cardmarket del {date}',
    approxEuro: 'circa {price}',
    copyLink: 'Copia il link',
    copied: 'Copiato!',
    copyPrompt: 'Copia questo link:',
    viewProduct: 'Vedi prodotto',
  },

  en: {
    // --- testi fissi di index.html (stessi nomi di data-i18n) ---
    pageTitle: 'Giftsource',
    subtitle: 'These are my gift ideas – anything goes!',
    adminLink: 'Admin area',
    infoTitle: 'Good to know',
    infoIntro: 'A few details that might help you choose a gift.',
    searchLabel: 'Search',
    searchPlaceholder: 'Search by name or tag…',
    sortLabel: 'Sort:',
    sortRecent: 'Newest',
    sortPriceAsc: 'Price: low to high',
    sortPriceDesc: 'Price: high to low',
    randomButton: 'Surprise me',
    randomTitle: 'Pick a random gift from the ones shown',
    pickAgain: 'Pick again',
    closeRandom: 'Close',
    footerPrices:
      'Amazon prices are updated automatically several times a day and may change: the valid price is the one shown on Amazon at the time of purchase.',
    footerOtherCurrencies: 'Prices in other currencies are converted to euros using the European Central Bank exchange rates, so they are approximate.',
    affiliateNote: 'As an Amazon Associate I earn from qualifying purchases.',

    // --- testi creati da JavaScript ---
    allTags: 'All',
    loading: 'Loading…',
    loadError: "Couldn't load the list. Please try again later.",
    noProducts: 'No items to show.',
    noResults: 'No items found for “{query}”.',
    noRandom: 'No available items to pick from among those shown.',
    badgeToCheck: 'Not checked yet',
    badgeAvailable: 'Available',
    badgeUnavailable: 'Unavailable',
    badgeCard: 'Card',
    badgeIdea: 'Idea',
    amazonUpdating: 'Amazon product (updating…)',
    product: 'Item',
    otherShop: 'Other shop',
    ideaShop: 'Gift idea',
    priceUpdated: 'Price updated on {date}',
    cardPrice: 'Cardmarket average price on {date}',
    approxEuro: 'approx. {price}',
    copyLink: 'Copy link',
    copied: 'Copied!',
    copyPrompt: 'Copy this link:',
    viewProduct: 'View item',
  },
};

// Il formato di numeri, prezzi e date per ogni lingua
const LOCALES = { it: 'it-IT', en: 'en-GB' };

// Dove il browser ricorda la lingua scelta dal visitatore
const STORAGE_KEY = 'giftsource-lang';

/** La lingua attuale: quella scelta in passato, altrimenti quella del browser. */
export let lang = chooseStartLanguage();

function chooseStartLanguage() {
  const saved = localStorage.getItem(STORAGE_KEY);
  if (saved && TEXTS[saved]) return saved;
  // navigator.language è es. "it-IT" o "en-US": guardiamo le prime due lettere
  return navigator.language?.toLowerCase().startsWith('it') ? 'it' : 'en';
}

/** Il formato locale della lingua attuale, es. 'it-IT' (per prezzi e date). */
export function locale() {
  return LOCALES[lang];
}

/**
 * Un testo nella lingua attuale. Le parti tra graffe vengono sostituite:
 *   t('priceUpdated', { date: '12/12/26' }) -> "Prezzo aggiornato il 12/12/26"
 * Se manca la traduzione si usa l'italiano.
 */
export function t(key, values = {}) {
  const text = TEXTS[lang][key] ?? TEXTS.it[key] ?? key;
  return text.replace(/\{(\w+)\}/g, (_, name) => values[name] ?? '');
}

/** Cambia lingua, la ricorda per le prossime visite e aggiorna i testi fissi. */
export function setLanguage(newLang) {
  if (!TEXTS[newLang]) return;
  lang = newLang;
  localStorage.setItem(STORAGE_KEY, newLang);
  applyStaticTexts();
}

/**
 * Aggiorna i testi fissi della pagina (quelli con data-i18n).
 * L'italiano originale di index.html viene ricordato la prima volta,
 * così tornando all'italiano si rimette quello.
 *   data-i18n="nome"             -> cambia il testo dell'elemento
 *   data-i18n-placeholder="nome" -> cambia il testo grigio di un campo
 *   data-i18n-title="nome"       -> cambia il suggerimento al passaggio del mouse
 */
export function applyStaticTexts() {
  document.documentElement.lang = lang;

  for (const element of document.querySelectorAll('[data-i18n]')) {
    element.dataset.it ??= element.textContent; // ricorda l'italiano
    element.textContent = lang === 'it' ? element.dataset.it : TEXTS[lang][element.dataset.i18n] ?? element.dataset.it;
  }
  for (const [attribute, dataName] of [['placeholder', 'i18nPlaceholder'], ['title', 'i18nTitle']]) {
    for (const element of document.querySelectorAll(`[data-i18n-${attribute}]`)) {
      const savedName = `it${attribute}`;
      element.dataset[savedName] ??= element.getAttribute(attribute) ?? '';
      const key = element.dataset[dataName];
      element.setAttribute(attribute, lang === 'it' ? element.dataset[savedName] : TEXTS[lang][key] ?? element.dataset[savedName]);
    }
  }
  // Evidenzia il pulsante della lingua attiva
  for (const button of document.querySelectorAll('[data-lang]')) {
    button.classList.toggle('active', button.dataset.lang === lang);
    button.setAttribute('aria-pressed', String(button.dataset.lang === lang));
  }
}
