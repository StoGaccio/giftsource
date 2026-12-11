// =====================================================================
//  CONFIGURAZIONE DEL SITO
//  Questi valori sono PUBBLICI: finiscono nel browser di chi visita
//  il sito, quindi qui non vanno MAI messe chiavi segrete.
// =====================================================================

export const CONFIG = {
  // Supabase > Project Settings > API (o "Data API")
  supabaseUrl: 'https://pjvkvrrajecggoqqymrw.supabase.co',

  // Supabase > Project Settings > API Keys > "Publishable key"
  // (nei progetti più vecchi si chiama "anon public").
  // È pensata per stare nel browser: la sicurezza è garantita dalle
  // regole definite in supabase/schema.sql.
  supabaseKey: 'sb_publishable_7g8D8s4Rfa6QRJZegEZa9w_CchR-7Yy',

  // FACOLTATIVO: il tuo "tag" di Amazon Affiliati (es. "nomesito-21").
  // Se lo compili, viene aggiunto ai link Amazon e nel piè di pagina
  // compare la frase obbligatoria "In qualità di Affiliato Amazon…".
  // Lascialo vuoto ('') se non sei iscritto ad Amazon Affiliati.
  // ATTENZIONE: le regole di Amazon Affiliati vietano di leggere i prezzi
  // dalle pagine Amazon (come fa l'aggiornatore): usando il tag rischi
  // la chiusura dell'account Affiliati. Vedi il README.
  amazonPartnerTag: '',

  // Il marketplace Amazon usato per costruire i link.
  amazonDomain: 'www.amazon.it',
};
