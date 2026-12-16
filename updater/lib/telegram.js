// =====================================================================
//  NOTIFICHE TELEGRAM
//  Invia un messaggio al tuo bot tramite l'API ufficiale di Telegram.
// =====================================================================

import { config } from './config.js';

/** Protegge il testo per il formato HTML di Telegram. */
export function escapeTelegramHtml(text) {
  return String(text ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

/**
 * Invia un messaggio. Il testo può contenere <b>, <i>, <a href="...">.
 * In cima viene aggiunto il nome dell'app (es. "🎁 Giftsource"), così se
 * lo stesso bot manda le notifiche di più app sai sempre da dove arrivano.
 */
export async function sendTelegramMessage(message) {
  const url = `https://api.telegram.org/bot${config.telegram.botToken}/sendMessage`;
  const text = `<b>${escapeTelegramHtml(config.appName)}</b>\n${message}`;

  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      chat_id: config.telegram.chatId,
      text,
      parse_mode: 'HTML',
    }),
  });

  if (!response.ok) {
    throw new Error(`Telegram: invio fallito (${response.status}) ${await response.text()}`);
  }
}
