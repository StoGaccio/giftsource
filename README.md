# 🎁 Giftsource

**Giftsource** è una lista dei desideri da condividere con chiunque:

- **Pagina pubblica**: mostra i prodotti con prezzo, disponibilità e tag, e si possono filtrare per tag. Ogni prodotto ha un pulsante per **copiarne il link**.
- **Pannello admin** (`admin.html`): per aggiungere, modificare ed eliminare prodotti, e per vedere se gli aggiornamenti automatici funzionano. Si accede con email e password.
- **Prodotti Amazon**: prezzo, disponibilità, titolo e immagine vengono letti automaticamente dalla pagina del prodotto su Amazon.
- **Prodotti di altri negozi**: i dati li inserisci tu a mano. Il sistema controlla solo che il link funzioni ancora.
- **Notifiche Telegram**: ti arriva un messaggio quando un prodotto diventa non disponibile, e quando l'aggiornamento automatico smette di funzionare.

---

## Come funziona

```
 ┌──────────────────────┐        legge         ┌──────────────────┐
 │  Sito (GitHub Pages) │ ───────────────────▶ │                  │
 │  index.html          │                      │     Supabase     │
 │  admin.html          │ ───── scrive ──────▶ │  (database +     │
 └──────────────────────┘   (solo se loggato)  │   login admin)   │
                                               │                  │
 ┌──────────────────────┐  legge e aggiorna    │                  │
 │ Aggiornatore         │ ◀──────────────────▶ └──────────────────┘
 │ (GitHub Actions,     │
 │  ogni 3 ore)         │ ──▶ pagine Amazon (prezzi e disponibilità)
 │                      │ ──▶ altri negozi (il link funziona?)
 │                      │ ──▶ Telegram (avvisi)
 └──────────────────────┘
```

## Struttura dei file

| Percorso | A cosa serve |
|---|---|
| `site/` | **Il sito**: è l'unica cartella pubblicata online |
| `site/index.html` + `site/js/wishlist.js` | La pagina pubblica |
| `site/admin.html` + `site/js/admin.js` | Il pannello admin |
| `site/js/config.js` | ⚙️ **Le impostazioni del sito, da compilare** |
| `site/js/utils.js` | Funzioni comuni (formattazione dei prezzi, link Amazon, tag) |
| `site/css/style.css` | La grafica (i colori sono variabili in cima al file) |
| `supabase/schema.sql` | Crea le tabelle del database e le regole di sicurezza |
| `updater/update.js` | Lo script che aggiorna i prodotti |
| `updater/lib/` | I moduli dell'aggiornatore: Amazon, controllo link, Telegram, database |
| `updater/test-amazon.js` | Prova manuale: legge un prodotto Amazon e mostra cosa trova |
| `.github/workflows/` | Le "istruzioni" per GitHub: pubblicare il sito ed eseguire l'aggiornatore |

---

## Guida all'installazione

Segui i passaggi in ordine. Ti servono circa 30–45 minuti.

### Passo 1 – Supabase (database e login)

1. Crea un account gratuito su <https://supabase.com> e poi un **nuovo progetto**. Scegli una regione europea, per esempio Frankfurt.
2. Apri **SQL Editor** → **New query** e incolla tutto il contenuto di [`supabase/schema.sql`](supabase/schema.sql).
   **Prima di eseguirlo**, sostituisci `tua-email@example.com` con la tua email (compare una volta sola, nella sezione 1). Poi premi **Run**.
   > Il file si può rieseguire senza perdere dati: se in futuro viene aggiornato, incollalo e rieseguilo.
3. Crea il tuo utente admin: **Authentication** → **Users** → **Add user** → **Create new user**.
   Inserisci la stessa email e una password, e spunta *Auto Confirm User*.
4. Blocca le nuove registrazioni: in **Authentication** → **Sign In / Providers**, disattiva **Allow new users to sign up**.
5. Copia le chiavi da **Project Settings** → **API Keys**:
   - la **Publishable key** (o *anon*) → va nel sito, al passo 4;
   - la **Secret key** (o *service_role*) → va **solo** nei Secrets di GitHub, al passo 5. ⚠️ Non metterla mai nel sito.
   - Copia anche il **Project URL** (`https://xxxx.supabase.co`), che trovi in **Project Settings** → **Data API**.

### Passo 2 – Bot Telegram

1. Su Telegram apri **@BotFather**, scrivi `/newbot` e segui le istruzioni.
   Alla fine ricevi il **token** del bot (qualcosa come `123456789:AA...`).
2. Apri la chat con il tuo nuovo bot e scrivigli un messaggio qualsiasi, per esempio "ciao".
3. Apri nel browser `https://api.telegram.org/bot<IL_TUO_TOKEN>/getUpdates`.
   Cerca `"chat":{"id":123456789` e quel numero è il tuo **chat ID**.

### Passo 3 – Repository GitHub

1. Crea un account su <https://github.com>, se non ce l'hai.
2. Crea un **nuovo repository** **pubblico** (GitHub Pages è gratuito solo per i repository pubblici), per esempio `giftsource`.
   Non aggiungere README né `.gitignore`: ci sono già.

### Passo 4 – Configura il sito

Apri [`site/js/config.js`](site/js/config.js) e inserisci:
- `supabaseUrl` → il Project URL di Supabase
- `supabaseKey` → la **Publishable key**
- `amazonPartnerTag` → lascialo vuoto, a meno che tu non sia iscritto ad Amazon Affiliati (leggi prima [Amazon: da sapere](#amazon-da-sapere))

Queste informazioni sono pubbliche per natura, quindi possono stare su GitHub.

### Passo 5 – Carica il codice e imposta i Secrets

Da un terminale (in VS Code: **Terminale** → **Nuovo terminale**):

```powershell
cd Z:\Progetti\Giftsource
git init -b main
git add .
git commit -m "Prima versione di Giftsource"
git remote add origin https://github.com/IL-TUO-UTENTE/giftsource.git
git push -u origin main
```

Poi, su GitHub, apri il repository → **Settings** → **Secrets and variables** → **Actions** → **New repository secret**, e crea questi secret:

| Nome | Valore |
|---|---|
| `SUPABASE_URL` | Project URL di Supabase |
| `SUPABASE_SECRET_KEY` | **Secret key** di Supabase |
| `TELEGRAM_BOT_TOKEN` | Token del bot |
| `TELEGRAM_CHAT_ID` | Il tuo chat ID |

### Passo 6 – Attiva GitHub Pages

1. Nel repository vai su **Settings** → **Pages** → in **Source** scegli **GitHub Actions**.
2. Vai nel tab **Actions** → **Pubblica sito** → **Run workflow**.
3. Dopo circa un minuto il sito è online su `https://IL-TUO-UTENTE.github.io/giftsource/`.
   Il pannello admin si trova su `https://IL-TUO-UTENTE.github.io/giftsource/admin.html`.

### Passo 7 – Prova tutto

1. Entra nell'admin e aggiungi un prodotto Amazon e uno di un altro negozio.
2. Vai nel tab **Actions** → **Aggiorna prodotti** → **Run workflow**, poi aspetta che finisca.
3. Ricarica l'admin: nel riquadro **Stato degli aggiornamenti** vedi com'è andata (es. "Amazon: letti 1 su 1").
4. Ricarica la pagina pubblica: il prodotto Amazon ora ha prezzo, immagine e disponibilità.
5. Per provare la notifica Telegram, aggiungi un prodotto "altro negozio" con un link inesistente (es. `https://www.ikea.com/it/it/p/questo-non-esiste/`) e rilancia l'aggiornatore.

---

## Uso quotidiano

- **Aggiungere un prodotto**: entra nell'admin, incolla il link, aggiungi i tag e salva.
  - **Amazon**: puoi incollare anche i link brevi (`amzn.eu/...`). Prezzo e dati arrivano al successivo aggiornamento, che avviene entro 3 ore. Se non vuoi aspettare, avvialo a mano da **Actions**.
  - **Altri negozi**: inserisci tu nome del negozio, prezzo, titolo e link dell'immagine. Per il link dell'immagine: tasto destro sulla foto del prodotto → "Copia indirizzo immagine".
- **Tag**: scrivili separati da virgola. Diventano automaticamente i filtri della pagina pubblica.
- **Titolo Amazon troppo lungo?** Scrivine uno tuo nell'admin: l'aggiornatore non lo sovrascrive.

## Stato degli aggiornamenti e avvisi

In cima al pannello admin c'è il riquadro **Stato degli aggiornamenti**:

| Cosa vedi | Significato |
|---|---|
| ✅ Tutto ok | L'ultimo aggiornamento è andato bene |
| ⚠️ Completato con avvisi | Problemi previsti, per esempio Amazon ha bloccato qualche pagina. Di solito si risolve da solo al giro successivo |
| ❌ Errore | Qualcosa si è rotto (es. il database non risponde, Telegram non funziona). Leggi i dettagli sotto |
| ⏰ Non gira da X ore | L'aggiornatore non parte più. Controlla il tab **Actions** su GitHub |

Sotto trovi l'elenco dei problemi, l'ultima lettura riuscita da Amazon e lo storico delle ultime esecuzioni (lo storico viene conservato per 30 giorni).

**Avvisi su Telegram**: ti arriva un messaggio ❌ quando:
- c'è un **errore** vero, subito;
- **nessun prodotto Amazon** è stato letto per **24 ore** di fila (per un blocco ogni tanto non ti disturba).

L'avviso arriva **una volta sola**. Quando tutto torna a funzionare ricevi un messaggio ✅.
Il numero di ore si può cambiare con la variabile `AMAZON_ALERT_AFTER_HOURS` (vedi [`updater/lib/config.js`](updater/lib/config.js)).

> Se l'aggiornatore non parte affatto (caso ⏰), non può nemmeno mandarti il messaggio: in quel caso lo vedi solo nell'admin, oppure dall'email che GitHub manda quando un job fallisce.

## Amazon: da sapere

L'aggiornatore legge le pagine dei prodotti Amazon come farebbe un browser (si chiama *scraping*). Funziona senza account né chiavi, ma con alcuni limiti:

- **Amazon a volte blocca la lettura** mostrando un captcha, soprattutto ai server come quelli di GitHub. In quel caso il prodotto **non cambia**: restano l'ultimo prezzo e l'ultima disponibilità conosciuti, e si riprova al giro successivo. Sulla pagina pubblica la scritta "Prezzo aggiornato il…" indica sempre l'ultima lettura riuscita.
- **Le condizioni d'uso di Amazon vietano la lettura automatica delle pagine.** Per una lista personale, con poche richieste distanziate, il rischio pratico è basso, ma è giusto saperlo.
- **Amazon Affiliati**: le regole del programma vietano di mostrare prezzi letti dalle pagine. Se usi il tag affiliato in `config.js`, rischi la chiusura dell'account Affiliati. Per questo il tag è vuoto di default.
- **Se Amazon cambia le sue pagine**, la lettura può smettere di funzionare (l'admin mostra "Pagina Amazon non riconosciuta"). I punti da correggere sono tutti nella sezione 3 di [`updater/lib/amazon.js`](updater/lib/amazon.js).
- **Se i blocchi sono troppi**, puoi far girare l'aggiornatore dal tuo PC, dove Amazon blocca molto meno (vedi sotto). Il PC però deve essere acceso.

## Da sapere

- **Aggiornamento ogni 3 ore, non in tempo reale.** È il compromesso per un sito gratuito senza server. Puoi cambiare la frequenza nel file [`.github/workflows/update-products.yml`](.github/workflows/update-products.yml), ma più richieste fai ad Amazon, più è probabile che ti blocchi.
- **Controllo dei link degli altri negozi.** Alcuni negozi bloccano i controlli automatici. In quel caso il prodotto mostra "Non verificabile" e **non** ti arriva la notifica, per evitare falsi allarmi. La notifica arriva solo se la pagina risponde "non trovata" (404) o se il sito non esiste più.
- **Le notifiche "non disponibile" arrivano una volta sola**, nel momento in cui il prodotto passa da disponibile a non disponibile.
- **Inattività di GitHub.** Se il repository resta senza modifiche per 60 giorni, GitHub sospende i job programmati e ti avvisa via email. Basta riattivarli dal tab **Actions** o fare un piccolo commit.

## Provare sul tuo PC

**Il sito**: i file JavaScript usano i *moduli* (`import`), che non funzionano aprendo `index.html` con doppio clic.
In VS Code installa l'estensione **Live Server**, poi fai tasto destro su `site/index.html` → **Open with Live Server**.

**L'aggiornatore** (serve [Node.js](https://nodejs.org), versione 20.6 o successiva):

```powershell
cd Z:\Progetti\Giftsource\updater
node test-amazon.js B0CFPWLGF2   # legge un prodotto Amazon e mostra cosa trova (non tocca il database)
```

Per far girare l'aggiornatore completo, copia `updater/.env.example` come `updater/.env`, compila i valori e lancia `npm run start:local`.
Per farlo girare in automatico dal PC, puoi usare l'**Utilità di pianificazione** di Windows con lo stesso comando.

## Integrare la lista nel tuo sito

Il database e l'aggiornatore restano invariati, perché sono indipendenti dal sito. Per spostare la lista nel tuo sito:

1. Copia nel tuo sito `site/js/` (tutti i file) e `site/css/style.css`. Se vuoi, rinomina le classi CSS per evitare conflitti.
2. Nella pagina dove vuoi la lista, copia il contenuto di `<main>` e il `<footer>` da `site/index.html` e aggiungi:
   ```html
   <script type="module" src="js/wishlist.js"></script>
   ```
3. Fai lo stesso con `admin.html` se vuoi l'admin dentro il tuo sito.

Il pulsante "Copia link" usa gli appunti del browser, che funzionano solo su siti `https` (o in locale). Su un sito `http` compare invece una finestra con il link da copiare a mano.
