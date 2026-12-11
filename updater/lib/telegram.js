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

/** Invia un messaggio. Il testo può contenere <b>, <i>, <a href="...">. */
export async function sendTelegramMessage(text) {
  const url = `https://api.telegram.org/bot${config.telegram.botToken}/sendMessage`;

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
