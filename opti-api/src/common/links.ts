import { env } from '../config/env.js';

/**
 * Address of the sign-in of one school (decision of 05/12/2026): the web app shows the name of
 * the school and signs in to it directly. The code is in lower case, the shape of the path.
 */
export const schoolSignInUrl = (code: string): string =>
  `${env().WEB_APP_URL}/ecole/${encodeURIComponent(code)}`;
