/**
 * "Continue with Google". The games open Google's sign-in popup (Google Identity Services' code client) and send
 * the server the code it gives them; the server exchanges that code with Google for the account's ID token.
 *
 * The token isn't checked against Google's signing keys: Google refuses to serve them to this server (from Iran,
 * www.googleapis.com/oauth2/v3/certs answers 403), while its token endpoint answers. A token that comes straight
 * from the token endpoint over TLS needs no signature check (OpenID Connect Core 1.0, 3.1.3.7); its other
 * claims are checked below.
 */
import type { GoogleConfig } from './config';
import { normalizeEmail } from './contact';
import { HttpError } from './errors';
import type { Logger } from './log';

export const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const ISSUERS: readonly unknown[] = ['https://accounts.google.com', 'accounts.google.com'];

/** A Google account: its id, which never changes, and its verified email address in lower case. */
export interface GoogleIdentity {
  sub: string;
  email: string;
}

export interface GoogleAuth {
  /** The OAuth client id, which the games need to open the popup. */
  readonly clientId: string;
  /** The Google account a popup's code is for. Throws an HttpError with a message for the player. */
  exchange(code: string): Promise<GoogleIdentity>;
}

const rejected = () => new HttpError(401, 'google_rejected', "Google didn't confirm the sign-in. Try again.");
const unreachable = () => new HttpError(502, 'google_unreachable', "Couldn't reach Google. Try again in a moment.");

/** An ID token's claims (its middle part), not yet checked. */
function claimsOf(idToken: string): Record<string, unknown> | null {
  const parts = idToken.split('.');
  if (parts.length !== 3) return null;
  try {
    const claims: unknown = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
    return claims && typeof claims === 'object' && !Array.isArray(claims) ? (claims as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** The account in an ID token from Google's token endpoint, once it's clear the token was made for this client and still works. */
export function identityFrom(idToken: string, clientId: string, now: Date): GoogleIdentity {
  const c = claimsOf(idToken);
  if (!c || !ISSUERS.includes(c.iss) || c.aud !== clientId || typeof c.exp !== 'number' || c.exp * 1000 <= now.getTime()) throw rejected();
  // Google's ids are digits (21 of them today); the database keeps up to 64 ASCII characters.
  if (typeof c.sub !== 'string' || !/^[\w-]{1,64}$/.test(c.sub)) throw rejected();
  const email = normalizeEmail(c.email);
  if (!email || (c.email_verified !== true && c.email_verified !== 'true')) throw new HttpError(403, 'google_unverified', 'Your Google account has no verified email address.');
  return { sub: c.sub, email };
}

export function createGoogleAuth(config: GoogleConfig, log: Logger, now: () => Date, fetchFn: typeof fetch = fetch): GoogleAuth {
  return {
    clientId: config.clientId,
    async exchange(code) {
      let res: Response;
      try {
        res = await fetchFn(GOOGLE_TOKEN_URL, {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
          body: new URLSearchParams({
            code,
            client_id: config.clientId,
            client_secret: config.clientSecret,
            // The code came from a popup on the games' page, not from a redirect back to the server.
            redirect_uri: 'postmessage',
            grant_type: 'authorization_code',
          }),
          signal: AbortSignal.timeout(10_000),
        });
      } catch (e) {
        log.error("Couldn't reach Google's token endpoint", e);
        throw unreachable();
      }
      const data = (await res.json().catch(() => null)) as { id_token?: unknown; error?: unknown; error_description?: unknown } | null;
      if (!res.ok || typeof data?.id_token !== 'string') {
        const why = [res.status, data?.error, data?.error_description].filter((s) => typeof s === 'string' || typeof s === 'number').join(' ');
        // invalid_grant: the code was used already, or is too old. Anything else points at the setup (the
        // client id and secret, the page's origin in Google's console), or at Google turning this server away.
        if (data?.error === 'invalid_grant') log.warn(`Google turned down a sign-in code: ${why}`);
        else log.error(`Google's token endpoint answered ${why}`);
        throw res.status >= 500 || !data ? unreachable() : rejected();
      }
      return identityFrom(data.id_token, config.clientId, now());
    },
  };
}
