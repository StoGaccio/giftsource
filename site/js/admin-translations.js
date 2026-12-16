// =====================================================================
//  PANNELLO ADMIN – "DA TRADURRE"
//  Le traduzioni inglesi dei testi che scrivi tu:
//   - tag                 -> tabella tag_translations
//   - note dei prodotti   -> colonna note_en della tabella products
//   - "Buono a sapersi"   -> colonne label_en e value_en di site_info
//  Normalmente si vedono solo i testi senza traduzione; con la casella
//  "Mostra anche quelli già tradotti" si possono correggere anche gli altri.
// =====================================================================

import { initSizeConverter } from './admin-sizes.js';
import { allTags, data, loadData, onDataChange } from './admin-data.js';
import { supabase } from './supabase.js';
import { escapeHtml } from './utils.js';

const container = document.getElementById('translations');
const showTranslated = document.getElementById('show-translated');
const saveButton = document.getElementById('save-translations');
const message = document.getElementById('translations-message');
const countBadge = document.getElementById('translate-count');

/** Da chiamare una volta, all'apertura del pannello. */
export function initTranslations() {
  initSizeConverter(); // convertitore di taglie (vedi admin-sizes.js)
  onDataChange(renderTranslations);
  showTranslated.addEventListener('change', renderTranslations);
}

/**
 * Tutti i testi traducibili, come elenco di "voci":
 *   { kind, key, field, italian, english, context }
 *   kind: 'tag' | 'note' | 'info'   (che tipo di testo è)
 *   key: cosa identifica la voce (il tag, o l'id del prodotto / della riga)
 *   field: per le info, 'label' (l'etichetta) o 'value' (il valore)
 */
export function translationItems() {
  const items = [];

  for (const tag of allTags()) {
    items.push({ kind: 'tag', key: tag, italian: tag, english: data.tagTranslations[tag] ?? '' });
  }
  for (const product of data.products.filter((p) => p.note)) {
    items.push({
      kind: 'note',
      key: product.id,
      italian: product.note,
      english: product.note_en ?? '',
      context: product.title || product.url || '',
    });
  }
  for (const row of data.siteInfo) {
    items.push({ kind: 'info', key: row.id, field: 'label', italian: row.label, english: row.label_en ?? '' });
    items.push({ kind: 'info', key: row.id, field: 'value', italian: row.value, english: row.value_en ?? '', context: row.label });
  }
  return items;
}

const SECTION_TITLES = { tag: 'Tag', note: 'Note dei prodotti', info: 'Buono a sapersi' };

function renderTranslations() {
  // Tabelle mancanti: prima va eseguito l'SQL
  if (data.missingTables.includes('tag_translations')) {
    container.innerHTML = '<p class="error">La tabella tag_translations non esiste ancora: esegui l\'SQL dell\'ultimo aggiornamento in Supabase.</p>';
    countBadge.hidden = true;
    return;
  }

  const items = translationItems();
  const missing = items.filter((item) => !item.english);
  countBadge.hidden = missing.length === 0;
  countBadge.textContent = missing.length;

  const visible = showTranslated.checked ? items : missing;
  if (visible.length === 0) {
    container.innerHTML = '<p class="muted">🎉 Tutto tradotto!</p>';
    return;
  }

  // Un gruppo per tipo (Tag, Note, Buono a sapersi)
  let html = '';
  for (const kind of ['tag', 'note', 'info']) {
    const group = visible.filter((item) => item.kind === kind);
    if (group.length === 0) continue;
    html += `<h3>${SECTION_TITLES[kind]} <span class="muted">(${group.length})</span></h3>`;
    html += group.map(translationRow).join('');
  }
  container.innerHTML = html;
  container.querySelectorAll('textarea').forEach(fitHeight);
}

/** Adatta l'altezza del campo al testo: più è lungo, più righe occupa. */
function fitHeight(textarea) {
  textarea.style.height = 'auto'; // prima si "sgonfia"...
  textarea.style.height = `${textarea.scrollHeight + 2}px`; // ...poi prende l'altezza del testo (+2 = i bordi)
}

// Mentre scrivi, il campo si allunga (o si accorcia)
container.addEventListener('input', (event) => {
  if (event.target.matches('textarea')) fitHeight(event.target);
});

// Invio non va a capo: una traduzione è una riga sola (il testo va a capo da solo)
container.addEventListener('keydown', (event) => {
  if (event.target.matches('textarea') && event.key === 'Enter') event.preventDefault();
});

// Se la finestra cambia larghezza, le righe cambiano: si ricalcolano le altezze
window.addEventListener('resize', () => container.querySelectorAll('textarea').forEach(fitHeight));

function translationRow(item) {
  // data-*: servono al salvataggio per sapere dove scrivere la traduzione
  return `
    <div class="translation-row" data-kind="${item.kind}" data-key="${escapeHtml(item.key)}" data-field="${item.field ?? ''}"
         data-original="${escapeHtml(item.english)}">
      <div class="translation-italian">
        ${escapeHtml(item.italian)}
        ${item.context ? `<div class="muted">${escapeHtml(item.context)}</div>` : ''}
      </div>
      <!-- textarea (e non input): le traduzioni lunghe vanno a capo e il campo si allunga in basso -->
      <textarea rows="1" placeholder="In inglese…" aria-label="Traduzione in inglese">${escapeHtml(item.english)}</textarea>
      <button type="button" class="button button-secondary button-small" data-copy="${escapeHtml(item.italian)}"
              title="In inglese si scrive uguale (es. nomi, marche, taglie)">Uguale</button>
    </div>`;
}

// Pulsante "Uguale": copia il testo italiano nel campo inglese
container.addEventListener('click', (event) => {
  const button = event.target.closest('button[data-copy]');
  if (!button) return;
  const textarea = button.closest('.translation-row').querySelector('textarea');
  textarea.value = button.dataset.copy;
  fitHeight(textarea);
});

/** Il testo inglese di una riga, su una riga sola (gli "a capo" incollati diventano spazi). */
function englishOf(row) {
  return row.querySelector('textarea').value.replace(/\s+/g, ' ').trim();
}

// Salvataggio di tutte le traduzioni modificate
saveButton.addEventListener('click', async () => {
  const changed = [...container.querySelectorAll('.translation-row')].filter(
    (row) => englishOf(row) !== row.dataset.original,
  );
  if (changed.length === 0) return showMessage('Nessuna traduzione da salvare.');

  showMessage('Salvataggio…');
  const errors = [];

  for (const row of changed) {
    const english = englishOf(row) || null; // vuoto = togli la traduzione
    const { kind, key, field } = row.dataset;
    let result;

    if (kind === 'tag') {
      result = english
        ? await supabase.from('tag_translations').upsert({ tag: key, en: english }) // upsert = aggiunge o sostituisce
        : await supabase.from('tag_translations').delete().eq('tag', key);
    }
    if (kind === 'note') {
      result = await supabase.from('products').update({ note_en: english }).eq('id', key);
    }
    if (kind === 'info') {
      result = await supabase.from('site_info').update({ [`${field}_en`]: english }).eq('id', key);
    }
    if (result?.error) errors.push(result.error.message);
  }

  if (errors.length > 0) showMessage(`Errore: ${errors[0]}`, true);
  else showMessage(`Salvate ${changed.length} traduzioni ✔`);
  loadData();
});

function showMessage(text, isError = false) {
  message.textContent = text;
  message.classList.toggle('error', isError);
}
