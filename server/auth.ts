import type { Request } from "express";

/**
 * CONNECT THIS TO TEVENSA SOLVE'S SIGN-IN.
 *
 * Read the session or token the main app already uses, verify it on the server, and
 * return that user's id. Return null when the request isn't signed in. Never take the
 * user id from the request body or a plain header: anyone could type someone else's.
 *
 * Until then there is a single local user, and the server refuses to run in production.
 */
export const AUTH_CONNECTED = false;

export async function authenticate(_req: Request): Promise<string | null> {
  return "local-dev-user";
}
