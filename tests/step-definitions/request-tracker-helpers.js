'use strict';

// Shared helpers for the step files of this pack.
//
// Not a step file: it registers no step definitions and no hooks. It holds the plumbing the steps use and that
// another pack can require instead of copying: the wait budget, presence assertions with friendly errors, URL
// building, the users registry, signing in (the form, and a session put back), the site's REST2 API as the managing
// account (the test content a scenario makes and removes), and the tickets a scenario made, which go after it.
//
// Everything here builds on webship-js's own helpers (`gotoUrl`, `smartSettle`, `waitForPageLoad`, `friendly`) so the
// steps behave like the core webship-js steps.

const { gotoUrl, smartSettle, waitForPageLoad, friendly } = require('webship-js/tests/step-definitions/webship');

let playwright;
try { playwright = require('playwright'); } catch { playwright = require(require.resolve('playwright', { paths: [require.resolve('webship-js/package.json')] })); }

/**
 * The per-assertion wait budget: `minWaitTime.page` from cucumber.js, at least 10 seconds.
 *
 * @param {object} world
 * @returns {number}
 */
function budget(world) {
  return Math.max((world && world.minWaitTime && world.minWaitTime.page) || 0, 10000);
}

/**
 * Escape a literal string for use in a RegExp.
 *
 * @param {string} text
 * @returns {string}
 */
function escapeRegExp(text) {
  return String(text).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * A RegExp that matches the whole text (ignoring surrounding space and case).
 *
 * @param {string} text
 * @returns {RegExp}
 */
function exactly(text) {
  return new RegExp('^\\s*' + escapeRegExp(text) + '\\s*$', 'i');
}

/**
 * Collapse runs of white space and trim.
 *
 * @param {string} text
 * @returns {string}
 */
function tidy(text) {
  return String(text === null || text === undefined ? '' : text).replace(/\s+/g, ' ').trim();
}

/**
 * Run an action and rethrow its failure as a friendly error.
 *
 * @param {string} label
 * @param {string} target
 * @param {Function} fn
 * @param {string} hint
 */
async function actOrExplain(label, target, fn, hint) {
  try {
    return await fn();
  } catch (err) {
    if (err && err.stack === err.message && /Hint:/.test(err.message)) throw err;
    throw friendly({ action: label, target, cause: err, hint });
  }
}

/**
 * Wait until a locator has (or, with `notCase`, no longer has) a visible match, and fail with a friendly error
 * otherwise.
 *
 * @param {import('playwright').Locator} locator
 * @param {string|null|undefined} notCase
 * @param {{label: string, hint: string, timeout: number}} options
 */
async function assertPresence(locator, notCase, { label, hint, timeout }) {
  try {
    await locator.first().waitFor({ state: notCase ? 'hidden' : 'visible', timeout });
  } catch {
    throw friendly({
      message: notCase ? `Expected not to see ${label}, but it is still on the page.` : `Expected to see ${label}, but it did not appear within ${timeout} ms.`,
      hint,
    });
  }
}

/**
 * Poll a reader until its value satisfies a test, and return the last value read.
 *
 * @param {Function} read - async () => value
 * @param {Function} test - (value) => boolean
 * @param {number} timeout
 * @returns {Promise<{ok: boolean, value: *}>}
 */
async function waitForValue(read, test, timeout) {
  const deadline = Date.now() + timeout;
  let value;
  for (;;) {
    try { value = await read(); } catch { value = undefined; }
    if (value !== undefined && test(value)) return { ok: true, value };
    if (Date.now() >= deadline) return { ok: false, value };
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
}

/**
 * The site root without a trailing slash.
 *
 * @param {object} world
 * @returns {string}
 */
function siteRoot(world) {
  return String(world.launchUrl).replace(/\/+$/, '');
}

/**
 * Join the site root and a path with exactly one slash. Absolute URLs pass through.
 *
 * @param {object} world
 * @param {string} url
 * @returns {string}
 */
function siteUrl(world, url) {
  if (!url) return siteRoot(world);
  if (/^https?:\/\//i.test(url)) return url;
  return siteRoot(world) + '/' + String(url).replace(/^\/+/, '');
}

/**
 * Open a page of the site and wait for it to settle.
 *
 * @param {object} world
 * @param {string} url
 */
async function open(world, url) {
  await gotoUrl(world.page, siteUrl(world, url));
  await world.page.waitForSelector('body', { state: 'attached', timeout: budget(world) });
  await waitForPageLoad(world.page, (world.minWaitTime && world.minWaitTime.page) || 3000);
}

/**
 * The title of the page on screen ("RT Error", "#12: …").
 *
 * @param {object} world
 * @returns {Promise<string>}
 */
async function pageTitle(world) {
  return tidy(await world.page.title().catch(() => ''));
}

/**
 * A user of the `users` registry in cucumber.js: its user name, its password and the real name the site shows.
 *
 * @param {object} world
 * @param {string} handle
 * @returns {{username: string, password: string, name: string}}
 */
function resolveUser(world, handle) {
  const users = (world.parameters && world.parameters.users) || {};
  const entry = users[handle];
  if (!entry) {
    throw friendly({
      message: `The account "${handle}" is not in the users registry. Known accounts: ${Object.keys(users).join(', ') || '(none)'}.`,
      hint: `Add it to worldParameters.users in cucumber.js: users: { ${handle}: { username: '${handle}', password: process.env.REQUEST_TRACKER_${handle.toUpperCase()}_PASSWORD, name: '...' } }. The account itself is made once by the build of the site, never by a feature.`,
    });
  }
  const username = entry.username || handle;
  const password = typeof entry === 'string' ? entry : entry.password;
  if (!password) {
    throw friendly({ message: `The account "${handle}" has no password in the users registry.`, hint: `Set worldParameters.users.${handle}.password in cucumber.js, from an environment variable.` });
  }
  return { username, password, name: entry.name || '' };
}

/**
 * The text of an HTML fragment's entities.
 *
 * @param {string} text
 * @returns {string}
 */
function decodeEntities(text) {
  return String(text)
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&');
}

/**
 * Who the browser's session is: [user name, real name] from the user menu of the site's pages (its tooltip reads
 * "login (Real Name)"); ['', ''] for a visitor.
 *
 * @param {object} world
 * @returns {Promise<[string, string]>}
 */
async function whoAmI(world) {
  const r = await world.context.request.get(siteUrl(world, '/index.html'), { ignoreHTTPSErrors: true, failOnStatusCode: false, maxRedirects: 0 }).catch(() => null);
  if (!r || r.status() !== 200) return ['', ''];
  const html = await r.text().catch(() => '');
  if (/id="login"/.test(html) && !/id="preferences"/.test(html)) return ['', ''];
  const m = html.match(/<a id="preferences"[\s\S]*?data-bs-title="([^"]*)"/);
  if (!m) return ['', ''];
  const t = decodeEntities(m[1]).trim();
  const p = t.match(/^(\S+)\s*\((.*)\)$/);
  return p ? [p[1], p[2]] : [t, ''];
}

/**
 * The user name of the account the browser's session is of; '' for a visitor.
 *
 * @param {object} world
 * @returns {Promise<string>}
 */
async function currentUser(world) {
  return (await whoAmI(world))[0];
}

/**
 * Forget the browser's session.
 *
 * @param {object} world
 */
async function dropSession(world) {
  if (world.page.url() !== 'about:blank') await world.page.goto('about:blank').catch(() => {});
  await world.context.clearCookies();
}

/**
 * Fill and submit the login form with a user name and a password. It asserts nothing.
 *
 * @param {object} world
 * @param {string} username
 * @param {string} password
 */
async function submitLogin(world, username, password) {
  const page = world.page;
  await open(world, '/NoAuth/Login.html');
  await actOrExplain('fill in the login form for', username, async () => {
    const form = page.locator('form#login');
    await form.locator('input[name="user"]').waitFor({ state: 'visible', timeout: budget(world) });
    await form.locator('input[name="user"]').fill(username);
    await form.locator('input[name="pass"]').fill(password);
    await form.locator('[type="submit"]').first().click();
  }, 'The login form (Username, Password and its "Login" button) did not show at /NoAuth/Login.html.');
  await smartSettle(page, 2000);
}

const sessions = new Map();

/**
 * Sign in with an account of the users registry and make sure the session is that account's.
 *
 * @param {object} world
 * @param {string} handle
 */
async function signInAs(world, handle) {
  const user = resolveUser(world, handle);
  const key = siteRoot(world) + '|' + handle;
  if ((await currentUser(world)) === user.username) {
    if (world.page.url() === 'about:blank' || !world.page.url().startsWith(siteRoot(world))) await open(world, '/');
    return;
  }
  await dropSession(world);
  const saved = sessions.get(key);
  if (saved) {
    await world.context.addCookies(saved);
    if ((await currentUser(world)) === user.username) {
      await open(world, '/');
      return;
    }
    sessions.delete(key);
    await dropSession(world);
  }
  await submitLogin(world, user.username, user.password);
  const result = await waitForValue(() => currentUser(world), (login) => login === user.username, budget(world));
  if (!result.ok) {
    const error = tidy(await world.page.locator('.error, .action-results').first().innerText({ timeout: 1500 }).catch(() => ''));
    throw friendly({
      message: `Logging in as "${handle}" (user name "${user.username}") did not work${error ? `: the site says "${error}"` : `; the page is ${world.page.url()} ("${await pageTitle(world)}")`}.`,
      hint: 'Check the user name and the password of this account in worldParameters.users of cucumber.js, and that the account exists on the site and is not disabled.',
    });
  }
  sessions.set(key, await world.context.cookies());
}

// ---------------------------------------------------------------------------
// The site's REST2 API, as the managing account
// ---------------------------------------------------------------------------

const managers = new Map();

/** The managing accounts' request contexts of a run, all of them, and their end. */
const managerContexts = {
  async dispose() {
    for (const ctx of managers.values()) await ctx.dispose().catch(() => {});
    managers.clear();
  },
};

/**
 * A request context of its own for the managing account (`worldParameters.manager`), for the test content a scenario
 * makes and removes: RT's REST2 API with the account's user name and password (HTTP Basic, which REST2 takes). It never
 * touches the browser's session.
 *
 * @param {object} world
 * @returns {Promise<import('playwright').APIRequestContext>}
 */
async function managerContext(world) {
  const handle = (world.parameters && world.parameters.manager) || 'owner';
  const key = siteRoot(world) + '|' + handle;
  if (managers.has(key)) return managers.get(key);
  const user = resolveUser(world, handle);
  const ctx = await playwright.request.newContext({
    baseURL: siteRoot(world) + '/REST/2.0/', ignoreHTTPSErrors: true,
    extraHTTPHeaders: { Authorization: 'Basic ' + Buffer.from(`${user.username}:${user.password}`).toString('base64'), Accept: 'application/json' },
  });
  const me = await ctx.get('rt', { failOnStatusCode: false });
  if (me.status() !== 200) {
    await ctx.dispose();
    throw friendly({
      message: `The managing account "${handle}" could not use the REST2 API of ${siteRoot(world)} for the test content (it answered ${me.status()}).`,
      hint: 'Check worldParameters.manager and its account in worldParameters.users of cucumber.js: its user name and password, and that it is not disabled.',
    });
  }
  managers.set(key, ctx);
  return ctx;
}

/**
 * One call of REST2 as the managing account: its status and its JSON.
 *
 * @param {object} world
 * @param {string} method
 * @param {string} path - a path of /REST/2.0, without its leading slash
 * @param {object} [data]
 * @returns {Promise<{status: number, data: *}>}
 */
async function api(world, method, path, data) {
  const ctx = await managerContext(world);
  const r = await ctx.fetch(path, {
    method,
    headers: data === undefined ? {} : { 'Content-Type': 'application/json' },
    data: data === undefined ? undefined : JSON.stringify(data),
    failOnStatusCode: false,
  });
  let body = null;
  try { body = await r.json(); } catch { body = null; }
  return { status: r.status(), data: body };
}

/** A TicketSQL string literal. */
const sqlString = (s) => `'${String(s).replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;

/** The queue a step names, else the one of cucumber.js. */
function queueName(world, which) {
  return String(which || (world.rt && world.rt.queue) || (world.parameters && world.parameters.queue) || 'Webship site');
}

/**
 * The tickets of a queue whose subject is the text (deleted ones left out; with `activeOnly`, only new, open, stalled).
 *
 * @param {object} world
 * @param {string} queue
 * @param {string} subject
 * @param {boolean} [activeOnly]
 * @returns {Promise<object[]>}
 */
async function findTickets(world, queue, subject, activeOnly) {
  const sql = `${queue ? `Queue = ${sqlString(queue)} AND ` : ''}Subject = ${sqlString(subject)}${activeOnly ? " AND Status = '__Active__'" : ''}`;
  const r = await api(world, 'GET', `tickets?query=${encodeURIComponent(sql)}&fields=Subject,Status&per_page=100`);
  if (r.status !== 200) throw friendly({ message: `Could not look for the ticket "${subject}": the site answered ${r.status}.`, hint: 'The managing account must see the queue\'s tickets.' });
  return ((r.data && r.data.items) || []).filter((t) => exactly(subject).test(t.Subject || ''));
}

/**
 * The one ticket of a subject in a queue: the active one first, else the newest.
 *
 * @param {object} world
 * @param {string} subject
 * @param {string} [queue]
 * @returns {Promise<object>}
 */
async function ticketNamed(world, subject, queue) {
  const name = queueName(world, queue);
  let found = await findTickets(world, name, subject);
  // A ticket of another queue the managing account sees, when the step names none.
  if (!found.length && !queue) found = await findTickets(world, null, subject);
  if (!found.length) throw friendly({ message: `There is no ticket "${subject}" in the queue ${name}.`, hint: 'Make it first with Given there is a ticket "…".' });
  return found.find((t) => /^(new|open|stalled)$/.test(t.Status)) || found[found.length - 1];
}

/**
 * Remember a ticket a scenario made, so it goes after the scenario.
 *
 * @param {object} world
 * @param {number|string} id
 */
function remember(world, id) {
  world.rt = world.rt || {};
  world.rt.made = world.rt.made || new Set();
  world.rt.made.add(String(id));
}

/**
 * Remove a ticket, as the managing account: REST2 deletes it (its status deleted, out of every list); the site's own
 * shredder removes it for good (the Workspace's --tidy).
 *
 * @param {object} world
 * @param {number|string} id
 */
async function removeTicket(world, id) {
  const r = await api(world, 'DELETE', `ticket/${id}`);
  if (r.status !== 204 && r.status !== 200 && r.status !== 404) {
    throw friendly({ message: `Could not remove the ticket #${id}: the site answered ${r.status}.`, hint: 'The managing account must be allowed to delete tickets of the queue (DeleteTicket, as the owner of the Workspace\'s site has).' });
  }
}

/**
 * Make a ticket as the managing account, in the queue.
 *
 * @param {object} world
 * @param {string} queue
 * @param {string} subject
 * @param {string} [content]
 * @returns {Promise<string>} its number
 */
async function makeTicket(world, queue, subject, content) {
  const r = await api(world, 'POST', 'ticket', { Queue: queue, Subject: subject, Content: content || 'Made by a test scenario; it goes after the scenario.', ContentType: 'text/plain' });
  if (r.status !== 201 || !r.data || !r.data.id) {
    throw friendly({ message: `Could not make the ticket "${subject}": the site answered ${r.status}${r.data && r.data.message ? ` (${r.data.message})` : ''}.`, hint: 'The managing account must be allowed to create tickets in the queue.' });
  }
  remember(world, r.data.id);
  return String(r.data.id);
}

module.exports = {
  budget,
  escapeRegExp,
  exactly,
  tidy,
  actOrExplain,
  assertPresence,
  waitForValue,
  siteRoot,
  siteUrl,
  open,
  pageTitle,
  resolveUser,
  whoAmI,
  currentUser,
  dropSession,
  submitLogin,
  signInAs,
  managerContext,
  managerContexts,
  api,
  sqlString,
  queueName,
  findTickets,
  ticketNamed,
  remember,
  removeTicket,
  makeTicket,
};
