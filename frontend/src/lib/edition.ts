/**
 * One codebase, three editions, chosen when building:
 * - the PC version (default): a Python server on the same computer;
 * - `--mode browser`: no server, interviews saved in this browser. Used to test the engine;
 * - `--mode online`: the public site. No server, Google sign-in, interviews saved in the person's account.
 */
export const ONLINE = import.meta.env.MODE === 'online'
export const SERVERLESS = ONLINE || import.meta.env.MODE === 'browser'

/** Where a person's interviews are, for sentences such as "removed from …". */
export const PLACE = ONLINE ? 'your account' : SERVERLESS ? 'this browser' : 'this computer'
