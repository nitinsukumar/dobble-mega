import { createRemoteJWKSet, jwtVerify } from 'jose';

/** Who Google says signed in. */
export interface GoogleId {
  sub: string;
  email: string;
  name: string;
  givenName: string;
}

export type GoogleVerifier = (credential: string) => Promise<GoogleId | null>;

/**
 * Checks a Google Identity Services ID token: Google's signature, issued for
 * this site's client id, not expired, and a verified email.
 */
export function googleVerifier(clientId: string): GoogleVerifier {
  const keys = createRemoteJWKSet(new URL('https://www.googleapis.com/oauth2/v3/certs'));
  return async (credential) => {
    try {
      const { payload } = await jwtVerify(credential, keys, {
        issuer: ['https://accounts.google.com', 'accounts.google.com'],
        audience: clientId,
      });
      if (payload.email_verified !== true || typeof payload.email !== 'string' || typeof payload.sub !== 'string') return null;
      const name = typeof payload.name === 'string' ? payload.name : payload.email.split('@')[0];
      const givenName = typeof payload.given_name === 'string' ? payload.given_name : name.split(' ')[0];
      return { sub: payload.sub, email: payload.email, name, givenName };
    } catch {
      return null;
    }
  };
}
