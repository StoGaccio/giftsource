// =====================================================================
//  PANNELLO ADMIN – "BUONO A SAPERSI"
//  Le informazioni generali mostrate in cima alla lista pubblica
//  (taglie, colori preferiti…). Tabella "site_info" del database.
//  Le traduzioni inglesi si inseriscono nella sezione "Da tradurre".
// =====================================================================

import { data, loadData, onDataChange } from './admin-data.js';
import { supabase } from './supabase.js';
import { escapeHtml } from './utils.js';

/**
 * I campi pronti da compilare (e i suggerimenti del campo "Informazione"):
 * per ognuno la traduzione inglese dell'etichetta e un esempio di valore.
 * Se ne usi uno, la traduzione dell'etichetta è già fatta.
 * Puoi aggiungerne, toglierne o cambiarne l'ordine liberamente.
 */
export const INFO_SUGGESTIONS = {
  'Taglia maglietta': { en: 'T-shirt size', example: 'M' },
  'Taglia felpa': { en: 'Hoodie size', example: 'L' },
  'Taglia giacca': { en: 'Jacket size', example: '50' },
  'Taglia pantaloni': { en: 'Trouser size', example: '46 (W32 L32)' },
  'Numero di scarpe': { en: 'Shoe size', example: '43' },
  'Misura anello': { en: 'Ring size', example: '18' },
  'Colori preferiti': { en: 'Favourite colours', example: 'Nero, verde scuro' },
  'Colori da evitare': { en: 'Colours to avoid', example: 'Giallo' },
  'Allergie o intolleranze': { en: 'Allergies or intolerances', example: 'Nichel, lattosio' },
  'Cibi preferiti': { en: 'Favourite food', example: 'Cioccolato fondente, sushi' },
  'Profumi preferiti': { en: 'Favourite scents', example: 'Legnosi, agrumi' },
  'Hobby e passioni': { en: 'Hobbies and interests', example: 'Giochi da tavolo, bici' },
  'Libri e fumetti preferiti': { en: 'Favourite books and comics', example: 'Fantasy, manga' },
  'Musica preferita': { en: 'Favourite music', example: 'Rock anni 70' },
  'Cose che ho già': { en: 'Things I already have', example: 'Nintendo Switch, Kindle' },
  'Cose da evitare': { en: 'Things to avoid', example: 'Soprammobili' },
};

/** La traduzione inglese di un'etichetta suggerita, o null. */
const englishLabel = (label) => INFO_SUGGESTIONS[label]?.en ?? null;

const infoRows = document.getElementById('info-rows');
const infoForm = document.getElementById('info-form');
const infoMessage = document.getElementById('info-message');
const infoPresets = document.getElementById('info-presets');
const savePresetsButton = document.getElementById('save-presets');

/** Da chiamare una volta, all'apertura del pannello. */
export function initInfo() {
  // Il menù dei suggerimenti del campo "Informazione"
  document.getElementById('info-suggestions').innerHTML = Object.keys(INFO_SUGGESTIONS)
    .map((label) => `<option value="${escapeHtml(label)}"></option>`)
    .join('');
  onDataChange(renderInfo);
}

function renderInfo() {
  if (data.missingTables.includes('site_info')) {
    infoRows.innerHTML = '<p class="error">La tabella site_info non esiste ancora: esegui l\'SQL dell\'ultimo aggiornamento in Supabase.</p>';
    return;
  }
  renderPresets();
  if (data.siteInfo.length === 0) {
    infoRows.innerHTML = '<p class="muted">Ancora nessuna informazione: compila i campi pronti qui sotto o aggiungine una tua.</p>';
    return;
  }

  // Una riga modificabile per ogni informazione, con i pulsanti per spostarla
  infoRows.innerHTML =
    '<h3>Informazioni inserite</h3>' +
    data.siteInfo
    .map(
      (row, index) => `
      <div class="info-row" data-id="${row.id}">
        <input type="text" name="label" value="${escapeHtml(row.label)}" list="info-suggestions" aria-label="Informazione">
        <input type="text" name="value" value="${escapeHtml(row.value)}" aria-label="Valore">
        <div class="info-row-actions">
          <button type="button" class="button button-secondary button-small" data-action="up" ${index === 0 ? 'disabled' : ''} title="Sposta su">↑</button>
          <button type="button" class="button button-secondary button-small" data-action="down" ${index === data.siteInfo.length - 1 ? 'disabled' : ''} title="Sposta giù">↓</button>
          <button type="button" class="button button-small" data-action="save">Salva</button>
          <button type="button" class="button button-small button-danger" data-action="delete">Elimina</button>
        </div>
      </div>`,
    )
    .join('');
}

// ---------------------------------------------------------------------
// Campi pronti da compilare
// ---------------------------------------------------------------------

/** Le etichette suggerite non ancora usate (senza badare a maiuscole e spazi). */
function unusedSuggestions() {
  const used = new Set(data.siteInfo.map((row) => row.label.trim().toLowerCase()));
  return Object.keys(INFO_SUGGESTIONS).filter((label) => !used.has(label.toLowerCase()));
}

/** Disegna i campi pronti, tenendo quello che avevi già scritto e non ancora salvato. */
function renderPresets() {
  const typed = presetValues();
  const labels = unusedSuggestions();
  savePresetsButton.hidden = labels.length === 0;

  if (labels.length === 0) {
    infoPresets.innerHTML = '<p class="muted">Hai già usato tutti i campi pronti.</p>';
    return;
  }
  infoPresets.innerHTML = labels
    .map(
      (label, index) => `
      <label class="info-preset" for="preset-${index}">
        <span>${escapeHtml(label)}</span>
        <input type="text" id="preset-${index}" data-label="${escapeHtml(label)}"
          value="${escapeHtml(typed.get(label) ?? '')}" placeholder="Es. ${escapeHtml(INFO_SUGGESTIONS[label].example)}">
      </label>`,
    )
    .join('');
}

/** I valori scritti nei campi pronti: Map etichetta -> valore (solo quelli non vuoti). */
function presetValues() {
  const values = new Map();
  for (const input of infoPresets.querySelectorAll('input[data-label]')) {
    if (input.value.trim()) values.set(input.dataset.label, input.value.trim());
  }
  return values;
}

// "Salva i campi compilati": aggiunge in fondo all'elenco quelli non vuoti
savePresetsButton.addEventListener('click', async () => {
  const values = presetValues();
  if (values.size === 0) return showMessage('Compila almeno un campo prima di salvare.', true);

  let position = Math.max(data.siteInfo.length, ...data.siteInfo.map((row) => row.position));
  const rows = [...values].map(([label, value]) => ({ label, value, position: ++position, label_en: englishLabel(label) }));

  const { error } = await supabase.from('site_info').insert(rows);
  if (error) return showMessage(`Errore: ${error.message}`, true);

  // Svuotiamo i campi salvati, così non vengono "ricordati" dal ridisegno
  for (const input of infoPresets.querySelectorAll('input[data-label]')) input.value = '';
  showMessage(rows.length === 1 ? 'Informazione aggiunta ✔' : `${rows.length} informazioni aggiunte ✔`);
  loadData();
});

// Aggiunta di una nuova informazione (in fondo all'elenco)
infoForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const label = infoForm.elements.label.value.trim();
  const value = infoForm.elements.value.value.trim();
  if (!label || !value) return;

  const lastPosition = Math.max(data.siteInfo.length, ...data.siteInfo.map((row) => row.position));
  const { error } = await supabase.from('site_info').insert({
    label,
    value,
    position: lastPosition + 1,
    label_en: englishLabel(label), // traduzione già pronta per le voci suggerite
  });
  if (error) return showMessage(`Errore: ${error.message}`, true);

  infoForm.reset();
  showMessage('Informazione aggiunta ✔');
  loadData();
});

// Pulsanti delle righe: un solo "ascoltatore" per tutti (event delegation)
infoRows.addEventListener('click', async (event) => {
  const button = event.target.closest('button[data-action]');
  if (!button) return;
  const rowElement = button.closest('.info-row');
  const row = data.siteInfo.find((r) => String(r.id) === rowElement.dataset.id);
  if (!row) return;

  let error = null;
  const action = button.dataset.action;

  if (action === 'save') {
    const label = rowElement.querySelector('[name="label"]').value.trim();
    const value = rowElement.querySelector('[name="value"]').value.trim();
    if (!label || !value) return showMessage('Informazione e valore non possono essere vuoti.', true);
    const changes = { label, value };
    // Testo cambiato: la vecchia traduzione non vale più (torna in "Da tradurre")
    if (label !== row.label) changes.label_en = englishLabel(label);
    if (value !== row.value) changes.value_en = null;
    ({ error } = await supabase.from('site_info').update(changes).eq('id', row.id));
    if (!error) showMessage('Informazione salvata ✔');
  }

  if (action === 'delete') {
    if (!confirm(`Eliminare "${row.label}"?`)) return;
    ({ error } = await supabase.from('site_info').delete().eq('id', row.id));
  }

  if (action === 'up' || action === 'down') {
    // Il nuovo ordine: la riga scambia il posto con quella sopra (o sotto)
    const order = [...data.siteInfo];
    const index = order.indexOf(row);
    const target = action === 'up' ? index - 1 : index + 1;
    if (target < 0 || target >= order.length) return;
    [order[index], order[target]] = [order[target], order[index]];

    // Rinumeriamo le posizioni 1, 2, 3… salvando solo le righe cambiate
    for (const [i, item] of order.entries()) {
      if (item.position === i + 1) continue;
      ({ error } = await supabase.from('site_info').update({ position: i + 1 }).eq('id', item.id));
      if (error) break;
    }
  }

  if (error) showMessage(`Errore: ${error.message}`, true);
  loadData();
});

function showMessage(text, isError = false) {
  infoMessage.textContent = text;
  infoMessage.classList.toggle('error', isError);
}
