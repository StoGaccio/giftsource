# Giftsource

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
| `site/js/config.js` | **Le impostazioni del sito, da compilare** |
| `site/js/utils.js` | Funzioni comuni (formattazione dei prezzi, link Amazon, tag) |
| `site/css/style.css` | La grafica (i colori sono variabili in cima al file) |
| `supabase/schema.sql` | Crea le tabelle del database e le regole di sicurezza |
| `updater/update.js` | Lo script che aggiorna i prodotti |
| `updater/lib/` | I moduli dell'aggiornatore: Amazon, controllo link, Telegram, database |
| `updater/test-amazon.js` | Prova manuale: legge un prodotto Amazon e mostra cosa trova |
| `.github/workflows/` | Le "istruzioni" per GitHub: pubblicare il sito ed eseguire l'aggiornatore |

---

## Problemi con Amazon

L'aggiornatore legge le pagine dei prodotti Amazon come farebbe un browser (si chiama *scraping*). Funziona senza account né chiavi, ma con alcuni limiti:

- **Amazon a volte blocca la lettura** mostrando un captcha, soprattutto ai server come quelli di GitHub. In quel caso il prodotto **non cambia**: restano l'ultimo prezzo e l'ultima disponibilità conosciuti, e si riprova al giro successivo. Sulla pagina pubblica la scritta "Prezzo aggiornato il…" indica sempre l'ultima lettura riuscita.
- **Le condizioni d'uso di Amazon vietano la lettura automatica delle pagine.** Per una lista personale, con poche richieste distanziate, il rischio pratico è basso, ma è giusto saperlo.
- **Amazon Affiliati**: le regole del programma vietano di mostrare prezzi letti dalle pagine. Se usi il tag affiliato in `config.js`, rischi la chiusura dell'account Affiliati. Per questo il tag è vuoto di default.
- **Se Amazon cambia le sue pagine**, la lettura può smettere di funzionare (l'admin mostra "Pagina Amazon non riconosciuta"). I punti da correggere sono tutti nella sezione 3 di [`updater/lib/amazon.js`](updater/lib/amazon.js).
- **Se i blocchi sono troppi**, puoi far girare l'aggiornatore dal tuo PC, dove Amazon blocca molto meno (vedi sotto). Il PC però deve essere acceso.
