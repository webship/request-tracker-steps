'use strict';

// Ticket step definitions: the test content a scenario makes and removes (through the site's REST2 API, as the managing
// account), creating a ticket through the form, one ticket and what a person does on it through its pages (a reply, a
// comment, its status, its owner, a custom field), what it shows (its history, its people, its links), and what an
// account may not do.
//
// What a scenario makes goes after it: the tickets a Given step made and the ones a scenario created through the form
// are deleted through REST2 (their status deleted, out of every list), as the managing account. Name test content
// "Webship test …": `cmd-tools-request-tracker-cli.sh <site> --tidy` removes it for good with RT's own shredder.

const { Given, When, Then, After, AfterAll } = require('@cucumber/cucumber');
const { smartSettle, friendly } = require('webship-js/tests/step-definitions/webship');
const {
  budget, siteRoot, exactly, tidy, open, pageTitle, actOrExplain, assertPresence, waitForValue,
  queueName, findTickets, ticketNamed, remember, removeTicket, makeTicket, managerContexts,
} = require('./request-tracker-helpers');

/** The ticket on screen: its number, from the address, or a friendly error. */
function openTicket(world) {
  const m = world.page.url().match(/[?&;]id=(\d+)/);
  if (m) return m[1];
  if (world.rt && world.rt.ticket) return world.rt.ticket;
  throw friendly({ message: `No ticket is open (the page is ${world.page.url()}).`, hint: 'Open one first with When I open the ticket "…".' });
}

/** Open a ticket's page and wait for it and its history. */
async function showTicket(world, id) {
  await open(world, `/Ticket/Display.html?id=${id}`);
  world.rt = Object.assign(world.rt || {}, { ticket: String(id) });
  await world.page.locator('.transaction').first().waitFor({ state: 'attached', timeout: budget(world) }).catch(() => {});
}

/** The value a panel of the ticket's page shows beside a label ("Status", "Owner", "Requestors", "Area"). */
async function shown(world, label) {
  return world.page.evaluate((l) => {
    const norm = (s) => String(s || '').replace(/\s+/g, ' ').trim();
    for (const el of document.querySelectorAll('.ticket-info-basics *, .ticket-info-people *, .ticket-info-cfs *, .ticket-info-links *, .card-body *')) {
      if (el.children.length === 0 && norm(el.textContent) === l) {
        const row = el.closest('.row, .form-row, tr') || el.parentElement;
        if (!row) continue;
        const value = row.querySelector('.value, .rt-value, td:last-child') || row.lastElementChild;
        if (value && value !== el && !value.contains(el)) return norm(value.innerText);
        return norm(row.innerText.replace(l, ''));
      }
    }
    return '';
  }, label);
}

/**
 * Write a reply or a comment on the ticket's update page (its rich text box), with a status and an owner when given,
 * then "Update Ticket"; the site answers on the ticket's page with its messages, or refuses.
 */
async function update(world, action, { text, status, owner }, label, target, hint) {
  const id = openTicket(world);
  await open(world, `/Ticket/Update.html?Action=${action};id=${id}`);
  await actOrExplain(label, target, async () => {
    if (text) {
      const editor = world.page.locator('.ck-editor__editable').first();
      await editor.waitFor({ state: 'visible', timeout: budget(world) });
      await editor.click();
      await world.page.keyboard.type(text);
    }
    if (status) await world.page.locator('select[name="Status"]').selectOption(status);
    if (owner) {
      const select = world.page.locator('select[name="Owner"]');
      const options = await select.locator('option').allInnerTexts();
      const found = options.find((o) => new RegExp(`(^|\\()\\s*${owner.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(o) || exactly(owner).test(o));
      if (!found) throw new Error(`"${owner}" is not one of the owners the page offers (${options.map(tidy).join(', ')})`);
      await select.selectOption({ label: found });
    }
    await Promise.all([
      world.page.waitForURL(/Display\.html\?id=\d+.*results=|Update\.html/, { timeout: budget(world) * 2 }).catch(() => {}),
      world.page.locator('input[name="SubmitTicket"]').click(),
    ]);
  }, hint);
  await smartSettle(world.page, 2000);
  const body = tidy(await world.page.locator('#body, body').first().innerText({ timeout: budget(world) }).catch(() => ''));
  if (/Permission Denied|No permission/i.test(body)) throw friendly({ message: `The site refused to ${label} "${target}": Permission Denied.`, hint });
  await showTicket(world, id);
}

// ---------------------------------------------------------------------------
// Test content
// ---------------------------------------------------------------------------

/**
 * Make a ticket through the site's REST2 API as the managing account, in the queue (the step's, else the one of
 * cucumber.js); an active one of the subject left by a stopped run goes first. It goes again after the scenario.
 *
 * Example #1: Given there is a ticket "Webship test reply" in the queue "Webship site"
 * Example #2: Given there is a ticket "Webship test status"
 * Example #3: And there is a ticket "Webship test owner" in the queue "Webship site"
 * Example #4: Given there is a ticket "Webship test private" in the queue "Webship private"
 * Example #5: Given there is a ticket "Webship test list"
 *
 */
Given(/^there is a ticket "([^"]*)"(?: in the queue "([^"]*)")?$/, async function (subject, which) {
  const queue = queueName(this, which);
  for (const old of await findTickets(this, queue, subject, true)) await removeTicket(this, old.id);
  const id = await makeTicket(this, queue, subject);
  this.rt = Object.assign(this.rt || {}, { queue, ticket: id });
});

/**
 * Make sure no active ticket of the subject is in the queue: one there is removed, as the managing account.
 *
 * Example #1: Given there is no ticket "Webship test new" in the queue "Webship site"
 * Example #2: Given there is no ticket "Webship test new"
 * Example #3: And there is no ticket "Webship test created"
 * Example #4: Given there is no ticket "Webship test viewer"
 * Example #5: Then there is no ticket "Webship test new" in the queue "Webship site"
 *
 */
Given(/^there is no ticket "([^"]*)"(?: in the queue "([^"]*)")?$/, async function (subject, which) {
  const queue = queueName(this, which);
  for (const old of await findTickets(this, queue, subject, true)) await removeTicket(this, old.id);
});

// ---------------------------------------------------------------------------
// Creating a ticket
// ---------------------------------------------------------------------------

/**
 * Create a ticket through the site's form ("Create Ticket"): the queue, the subject and the message, then
 * "Create". It goes after the scenario.
 *
 * Example #1: When I create a ticket "Webship test new"
 * Example #2: When I create a ticket "Webship test new" in the queue "Webship site" with the message "It does not work."
 * Example #3: And we create a ticket "Webship test created"
 * Example #4: When I create a ticket "Webship test requester" with the message "Steps to see it."
 * Example #5: When create a ticket "Webship test new" in the queue "Webship site"
 *
 */
When(/^(I |we )*create a ticket "([^"]*)"(?: in the queue "([^"]*)")?(?: with the message "([^"]*)")?$/, async function (pronounCase, subject, which, message) {
  const queue = queueName(this, which);
  await open(this, '/Ticket/Create.html');
  await actOrExplain('create the ticket', subject, async () => {
    const select = this.page.locator('select[name="Queue"]');
    if (await select.count() && !exactly(queue).test(tidy(await select.locator('option:checked').innerText()))) {
      await select.selectOption({ label: queue });
      await this.page.waitForFunction((q) => document.title.includes(q), queue, { timeout: budget(this) });
    }
    await this.page.locator('input[name="Subject"]').fill(subject);
    const editor = this.page.locator('.ck-editor__editable').first();
    await editor.click();
    await this.page.keyboard.type(message || 'Created by a test scenario; it goes after the scenario.');
    await Promise.all([
      this.page.waitForURL(/Display\.html\?id=\d+/, { timeout: budget(this) * 2 }),
      this.page.locator('input[type="submit"][value="Create"]').last().click(),
    ]);
  }, 'The page "Create a new ticket in <queue>" (Create Ticket) has its Queue, Subject, message and "Create". An account without CreateTicket on any queue is refused with "Permission Denied".');
  const m = this.page.url().match(/id=(\d+)/);
  remember(this, m[1]);
  this.rt = Object.assign(this.rt || {}, { queue, ticket: m[1] });
  await showTicket(this, m[1]);
});

// ---------------------------------------------------------------------------
// One ticket
// ---------------------------------------------------------------------------

/**
 * Open a ticket by its subject (the active one of the queue, else the newest).
 *
 * Example #1: When I open the ticket "Webship test reply"
 * Example #2: When I open the ticket "The login page does not keep the user name"
 * Example #3: And we open the ticket "Exported reports have no date"
 * Example #4: Given I open the ticket "Webship test status"
 * Example #5: When open the ticket "Attachments larger than 2 MB fail"
 *
 */
When(/^(I |we )*open the ticket "([^"]*)"$/, async function (pronounCase, subject) {
  const t = await ticketNamed(this, subject);
  await showTicket(this, t.id);
});

/**
 * Reply to the ticket (its "Reply": correspondence its requestors see), or comment on it (a comment only the queue's
 * workers see), through its update page.
 *
 * Example #1: When I reply "Checked on the test site" to the ticket
 * Example #2: When I comment "The form forgets the field" on the ticket
 * Example #3: And we reply "It happens in every browser" to the ticket
 * Example #4: When I comment "Seen again today" on the ticket
 * Example #5: When reply "Fixed in the export" to the ticket
 *
 */
When(/^(I |we )*(reply|comment) "([^"]*)" (?:to|on) the ticket$/, async function (pronounCase, kind, text) {
  await update(this, kind === 'reply' ? 'Respond' : 'Comment', { text }, kind === 'reply' ? 'reply to the ticket' : 'comment on the ticket', text,
    'An account the queue lets reply (ReplyToTicket) or comment (CommentOnTicket) may; others are refused with "Permission Denied".');
});

/**
 * Set the status of the ticket (new, open, stalled, resolved, rejected) through its update page.
 *
 * Example #1: When I set the status of the ticket to "open"
 * Example #2: When I set the status of the ticket to "resolved"
 * Example #3: And we set the status of the ticket to "stalled"
 * Example #4: When I set the status of the ticket to "rejected"
 * Example #5: When set the status of the ticket to "open"
 *
 */
When(/^(I |we )*set the status of the ticket to "([^"]*)"$/, async function (pronounCase, status) {
  await update(this, 'Comment', { status }, 'set the status of the ticket to', status, 'An account the queue lets modify tickets (ModifyTicket) may change a status.');
});

/**
 * Give the ticket to an account, by its user name (or its real name), through its update page's Owner.
 *
 * Example #1: When I give the ticket to "developer"
 * Example #2: When I give the ticket to "owner"
 * Example #3: And we give the ticket to "Developer Test"
 * Example #4: When I give the ticket to "developer"
 * Example #5: When give the ticket to "owner"
 *
 */
When(/^(I |we )*give the ticket to "([^"]*)"$/, async function (pronounCase, who) {
  await update(this, 'Comment', { owner: who }, 'give the ticket to', who, 'The Owner list offers the accounts that may own tickets of the queue (OwnTicket).');
});

/**
 * Take the ticket: its "Take" action (the session's account becomes its owner).
 *
 * Example #1: When I take the ticket
 * Example #2: When we take the ticket
 * Example #3: And I take the ticket
 * Example #4: Then I take the ticket
 * Example #5: When take the ticket
 *
 */
When(/^(I |we )*take the ticket$/, async function (pronounCase) {
  const id = openTicket(this);
  // The page's own link: RT takes the action only with the ticket's page as the referrer (its guard against forgery).
  await this.page.goto(`${siteRoot(this)}/Ticket/Display.html?Action=Take;id=${id}`, { referer: `${siteRoot(this)}/Ticket/Display.html?id=${id}` });
  const body = tidy(await this.page.locator('#body, body').first().innerText().catch(() => ''));
  if (/Permission Denied|could not/i.test(body)) throw friendly({ message: 'The site refused to give the ticket to the session\'s account.', hint: 'Taking a ticket needs OwnTicket and TakeTicket on its queue, and a ticket nobody owns.' });
  await showTicket(this, id);
});

/**
 * Set a custom field of the ticket (a select of values) through its "Jumbo" page.
 *
 * Example #1: When I set the custom field "Area" of the ticket to "Interface"
 * Example #2: When I set the custom field "Area" of the ticket to "Back end"
 * Example #3: And we set the custom field "Area" of the ticket to "Interface"
 * Example #4: When I set the custom field "Area" of the ticket to "Back end"
 * Example #5: When set the custom field "Area" of the ticket to "Interface"
 *
 */
When(/^(I |we )*set the custom field "([^"]*)" of the ticket to "([^"]*)"$/, async function (pronounCase, field, value) {
  const id = openTicket(this);
  await open(this, `/Ticket/ModifyAll.html?id=${id}`);
  await actOrExplain('set the custom field', `${field}: ${value}`, async () => {
    const select = this.page.locator('.custom-field, .form-row, .row').filter({ hasText: field }).locator('select[name$="-Values"]').first();
    await select.selectOption({ label: value });
    await Promise.all([
      this.page.waitForURL(/ModifyAll\.html|Display\.html/, { timeout: budget(this) * 2 }).catch(() => {}),
      this.page.locator('input[name="SubmitTicket"], input[type="submit"][value="Save Changes"]').last().click(),
    ]);
  }, 'The ticket\'s Jumbo page lists its custom fields, each a field of its own; an account needs ModifyCustomField.');
  await smartSettle(this.page, 2000);
  await showTicket(this, id);
});

/**
 * Assert the status of the open ticket.
 *
 * Example #1: Then the status of the ticket should be "open"
 * Example #2: Then the status of the ticket should be "resolved"
 * Example #3: And the status of the ticket should be "new"
 * Example #4: Then the status of the ticket should be "stalled"
 * Example #5: Then the status of the ticket should be "rejected"
 *
 */
Then(/^the status of the ticket should be "([^"]*)"$/, async function (status) {
  const result = await waitForValue(() => shown(this, 'Status'), (v) => exactly(status).test(v), budget(this));
  if (!result.ok) throw friendly({ message: `Expected the ticket to be "${status}", but it is "${result.value || 'not shown'}".`, hint: 'The Basics panel of the ticket shows its status.' });
});

/**
 * Assert the owner of the open ticket, by its real name or its user name ("Nobody in particular" for none).
 *
 * Example #1: Then the owner of the ticket should be "Developer Test"
 * Example #2: Then the owner of the ticket should be "developer"
 * Example #3: And the owner of the ticket should be "Owner Test"
 * Example #4: Then the owner of the ticket should be "Nobody in particular"
 * Example #5: Then the owner of the ticket should be "owner"
 *
 */
Then(/^the owner of the ticket should be "([^"]*)"$/, async function (who) {
  const re = new RegExp(`(^|\\W)${who.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(\\W|$)`, 'i');
  const result = await waitForValue(() => shown(this, 'Owner'), (v) => re.test(v), budget(this));
  if (!result.ok) throw friendly({ message: `Expected the owner of the ticket to be ${who}, but it is "${result.value || 'not shown'}".`, hint: 'The Basics and People panels show the owner as "user name (Real Name)".' });
});

/**
 * Assert who the ticket's requestors are (one of them, by user name or real name).
 *
 * Example #1: Then the requestors of the ticket should include "requester"
 * Example #2: Then the requestors of the ticket should include "Requester Test"
 * Example #3: And the requestors of the ticket should include "owner"
 * Example #4: Then the requestors of the ticket should include "developer"
 * Example #5: Then the requestors of the ticket should include "Owner Test"
 *
 */
Then(/^the requestors of the ticket should include "([^"]*)"$/, async function (who) {
  const re = new RegExp(`(^|\\W)${who.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(\\W|$)`, 'i');
  const result = await waitForValue(() => shown(this, 'Requestors'), (v) => re.test(v), budget(this));
  if (!result.ok) throw friendly({ message: `Expected ${who} among the requestors of the ticket, but they are "${result.value || 'not shown'}".`, hint: 'The People panel shows the requestors.' });
});

/**
 * Assert a custom field's value on the open ticket.
 *
 * Example #1: Then the custom field "Area" of the ticket should be "Interface"
 * Example #2: Then the custom field "Area" of the ticket should be "Back end"
 * Example #3: And the custom field "Area" of the ticket should be "Interface"
 * Example #4: Then the custom field "Area" of the ticket should be "Back end"
 * Example #5: Then the custom field "Area" of the ticket should be "Interface"
 *
 */
Then(/^the custom field "([^"]*)" of the ticket should be "([^"]*)"$/, async function (field, value) {
  const result = await waitForValue(() => shown(this, field), (v) => v.split(/\s*[,\n]\s*/).some((x) => exactly(value).test(x)) || exactly(value).test(v), budget(this));
  if (!result.ok) throw friendly({ message: `Expected the custom field ${field} of the ticket to be "${value}", but it is "${result.value || 'not shown'}".`, hint: 'The Custom Fields panel of the ticket shows each field with its values.' });
});

/**
 * Assert the open ticket's history shows a reply (correspondence) or a comment that holds the text, by the account of
 * that real name or user name.
 *
 * Example #1: Then the ticket should show the reply "Checked on the test site" by "Developer Test"
 * Example #2: Then the ticket should show the comment "The form forgets the field" by "developer"
 * Example #3: And the ticket should show the reply "Reproduced" by "Developer Test"
 * Example #4: Then the ticket should show the comment "Seen again today" by "Owner Test"
 * Example #5: Then the ticket should show the reply "Fixed with a larger upload limit" by "developer"
 *
 */
Then(/^the ticket should show the (reply|comment) "([^"]*)" by "([^"]*)"$/, async function (kind, text, who) {
  const added = kind === 'reply' ? /Correspondence added/i : /Comments added/i;
  const read = () => this.page.evaluate(() => [...document.querySelectorAll('.transaction')].map((t) => ({
    meta: (t.querySelector('.metadata') || t).innerText.replace(/\s+/g, ' '), body: (t.querySelector('.messagebody, .content') || {}).innerText || '',
  })));
  const result = await waitForValue(read, (list) => list.some((x) => added.test(x.meta) && x.meta.toLowerCase().includes(who.toLowerCase()) && x.body.includes(text)), budget(this));
  if (!result.ok) {
    throw friendly({ message: `Expected the ticket's history to show the ${kind} "${text}" by ${who}.`, hint: 'The history shows each reply ("Correspondence added") and comment ("Comments added") with its author; it loads after the page.' });
  }
});

/**
 * Assert the open ticket depends on, or refers to, another ticket (by its subject), as its Links panel shows.
 *
 * Example #1: Then the ticket should depend on "Attachments larger than 2 MB fail"
 * Example #2: Then the ticket should refer to "The login page does not keep the user name"
 * Example #3: And the ticket should depend on "Attachments larger than 2 MB fail"
 * Example #4: Then the ticket should refer to "The login page does not keep the user name"
 * Example #5: Then the ticket should depend on "Attachments larger than 2 MB fail"
 *
 */
Then(/^the ticket should (depend on|refer to) "([^"]*)"$/, async function (kind, subject) {
  const other = await ticketNamed(this, subject);
  const label = kind === 'depend on' ? 'Depends on' : 'Refers to';
  const result = await waitForValue(() => this.page.locator('.ticket-info-links').first().innerText({ timeout: 1000 }), (t) => tidy(t).includes(label) && tidy(t).includes(tidy(other.Subject || subject)), budget(this));
  if (!result.ok) throw friendly({ message: `Expected the ticket to ${kind} #${other.id} ("${subject}"), but its Links panel shows "${tidy(result.value || '')}".`, hint: 'The Links panel lists each link with the other ticket\'s number, subject, status and owner.' });
});

/**
 * Assert that the session may not reply to the open ticket: its Actions menu offers no "Reply".
 *
 * Example #1: Then I should not be able to reply to the ticket
 * Example #2: Then we should not be able to reply to the ticket
 * Example #3: And I should not be able to reply to the ticket
 * Example #4: But I should not be able to reply to the ticket
 * Example #5: Then should not be able to reply to the ticket
 *
 */
Then(/^(I |we )*should not be able to reply to the ticket$/, async function (pronounCase) {
  openTicket(this);
  const actions = (await this.page.locator('#page-navigation a, #page-menu a').allInnerTexts()).map(tidy);
  if (actions.includes('Reply')) throw friendly({ message: 'Expected no "Reply" in the ticket\'s Actions, but it is there.', hint: 'An account with ReplyToTicket on the queue, or a requestor of the ticket, may reply.' });
});

/**
 * Open a ticket by its subject (found as the managing account) and assert that the site refuses it to the session
 * ("RT Error", "No permission to view ticket"). Give the scenario @js-off: the site answers with 403.
 *
 * Example #1: Then I should be refused the ticket "The release checklist of the site"
 * Example #2: Then we should be refused the ticket "Webship test private"
 * Example #3: And I should be refused the ticket "The upload error page has no way back"
 * Example #4: But I should be refused the ticket "Webship test private"
 * Example #5: Then should be refused the ticket "The release checklist of the site"
 *
 */
Then(/^(I |we )*should be refused the ticket "([^"]*)"$/, async function (pronounCase, subject) {
  const t = await findTickets(this, queueName(this, null), subject).then((l) => l[0]).catch(() => null)
    || await findTickets(this, 'Webship private', subject).then((l) => l[0]).catch(() => null);
  if (!t) throw friendly({ message: `There is no ticket "${subject}" the managing account can find.`, hint: 'Name a ticket of the queue of cucumber.js or of Webship private.' });
  await open(this, `/Ticket/Display.html?id=${t.id}`);
  const result = await waitForValue(async () => `${await pageTitle(this)} ${tidy(await this.page.locator('#body, body').first().innerText({ timeout: 1000 }))}`, (v) => /RT Error/.test(v) && /No permission to view/i.test(v), budget(this));
  if (!result.ok) throw friendly({ message: `Expected the ticket #${t.id} ("${subject}") to be refused, but the page is "${await pageTitle(this)}".`, hint: 'A ticket of a queue the account may not see, or not its own for a requester, is refused.' });
});

// ---------------------------------------------------------------------------
// After a scenario
// ---------------------------------------------------------------------------

// The tickets a scenario made, removed as the managing account. A failure to remove one is reported but does not fail
// the scenario.
After(async function () {
  const made = this.rt && this.rt.made;
  if (!made || !made.size) return;
  for (const id of made) {
    try { await removeTicket(this, id); } catch (err) { console.warn(`The ticket ${id} a scenario made could not be removed: ${err.message}`); }
  }
  made.clear();
});

AfterAll(async function () {
  await managerContexts.dispose();
});
