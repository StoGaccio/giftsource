// =====================================================================
//  PANNELLO ADMIN – CONVERTITORE DI TAGLIE
//  Un aiuto per tradurre le taglie di "Buono a sapersi" (es. il numero
//  di scarpe): si apre e si chiude nella sezione "Da tradurre".
//  Scegli cosa (es. scarpe uomo), il sistema (es. EU) e la taglia:
//  compaiono la taglia negli altri sistemi e il testo inglese da copiare.
//
//  Le misure sono INDICATIVE: cambiano un po' da marca a marca.
//  Per modificare una tabella basta cambiare le righe qui sotto:
//  la prima riga di ogni tabella è l'intestazione (i sistemi).
// =====================================================================

import { escapeHtml } from './utils.js';

const SIZE_TABLES = [
  {
    title: 'Scarpe uomo',
    rows: [
      ['EU', 'UK', 'US'],
      ['39', '6', '6.5'],
      ['40', '6.5', '7'],
      ['41', '7', '8'],
      ['42', '8', '8.5'],
      ['43', '9', '9.5'],
      ['44', '9.5', '10.5'],
      ['45', '10.5', '11.5'],
      ['46', '11', '12'],
    ],
  },
  {
    title: 'Scarpe donna',
    rows: [
      ['EU', 'UK', 'US'],
      ['35', '2.5', '5'],
      ['36', '3.5', '6'],
      ['37', '4', '6.5'],
      ['38', '5', '7.5'],
      ['39', '6', '8.5'],
      ['40', '6.5', '9'],
      ['41', '7.5', '10'],
    ],
  },
  {
    title: 'Abbigliamento uomo (giacche, camicie)',
    rows: [
      ['IT', 'Lettera', 'UK / US'],
      ['44', 'XS', '34'],
      ['46', 'S', '36'],
      ['48', 'M', '38'],
      ['50', 'L', '40'],
      ['52', 'XL', '42'],
      ['54', 'XXL', '44'],
    ],
  },
  {
    title: 'Abbigliamento donna',
    rows: [
      ['IT', 'Lettera', 'UK', 'US'],
      ['38', 'XS', '6', '2'],
      ['40', 'S', '8', '4'],
      ['42', 'M', '10', '6'],
      ['44', 'L', '12', '8'],
      ['46', 'XL', '14', '10'],
      ['48', 'XXL', '16', '12'],
    ],
  },
  {
    title: 'Pantaloni uomo',
    rows: [
      ['IT', 'Vita (W)', 'Lettera'],
      ['44', 'W28', 'XS'],
      ['46', 'W30', 'S'],
      ['48', 'W32', 'M'],
      ['50', 'W34', 'L'],
      ['52', 'W36', 'XL'],
      ['54', 'W38', 'XXL'],
    ],
  },
  {
    title: 'Anelli',
    rows: [
      ['IT', 'UK', 'US'],
      ['9', 'J½', '5'],
      ['12', 'L½', '6'],
      ['14', 'N½', '7'],
      ['17', 'P½', '8'],
      ['19', 'R½', '9'],
      ['22', 'T½', '10'],
      ['25', 'V½', '11'],
    ],
  },
];

// Come si scrive ogni sistema nel testo inglese, es. "EU 43", "UK 9".
// "Lettera" e "Vita (W)" non hanno bisogno di sigla (es. "M", "W32").
const ENGLISH_PREFIX = {
  EU: 'EU ',
  UK: 'UK ',
  US: 'US ',
  IT: 'IT ',
  'UK / US': 'UK/US ',
  Lettera: '',
  'Vita (W)': '',
};

// Elementi della pagina
const kindSelect = document.getElementById('size-kind');
const systemSelect = document.getElementById('size-system');
const valueSelect = document.getElementById('size-value');
const resultBox = document.getElementById('size-result');
const englishBox = document.getElementById('size-english');
const copyButton = document.getElementById('size-copy');

/** Da chiamare una volta, all'apertura del pannello. */
export function initSizeConverter() {
  kindSelect.innerHTML = SIZE_TABLES.map((table, index) => `<option value="${index}">${escapeHtml(table.title)}</option>`).join('');
  kindSelect.addEventListener('change', fillSystems);
  systemSelect.addEventListener('change', () => fillValues());
  valueSelect.addEventListener('change', showResult);
  copyButton.addEventListener('click', copyEnglish);
  fillSystems();
}

/** La tabella scelta nel primo menu. */
const currentTable = () => SIZE_TABLES[Number(kindSelect.value)];

/** Secondo menu: i sistemi della tabella scelta (EU, UK, US…). */
function fillSystems() {
  const systems = currentTable().rows[0];
  systemSelect.innerHTML = systems.map((system, index) => `<option value="${index}">${escapeHtml(system)}</option>`).join('');
  fillValues(true);
}

/**
 * Terzo menu: le taglie nel sistema scelto. Cambiando sistema resta
 * selezionata la stessa riga (es. EU 43 -> UK 9); con una tabella
 * nuova si parte da una taglia a metà tabella.
 */
function fillValues(newTable = false) {
  const rows = currentTable().rows.slice(1);
  const column = Number(systemSelect.value);
  const keepRow = newTable ? Math.floor(rows.length / 2) : Math.max(0, valueSelect.selectedIndex);
  valueSelect.innerHTML = rows.map((row, index) => `<option value="${index}">${escapeHtml(row[column])}</option>`).join('');
  valueSelect.selectedIndex = Math.min(keepRow, rows.length - 1);
  showResult();
}

/** Mostra la taglia in tutti i sistemi e il testo inglese pronto. */
function showResult() {
  const table = currentTable();
  const systems = table.rows[0];
  const row = table.rows[1 + Number(valueSelect.value)];
  const column = Number(systemSelect.value);

  // Es. "EU 43 · UK 9 · US 9.5" (in grassetto quella scelta)
  resultBox.innerHTML = systems
    .map((system, index) => {
      const text = `<span class="muted">${escapeHtml(system)}</span> ${escapeHtml(row[index])}`;
      return index === column ? `<strong>${text}</strong>` : text;
    })
    .join(' · ');

  // Testo inglese: prima quella scelta, poi le altre tra parentesi, es. "EU 43 (UK 9, US 9.5)"
  const label = (index) => `${ENGLISH_PREFIX[systems[index]] ?? `${systems[index]} `}${row[index]}`;
  const others = systems.map((_, index) => index).filter((index) => index !== column).map(label);
  englishBox.textContent = `${label(column)} (${others.join(', ')})`;
  copyButton.textContent = 'Copia';
}

/** Copia il testo inglese, da incollare nel campo della traduzione. */
async function copyEnglish() {
  try {
    await navigator.clipboard.writeText(englishBox.textContent);
    copyButton.textContent = 'Copiato!';
    setTimeout(() => (copyButton.textContent = 'Copia'), 2000);
  } catch {
    // Il browser non permette di copiare: si mostra il testo da copiare a mano
    prompt('Copia questo testo:', englishBox.textContent);
  }
}
