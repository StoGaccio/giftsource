-- =====================================================================
--  GIFTSOURCE – SCHEMA DEL DATABASE
--  Da eseguire in Supabase: menu "SQL Editor" > "New query",
--  incolla tutto il file e premi "Run".
--
--  Si può rieseguire senza problemi (es. dopo un aggiornamento di questo
--  file): le tabelle esistenti e i loro dati NON vengono cancellati.
-- =====================================================================


-- ---------------------------------------------------------------------
-- 1. Chi è l'admin
--    !!! Sostituisci tua-email@example.com con l'email del tuo utente admin !!!
--    (è l'unico punto del file da modificare)
-- ---------------------------------------------------------------------
create or replace function public.is_admin()
returns boolean
language sql
stable
as $$
  select coalesce((auth.jwt() ->> 'email') = 'tua-email@example.com', false)
$$;


-- ---------------------------------------------------------------------
-- 2. Tabella dei prodotti
-- ---------------------------------------------------------------------
create table if not exists public.products (
  id                   bigint generated always as identity primary key,

  -- Da dove viene il prodotto:
  --   'amazon'   -> dati letti automaticamente dalla pagina Amazon
  --   'external' -> altro negozio: dati inseriti a mano, si controlla solo il link
  source               text not null check (source in ('amazon', 'external')),

  url                  text not null,          -- link originale inserito dall'admin
  asin                 text,                   -- codice prodotto Amazon (10 caratteri), solo per 'amazon'
  shop_name            text,                   -- nome del negozio, solo per 'external'

  title                text,                   -- nome del prodotto
  image_url            text,                   -- immagine del prodotto
  price                numeric(10, 2),         -- prezzo
  currency             text not null default 'EUR',

  -- Disponibilità:
  --   is_available = true  -> disponibile / link funzionante
  --   is_available = false -> non disponibile / link non funzionante
  --   is_available = null  -> non ancora verificato
  is_available         boolean,
  availability_message text,                   -- testo leggibile, es. "Disponibilità immediata"

  tags                 text[] not null default '{}',  -- elenco di tag, es. {'libri','casa'}
  note                 text,                   -- nota personale visibile a tutti (es. "taglia M")

  last_checked_at      timestamptz,            -- ultima lettura riuscita da parte dell'aggiornatore
  created_at           timestamptz not null default now()
);


-- ---------------------------------------------------------------------
-- 3. Storico degli aggiornamenti
--    Ogni esecuzione dell'aggiornatore scrive qui una riga con l'esito.
--    Il pannello admin la legge per mostrarti se qualcosa non va.
-- ---------------------------------------------------------------------
create table if not exists public.updater_runs (
  id                     bigint generated always as identity primary key,
  started_at             timestamptz not null,
  finished_at            timestamptz not null,

  -- 'ok' = tutto bene, 'avvisi' = problemi previsti (es. Amazon ha
  -- bloccato qualche pagina), 'errore' = qualcosa si è rotto
  status                 text not null check (status in ('ok', 'avvisi', 'errore')),
  summary                text,                         -- es. "Amazon: 8 letti su 10 (2 bloccati)"
  errors                 text[] not null default '{}',
  warnings               text[] not null default '{}',

  last_amazon_success_at timestamptz,                  -- ultima volta che Amazon è stato letto
  alert_open             boolean not null default false, -- true = almeno un avviso Telegram inviato e non ancora risolto
  open_alerts            text[] not null default '{}'   -- quali avvisi sono aperti, es. {'cap','errori'}
);

-- Per chi aveva già creato la tabella prima che esistesse open_alerts
alter table public.updater_runs add column if not exists open_alerts text[] not null default '{}';


-- ---------------------------------------------------------------------
-- 4. Sicurezza (Row Level Security)
--    Senza queste regole chiunque potrebbe modificare le tabelle
--    usando la chiave pubblica che sta nel sito.
--    ("drop policy if exists" serve solo a poter rieseguire il file)
-- ---------------------------------------------------------------------
alter table public.products enable row level security;
alter table public.updater_runs enable row level security;

-- Prodotti: tutti (anche i visitatori non loggati) possono LEGGERE...
drop policy if exists "Tutti possono leggere" on public.products;
create policy "Tutti possono leggere"
  on public.products for select
  using (true);

-- ...ma solo l'admin può AGGIUNGERE, MODIFICARE ed ELIMINARE.
drop policy if exists "Solo admin inserisce" on public.products;
create policy "Solo admin inserisce"
  on public.products for insert to authenticated
  with check ((select public.is_admin()));

drop policy if exists "Solo admin modifica" on public.products;
create policy "Solo admin modifica"
  on public.products for update to authenticated
  using      ((select public.is_admin()))
  with check ((select public.is_admin()));

drop policy if exists "Solo admin elimina" on public.products;
create policy "Solo admin elimina"
  on public.products for delete to authenticated
  using ((select public.is_admin()));

-- Storico degli aggiornamenti: lo può leggere SOLO l'admin.
-- (A scriverlo è l'aggiornatore, che non ha bisogno di regole: vedi sotto.)
drop policy if exists "Solo admin legge lo storico" on public.updater_runs;
create policy "Solo admin legge lo storico"
  on public.updater_runs for select to authenticated
  using ((select public.is_admin()));

-- Nota: l'aggiornatore automatico (GitHub Actions) usa la chiave "secret"
-- (service_role), che ignora queste regole. Per questo quella chiave
-- NON deve mai finire nel sito, ma solo nei "Secrets" di GitHub.


-- ---------------------------------------------------------------------
-- 5. Permessi di accesso alle tabelle
--    Nei progetti Supabase recenti le tabelle create da SQL non sono
--    accessibili finché non lo si permette esplicitamente. Senza queste
--    righe il sito mostra "Impossibile caricare la lista".
--    Le regole della sezione 4 restano valide: qui si dice CHI può usare
--    le tabelle, lì si dice QUALI righe può leggere o modificare.
--      anon          = i visitatori non loggati
--      authenticated = chi ha fatto login (tu, nell'admin)
--      service_role  = l'aggiornatore automatico
-- ---------------------------------------------------------------------
grant usage on schema public to anon, authenticated, service_role;

grant select on public.products to anon, authenticated;
grant insert, update, delete on public.products to authenticated;
grant select on public.updater_runs to authenticated;
grant all on public.products, public.updater_runs to service_role;

grant execute on function public.is_admin() to anon, authenticated;


-- ---------------------------------------------------------------------
-- 6. Spazio file per le immagini delle carte
--    Alcuni database di carte (es. YGOPRODeck per Yu-Gi-Oh!) vietano di
--    mostrare le loro immagini direttamente: l'aggiornatore le copia qui.
--    "public = true" significa che chiunque può VEDERE le immagini (come
--    sul sito); solo l'aggiornatore, con la chiave secret, può caricarle.
-- ---------------------------------------------------------------------
insert into storage.buckets (id, name, public)
values ('card-images', 'card-images', true)
on conflict (id) do nothing;
