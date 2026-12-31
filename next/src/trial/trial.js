// The trial build: the same game without accounts, to try it out before it goes live. Owner: lead.
// tools/bundle.mjs replaces these two constants, and the account module with ./account.js, so a trial never talks to the account server.
//   trial 'file': one HTML file opened from disk; rooms work, by code      trial 'page': inside a sandboxed page, where the browser allows no peer connections
export const TRIAL = false;
export const ROOMS = true;
