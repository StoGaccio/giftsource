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
 * Le informazioni suggerite (compaiono nel menù del campo "Informazione")
 * con la loro traduzione inglese: se ne scegli una, la traduzione
 * dell'etichetta è già fatta. Puoi aggiungerne o toglierne liberamente.
 */
export const INFO_SUGGESTIONS = {
  'Taglia maglietta': 'T-shirt size',
  'Taglia felpa': 'Hoodie size',
  'Taglia pantaloni': 'Trouser size',
  'Numero di scarpe': 'Shoe size',
  'Misura anello': 'Ring size',
  'Colori preferiti': 'Favourite colours',
  'Colori da evitare': 'Colours to avoid',
  'Allergie o intolleranze': 'Allergies or intolerances',
  'Hobby e passioni': 'Hobbies and interests',
  'Libri e fumetti preferiti': 'Favourite books and comics',
  'Musica preferita': 'Favourite music',
  'Cose che ho già': 'Things I already have',
  'Cose da evitare': 'Things to avoid',
};

const infoRows = document.getElementById('info-rows');
const infoForm = document.getElementById('info-form');
const infoMessage = document.getElementById('info-message');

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
  if (data.siteInfo.length === 0) {
    infoRows.innerHTML = '<p class="muted">Ancora nessuna informazione: aggiungine una qui sotto.</p>';
    return;
  }

  // Una riga modificabile per ogni informazione, con i pulsanti per spostarla
  infoRows.innerHTML = data.siteInfo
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
    label_en: INFO_SUGGESTIONS[label] ?? null, // traduzione già pronta per le voci suggerite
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
    if (label !== row.label) changes.label_en = INFO_SUGGESTIONS[label] ?? null;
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
