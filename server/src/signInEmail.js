// The email somebody signs in with.

const ORANGE = '#cc450e';

/** `url` signs in when opened; `code` does the same when typed into the app that asked. */
export function signInEmail({ to, url, code }) {
  const digits = `${code.slice(0, 3)} ${code.slice(3)}`;
  return {
    to,
    subject: `${digits} is your Poke Fire sign-in code`,
    text: [`Your Poke Fire sign-in code is ${digits}`, '', 'Or open this link to sign in:', url, '', 'Both work once, for 15 minutes. If you didn’t ask for this, you can ignore it.'].join('\n'),
    html: `<!doctype html>
<html lang="en">
  <head><meta charset="utf-8" /><meta name="viewport" content="width=device-width, initial-scale=1" /><meta name="color-scheme" content="light" /></head>
  <body style="margin:0;padding:0;background:#f5f6f8;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;color:#14161a">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f5f6f8"><tr><td align="center" style="padding:32px 16px">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:440px;background:#ffffff;border-radius:16px"><tr><td style="padding:32px">
        <p style="margin:0 0 24px;font-size:18px;font-weight:700">🔥 Poke Fire</p>
        <h1 style="margin:0 0 8px;font-size:24px;line-height:30px">Sign in</h1>
        <p style="margin:0 0 24px;font-size:16px;line-height:24px;color:#565c67">Tap the button, or type the code into the app.</p>
        <a href="${url}" style="display:block;padding:14px 20px;border-radius:12px;background:${ORANGE};color:#ffffff;font-size:16px;font-weight:600;text-align:center;text-decoration:none">Sign in to Poke Fire</a>
        <p style="margin:24px 0 0;padding:16px;border-radius:12px;background:#f5f6f8;font-size:30px;line-height:36px;font-weight:700;letter-spacing:4px;text-align:center">${digits}</p>
        <p style="margin:24px 0 0;font-size:14px;line-height:20px;color:#565c67">Both work once, for 15 minutes. If you didn’t ask for this, you can ignore it.</p>
      </td></tr></table>
    </td></tr></table>
  </body>
</html>`,
  };
}
