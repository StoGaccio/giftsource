// =====================================================================
//  PANNELLO ADMIN – LOGIN
//   - accesso con email e password
//   - pulsante con l'occhio per vedere la password mentre la scrivi
//   - casella "Resta connesso" (vedi supabase.js)
//   - recupero della password: Supabase manda un'email con un link;
//     il link riapre questa pagina, dove si sceglie la nuova password
//
//  Perché il link dell'email funzioni, in Supabase l'indirizzo di questa
//  pagina deve essere tra quelli permessi: Authentication > URL
//  Configuration > Redirect URLs (vedi le istruzioni che ti ho dato).
// =====================================================================

import { getRememberMe, setRememberMe, supabase } from './supabase.js';

// Elementi della pagina
const loginTitle = document.getElementById('login-title');
const loginForm = document.getElementById('login-form');
const loginError = document.getElementById('login-error');
const rememberMe = document.getElementById('remember-me');
const forgotForm = document.getElementById('forgot-form');
const forgotMessage = document.getElementById('forgot-message');
const newPasswordForm = document.getElementById('new-password-form');
const newPasswordError = document.getElementById('new-password-error');

// Le tre parti del login: titolo e modulo di ognuna
const PARTS = {
  login: { title: 'Accedi', form: loginForm },
  forgot: { title: 'Password dimenticata', form: forgotForm },
  'new-password': { title: 'Nuova password', form: newPasswordForm },
};

// Icone dell'occhio (aperto = mostra, sbarrato = nascondi)
const EYE_ICON =
  '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>';
const EYE_OFF_ICON =
  '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 3l18 18"/><path d="M10.6 5.1A10.9 10.9 0 0 1 12 5c6.5 0 10 7 10 7a17.6 17.6 0 0 1-3.2 4.2M6.6 6.6C3.9 8.4 2 12 2 12s3.5 7 10 7c1.8 0 3.4-.5 4.8-1.3"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/></svg>';

// ---------------------------------------------------------------------
// Siamo arrivati qui dal link dell'email per la nuova password?
// Il link contiene "type=recovery" (Supabase poi lo toglie dall'indirizzo,
// e ce lo dice anche con l'evento PASSWORD_RECOVERY, qui sotto).
// ---------------------------------------------------------------------
const linkParams = new URLSearchParams(location.hash.slice(1));
let recovering = linkParams.get('type') === 'recovery';

supabase.auth.onAuthStateChange((event) => {
  if (event === 'PASSWORD_RECOVERY') recovering = true;
});

/** true finché non hai scelto la nuova password (admin.js mostra il modulo invece del pannello). */
export function isRecovering() {
  return recovering;
}

// Link scaduto o già usato: Supabase rimanda qui con un errore nell'indirizzo
if (linkParams.get('error_code')) {
  loginError.textContent = 'Il link per la nuova password è scaduto o è già stato usato: chiedine uno nuovo con "Password dimenticata?".';
  history.replaceState(null, '', location.pathname); // toglie l'errore dall'indirizzo
}

/** Mostra una delle tre parti del login: 'login', 'forgot' o 'new-password'. */
export function showLoginPart(name) {
  for (const [partName, part] of Object.entries(PARTS)) part.form.hidden = partName !== name;
  loginTitle.textContent = PARTS[name].title;
  hideAllPasswords();
}

// ---------------------------------------------------------------------
// Occhio: mostra / nasconde la password
// ---------------------------------------------------------------------
for (const button of document.querySelectorAll('.password-toggle')) {
  button.innerHTML = EYE_ICON;
  button.addEventListener('click', () => {
    const input = button.previousElementSibling; // il campo della password accanto al pulsante
    setPasswordVisible(button, input.type === 'password');
    input.focus();
  });
}

function setPasswordVisible(button, visible) {
  button.previousElementSibling.type = visible ? 'text' : 'password';
  button.innerHTML = visible ? EYE_OFF_ICON : EYE_ICON;
  button.setAttribute('aria-pressed', String(visible));
  button.setAttribute('aria-label', visible ? 'Nascondi la password' : 'Mostra la password');
}

/** Rimette tutte le password come puntini (es. dopo il login). */
function hideAllPasswords() {
  for (const button of document.querySelectorAll('.password-toggle')) setPasswordVisible(button, false);
}

// ---------------------------------------------------------------------
// Accesso
// ---------------------------------------------------------------------
rememberMe.checked = getRememberMe();

loginForm.addEventListener('submit', async (event) => {
  event.preventDefault(); // evita il ricaricamento della pagina
  loginError.textContent = '';

  // La scelta va salvata PRIMA del login: decide dove Supabase salva l'accesso
  setRememberMe(rememberMe.checked);

  const formData = new FormData(loginForm);
  const { error } = await supabase.auth.signInWithPassword({
    email: formData.get('email'),
    password: formData.get('password'),
  });

  if (error) {
    loginError.textContent = 'Email o password non corretti.';
  } else {
    loginForm.reset();
    rememberMe.checked = getRememberMe(); // reset() toglierebbe la spunta
    hideAllPasswords();
  }
});

// ---------------------------------------------------------------------
// Password dimenticata: Supabase manda un'email con un link
// ---------------------------------------------------------------------
document.getElementById('forgot-button').addEventListener('click', () => {
  // L'email già scritta nell'accesso si copia nel modulo del recupero
  forgotForm.elements.email.value = loginForm.elements.email.value;
  forgotMessage.textContent = '';
  showLoginPart('forgot');
  forgotForm.elements.email.focus();
});

for (const button of document.querySelectorAll('.back-to-login')) {
  button.addEventListener('click', () => showLoginPart('login'));
}

forgotForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  showForgotMessage('Invio in corso…');

  const { error } = await supabase.auth.resetPasswordForEmail(forgotForm.elements.email.value.trim(), {
    // Il link dell'email riporta a questa stessa pagina
    redirectTo: location.origin + location.pathname,
  });

  if (error?.status === 429) {
    showForgotMessage('Troppe richieste in poco tempo: riprova tra qualche minuto.', true);
  } else if (error) {
    showForgotMessage(`Invio non riuscito: ${error.message}`, true);
  } else {
    // Per sicurezza non si dice se l'email esiste o no
    showForgotMessage("Fatto! Se l'email è quella dell'admin, tra poco riceverai il link (controlla anche lo spam).");
  }
});

function showForgotMessage(text, isError = false) {
  forgotMessage.textContent = text;
  forgotMessage.classList.toggle('error', isError);
}

// ---------------------------------------------------------------------
// Nuova password (dopo aver aperto il link dell'email)
// ---------------------------------------------------------------------
newPasswordForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  newPasswordError.textContent = '';

  const password = newPasswordForm.elements.password.value;
  if (password !== newPasswordForm.elements.again.value) {
    newPasswordError.textContent = 'Le due password non sono uguali.';
    return;
  }

  const { error } = await supabase.auth.updateUser({ password });
  if (error) {
    newPasswordError.textContent =
      error.code === 'same_password'
        ? 'La nuova password deve essere diversa da quella vecchia.'
        : error.code === 'weak_password'
          ? 'Password troppo debole: usane una più lunga, con numeri o simboli.'
          : `Password non salvata: ${error.message}`;
    return;
  }

  // Fatto: si ricarica la pagina pulita, e si entra nel pannello
  recovering = false;
  location.replace(location.pathname);
});
