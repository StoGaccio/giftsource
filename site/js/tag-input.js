// =====================================================================
//  CAMPO TAG CON MENÙ A TENDINA E SUGGERIMENTI
//  Da usare su un normale <input> dove i tag sono separati da virgola.
//   - Menù a tendina con i tag già usati: si filtra mentre scrivi,
//     si sceglie con il mouse o con le frecce + Invio.
//   - Se scrivi un tag che non esiste ma somiglia a uno esistente
//     (es. "libir" invece di "libri"), propone la correzione.
//   - Maiuscole e minuscole non contano: "Libri" diventa "libri"
//     (vedi normalizeTag in utils.js), quindi non nascono doppioni.
//
//  Uso:  attachTagInput(inputElement, () => elencoDeiTagEsistenti)
// =====================================================================

import { editDistance, escapeHtml, normalizeTag } from './utils.js';

// Quante voci al massimo nel menù (le altre si vedono scrivendo qualche lettera)
const MAX_OPTIONS = 12;

/**
 * Collega il menù e i suggerimenti a un campo.
 * `getTags` è una funzione che restituisce i tag esistenti (es. ['libri', 'casa']):
 * così il menù usa sempre l'elenco aggiornato.
 */
export function attachTagInput(input, getTags) {
  // Il menù va posizionato sotto il campo: mettiamo il campo in un contenitore
  const wrapper = document.createElement('div');
  wrapper.className = 'tag-input';
  input.replaceWith(wrapper);
  wrapper.appendChild(input);

  const menu = document.createElement('ul');
  menu.className = 'tag-menu';
  menu.hidden = true;
  wrapper.appendChild(menu);

  // Sotto il campo: i suggerimenti di correzione e i tag nuovi
  const advice = document.createElement('div');
  advice.className = 'tag-advice';
  wrapper.appendChild(advice);

  let options = []; // i tag mostrati ora nel menù
  let highlighted = -1; // la voce evidenziata con le frecce

  // --- Le parti del testo: tag già scritti e tag che si sta scrivendo ---
  function parts() {
    const pieces = input.value.split(',');
    const current = normalizeTag(pieces.pop()); // dopo l'ultima virgola
    const done = pieces.map(normalizeTag).filter(Boolean);
    return { done, current };
  }

  // --- Menù a tendina ---
  function updateMenu() {
    const { done, current } = parts();
    const available = getTags().filter((tag) => !done.includes(tag));
    // Prima i tag che iniziano con le lettere scritte, poi quelli che le contengono
    const starts = available.filter((tag) => tag.startsWith(current));
    const contains = available.filter((tag) => !tag.startsWith(current) && tag.includes(current));
    options = [...starts, ...contains].slice(0, MAX_OPTIONS);
    // Se il tag scritto c'è già esattamente, il menù non serve
    if (options.length === 1 && options[0] === current) options = [];

    highlighted = -1;
    menu.innerHTML = options.map((tag, index) => `<li data-index="${index}">${escapeHtml(tag)}</li>`).join('');
    menu.hidden = options.length === 0 || document.activeElement !== input;
  }

  function highlight(index) {
    highlighted = index;
    menu.querySelectorAll('li').forEach((li, i) => li.classList.toggle('active', i === index));
    menu.querySelector('li.active')?.scrollIntoView({ block: 'nearest' });
  }

  /** Sostituisce il tag che si sta scrivendo con quello scelto. */
  function choose(tag) {
    const { done } = parts();
    input.value = [...done, tag].join(', ') + ', ';
    input.focus();
    updateMenu();
    updateAdvice();
  }

  // --- Suggerimenti di correzione ---
  function updateAdvice() {
    const existing = getTags();
    const { done, current } = parts();
    // Il tag che si sta scrivendo conta solo se il campo non ha il cursore
    const written = document.activeElement === input ? done : [...done, current].filter(Boolean);

    const lines = [];
    const brandNew = [];
    for (const tag of written) {
      if (existing.includes(tag)) continue;
      const similar = closestTag(tag, existing);
      if (similar) {
        lines.push(
          `«${escapeHtml(tag)}» non esiste: forse intendevi
           <button type="button" class="link-button" data-replace="${escapeHtml(tag)}" data-with="${escapeHtml(similar)}">«${escapeHtml(similar)}»</button>?`,
        );
      } else {
        brandNew.push(tag);
      }
    }
    if (brandNew.length > 0) {
      lines.push(`<span class="muted">Tag nuov${brandNew.length === 1 ? 'o' : 'i'}: ${brandNew.map(escapeHtml).join(', ')}</span>`);
    }
    advice.innerHTML = lines.map((line) => `<div>${line}</div>`).join('');
  }

  // --- Eventi ---
  input.addEventListener('focus', updateMenu);
  input.addEventListener('input', () => {
    updateMenu();
    updateAdvice();
  });
  input.addEventListener('blur', () => {
    // Piccola attesa: il clic su una voce del menù deve arrivare prima
    setTimeout(() => {
      menu.hidden = true;
      updateAdvice();
    }, 150);
  });

  input.addEventListener('keydown', (event) => {
    if (menu.hidden) return;
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      highlight(Math.min(highlighted + 1, options.length - 1));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      highlight(Math.max(highlighted - 1, 0));
    } else if (event.key === 'Enter' && highlighted >= 0) {
      event.preventDefault(); // non inviare il modulo: scegli la voce
      choose(options[highlighted]);
    } else if (event.key === 'Escape') {
      menu.hidden = true;
    }
  });

  // mousedown (e non click): arriva prima che il campo perda il cursore
  menu.addEventListener('mousedown', (event) => {
    const item = event.target.closest('li[data-index]');
    if (!item) return;
    event.preventDefault();
    choose(options[Number(item.dataset.index)]);
  });

  // Clic su una correzione proposta: sostituisce il tag sbagliato
  advice.addEventListener('click', (event) => {
    const button = event.target.closest('button[data-replace]');
    if (!button) return;
    const tags = input.value.split(',').map(normalizeTag).filter(Boolean);
    const fixed = tags.map((tag) => (tag === button.dataset.replace ? button.dataset.with : tag));
    input.value = [...new Set(fixed)].join(', ');
    updateAdvice();
  });

  // Quando il modulo viene svuotato (reset), puliamo anche i suggerimenti
  input.form?.addEventListener('reset', () => setTimeout(updateAdvice, 0));

  return { refresh: updateAdvice };
}

/**
 * Il tag esistente più simile a quello scritto, se la differenza è piccola
 * (1 lettera per le parole corte, 2 per quelle più lunghe), altrimenti null.
 * Considera anche il plurale/singolare (es. "libro" -> "libri").
 */
export function closestTag(tag, existing) {
  const maxDistance = tag.length <= 5 ? 1 : 2;
  let best = null;
  let bestDistance = Infinity;
  for (const candidate of existing) {
    const distance = editDistance(tag, candidate);
    if (distance < bestDistance) {
      best = candidate;
      bestDistance = distance;
    }
  }
  return bestDistance <= maxDistance ? best : null;
}
