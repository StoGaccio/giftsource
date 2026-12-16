// =====================================================================
//  CONNESSIONE A SUPABASE
//  Crea un unico "client" Supabase condiviso da tutte le pagine.
//  La libreria viene caricata da una CDN: non serve installare nulla.
// =====================================================================

import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm';
import { CONFIG } from './config.js';

// ---------------------------------------------------------------------
// "Resta connesso"
// Supabase salva l'accesso nel browser. Dove lo salviamo decide quanto dura:
//   - localStorage   -> resta anche chiudendo il browser ("Resta connesso")
//   - sessionStorage -> sparisce quando chiudi la scheda
// La scelta della casella nel login si ricorda in localStorage.
// ---------------------------------------------------------------------
const REMEMBER_KEY = 'giftsource-resta-connesso';

/** true se l'ultima volta hai spuntato "Resta connesso" (all'inizio: sì). */
export function getRememberMe() {
  return localStorage.getItem(REMEMBER_KEY) !== '0';
}

/** Salva la scelta della casella "Resta connesso" (da chiamare prima del login). */
export function setRememberMe(remember) {
  localStorage.setItem(REMEMBER_KEY, remember ? '1' : '0');
}

// Un "contenitore" su misura per Supabase: scrive in localStorage o in
// sessionStorage secondo la scelta, e legge da tutti e due.
const sessionStore = {
  getItem: (key) => localStorage.getItem(key) ?? sessionStorage.getItem(key),
  setItem: (key, value) => {
    const keep = getRememberMe() ? localStorage : sessionStorage;
    const other = keep === localStorage ? sessionStorage : localStorage;
    keep.setItem(key, value);
    other.removeItem(key); // niente copie vecchie nell'altro contenitore
  },
  removeItem: (key) => {
    localStorage.removeItem(key);
    sessionStorage.removeItem(key);
  },
};

export const supabase = createClient(CONFIG.supabaseUrl, CONFIG.supabaseKey, {
  auth: { storage: sessionStore },
});
