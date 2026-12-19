export type Mail = { to: string; subject: string; text: string; html: string };
export type Mailer = { send(mail: Mail): Promise<void> };

/** Sends through Resend's API (https://resend.com/docs/api-reference/emails/send-email). Throws when it didn't go out. */
export function createResendMailer(apiKey: string, from: string): Mailer {
  return {
    async send(mail) {
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { authorization: `Bearer ${apiKey}`, 'content-type': 'application/json' },
        body: JSON.stringify({ from, ...mail, to: [mail.to] }),
        signal: AbortSignal.timeout(10_000),
      });
      if (!res.ok) throw new Error(`Resend answered ${res.status}: ${(await res.text()).slice(0, 300)}`);
    },
  };
}

/** Without a key nothing can be sent. */
export const noMailer: Mailer = {
  async send() {
    throw new Error('RESEND_API_KEY is not set');
  },
};

/** Keeps the emails instead of sending them (tests). */
export class MemoryMailer implements Mailer {
  sent: Mail[] = [];
  async send(mail: Mail) {
    this.sent.push(mail);
  }
}

// Only our own words, a username ([a-z0-9_.]) and digits go in here, so there's nothing to escape.
const layout = (title: string, lines: string[], code?: string) => `<!doctype html>
<html lang="en"><body style="margin:0;padding:32px 16px;background:#FFF7F8;font-family:system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;color:#3A1F2A">
<div style="max-width:420px;margin:0 auto;background:#FFFFFF;border-radius:24px;padding:32px 28px;text-align:center">
<div style="font-size:34px;line-height:1;color:#E8456B">&#9829;</div>
<h1 style="font-size:21px;margin:14px 0 6px">${title}</h1>
${lines.map((l) => `<p style="font-size:15px;line-height:1.5;margin:8px 0;color:#8C6B77">${l}</p>`).join('\n')}
${code ? `<p style="font-size:34px;font-weight:800;letter-spacing:8px;margin:22px 0 10px;padding:16px 0 16px 8px;background:#FFE4EA;border-radius:16px;color:#C7304F">${code}</p>` : ''}
</div></body></html>`;

export function codeMail(to: string, purpose: 'verify' | 'reset', username: string, code: string): Mail {
  const title = purpose === 'verify' ? 'Confirm your email' : 'Reset your password';
  const lines =
    purpose === 'verify'
      ? [`Type this code in Lockheart to add this email to @${username}.`]
      : [`Type this code in Lockheart to choose a new password for @${username}.`];
  const end = 'It works for 15 minutes. If this wasn’t you, you can ignore this email.';
  return {
    to,
    subject: `${code} is your Lockheart code`,
    text: `${title}\n\n${lines[0]}\n\n${code}\n\n${end}`,
    html: layout(title, [...lines, end], code),
  };
}

/** To the old address, in case it wasn't you. */
export function emailChangedMail(to: string, username: string): Mail {
  const line = `This email was taken off the Lockheart account @${username}. If that wasn’t you, change your password in the app.`;
  return { to, subject: 'Your Lockheart email was changed', text: line, html: layout('Your email was changed', [line]) };
}
