// Reading what's typed when signing in.

const CODE_LASTS = 15 * 60_000;

/** Whether an emailed code may still work. `login` is { request, email, at }, as saved when it was sent. */
export const stillWaiting = (login, now = Date.now()) => Boolean(login) && now - login.at < CODE_LASTS;

/** The digits of a code, however it was typed or pasted. */
export const codeDigits = (text) => text.replace(/\D/g, '').slice(0, 6);

/** A username as it's typed: what can't be in one is left out. */
export const tidyUsername = (text) => text.toLowerCase().replace(/[\s-]+/g, '_').replace(/[^a-z0-9_]/g, '').slice(0, 20);

/** "ash_k", or failing that their email address. */
export const whoIs = (user) => user.username ?? user.email;
