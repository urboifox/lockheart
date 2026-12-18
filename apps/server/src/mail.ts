import nodemailer from 'nodemailer';
import type { Env } from './env';

export type Mail = { to: string; subject: string; text: string; html?: string };

export interface Mailer {
  send(mail: Mail): Promise<void>;
}

export function createSmtpMailer(env: Env): Mailer {
  const transport = nodemailer.createTransport({
    host: env.SMTP_HOST,
    port: env.SMTP_PORT,
    secure: env.SMTP_SECURE,
    auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASS ?? '' } : undefined,
  });
  return {
    async send(mail) {
      await transport.sendMail({ from: env.MAIL_FROM, ...mail });
    },
  };
}

export function resetCodeEmail(code: string): Omit<Mail, 'to'> {
  return {
    subject: `Your Lockheart reset code: ${code}`,
    text:
      `Your Lockheart password reset code is ${code}\n\n` +
      `It expires in 15 minutes. If you didn't ask for this, you can ignore this email.`,
    html:
      `<div style="font-family:sans-serif;font-size:16px">` +
      `<p>Your Lockheart password reset code is</p>` +
      `<p style="font-size:32px;font-weight:bold;letter-spacing:6px">${code}</p>` +
      `<p>It expires in 15 minutes. If you didn't ask for this, you can ignore this email.</p></div>`,
  };
}
