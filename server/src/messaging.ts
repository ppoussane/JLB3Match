/**
 * Sending sign-in codes: by email over SMTP (nodemailer) and by SMS through a provider. Until SMTP or an SMS
 * provider is set up (see .env.example), codes are written to the server's log instead, which is enough while
 * the games are admin-only. The SMS provider will be chosen later: add it to SMS_PROVIDERS below.
 */
import nodemailer from 'nodemailer';
import type { CodeChannel } from '@game/content/types';
import { ConfigError, type Config } from './config';
import { masked } from './contact';
import type { Logger } from './log';

export class MessagingError extends Error {}

export interface Messenger {
  /** Sends a sign-in code; throws MessagingError if it couldn't be sent. */
  sendCode(channel: CodeChannel, to: string, code: string, minutes: number): Promise<void>;
  /** Whether codes on this channel really go out (false: only to the server log). */
  delivers(channel: CodeChannel): boolean;
}

/** An SMS provider: sends `text` to a number like +989121234567. */
export type SmsSend = (to: string, text: string, code: string) => Promise<void>;

/**
 * SMS providers by SMS_PROVIDER name. Each gets the environment and returns a sender. 'log' writes the
 * message to the server log. Add the chosen vendor here (its keys come from the environment, e.g. SMS_API_KEY).
 */
export const SMS_PROVIDERS: Record<string, ((env: NodeJS.ProcessEnv, log: Logger) => SmsSend) | undefined> = {
  log: (_env, log) => async (to, text) => log.info(`SMS to ${to} (not sent: no SMS provider yet): ${text}`),
};

const SITE = 'Road Atlas & Matchday';

export const codeText = (code: string, minutes: number): { subject: string; text: string; sms: string } => ({
  subject: `${code} is your sign-in code`,
  text:
    `Your sign-in code for ${SITE} is ${code}\n` +
    `It works for ${minutes} minutes. If you didn't ask for it, ignore this email.\n\n` +
    `کد ورود شما: ${code}\nاین کد تا ${minutes} دقیقه معتبر است. اگر شما درخواست نکرده‌اید، این ایمیل را نادیده بگیرید.`,
  sms: `${SITE}: ${code}\nکد ورود: ${code}`,
});

export function createMessenger(config: Config, log: Logger, env: NodeJS.ProcessEnv = process.env): Messenger {
  const mail = config.mail;
  const transport = mail
    ? nodemailer.createTransport({
        host: mail.host,
        port: mail.port,
        secure: mail.secure,
        auth: mail.user ? { user: mail.user, pass: mail.pass ?? '' } : undefined,
        connectionTimeout: 10_000,
        greetingTimeout: 10_000,
        socketTimeout: 15_000,
      })
    : null;
  const smsFactory = SMS_PROVIDERS[config.smsProvider];
  // A misspelt name mustn't quietly log codes while players are told they were texted.
  if (!smsFactory) throw new ConfigError(`SMS_PROVIDER "${config.smsProvider}" is unknown: use one of ${Object.keys(SMS_PROVIDERS).join(', ')}.`);
  const sms = smsFactory(env, log);

  return {
    delivers: (channel) => (channel === 'email' ? transport !== null : config.smsProvider !== 'log'),
    async sendCode(channel, to, code, minutes) {
      const msg = codeText(code, minutes);
      if (channel === 'sms') {
        try {
          await sms(to, msg.sms, code);
        } catch (e) {
          log.error(`Couldn't send an SMS to ${masked(to)}`, e);
          throw new MessagingError("Couldn't send the text message. Try again in a moment.");
        }
        return;
      }
      if (!transport || !mail) {
        log.info(`Email to ${to} (not sent: SMTP isn't set up): ${msg.subject}`);
        return;
      }
      try {
        await transport.sendMail({ from: mail.from, to, subject: msg.subject, text: msg.text });
      } catch (e) {
        log.error(`Couldn't send an email to ${masked(to)}`, e);
        throw new MessagingError("Couldn't send the email. Try again in a moment.");
      }
    },
  };
}
