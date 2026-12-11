// =====================================================================
//  CONNESSIONE A SUPABASE
//  Crea un unico "client" Supabase condiviso da tutte le pagine.
//  La libreria viene caricata da una CDN: non serve installare nulla.
// =====================================================================

import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm';
import { CONFIG } from './config.js';

export const supabase = createClient(CONFIG.supabaseUrl, CONFIG.supabaseKey);
