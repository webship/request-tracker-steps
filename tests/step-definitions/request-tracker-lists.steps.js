'use strict';

// List step definitions: the active tickets of a queue, the tickets the session's account owns, and the search of
// the header. A list shows the tickets the session may see.

const { When, Then } = require('@cucumber/cucumber');
const { friendly } = require('webship-js/tests/step-definitions/webship');
const { budget, tidy, open, waitForValue, queueName, sqlString } = require('./request-tracker-helpers');

/** The subjects of the result list on screen, and its count ("Found 3 tickets"). */
async function readList(world) {
  const subjects = await world.page.locator('table.ticket-list a[href*="Ticket/Display.html"]').allInnerTexts().catch(() => []);
  const title = tidy(await world.page.title().catch(() => ''));
  return { subjects: [...new Set(subjects.map(tidy).filter((s) => s && !/^\d+$/.test(s)))], title };
}

/**
 * Open the active tickets (new, open, stalled) of a queue: a search of RT's own.
 *
 * Example #1: When I open the tickets of the queue "Webship site"
 * Example #2: When I open the tickets of the queue
 * Example #3: And we open the tickets of the queue "Webship site"
 * Example #4: Given I open the tickets of the queue "Webship private"
 * Example #5: When open the tickets of the queue
 *
 */
When(/^(I |we )*open the tickets of the queue(?: "([^"]*)")?$/, async function (pronounCase, which) {
  const queue = queueName(this, which);
  await open(this, `/Search/Results.html?Query=${encodeURIComponent(`Queue = ${sqlString(queue)} AND Status = '__Active__'`)}`);
});

/**
 * Open the active tickets the session's account owns.
 *
 * Example #1: When I open the tickets I own
 * Example #2: When we open the tickets I own
 * Example #3: And I open the tickets I own
 * Example #4: Given I open the tickets I own
 * Example #5: When open the tickets I own
 *
 */
When(/^(I |we )*open the tickets I own$/, async function (pronounCase) {
  await open(this, `/Search/Results.html?Query=${encodeURIComponent("Owner = '__CurrentUser__' AND Status = '__Active__'")}`);
});

/**
 * Search with the header's search box (active tickets whose subject or description holds the words).
 *
 * Example #1: When I search for "upload"
 * Example #2: When I search for "user name"
 * Example #3: And we search for "export"
 * Example #4: When I search for "Webship nothing matches this"
 * Example #5: When search for "upload"
 *
 */
When(/^(I |we )*search for "([^"]*)"$/, async function (pronounCase, words) {
  await open(this, '/');
  const box = this.page.locator('input[name="q"]').first();
  await box.fill(words);
  await Promise.all([this.page.waitForURL(/Search\/(Results|Simple)\.html/, { timeout: budget(this) }).catch(() => {}), box.press('Enter')]);
});

/**
 * Assert the ticket list on screen shows a ticket by its subject, or does not.
 *
 * Example #1: Then the ticket list should show "The login page does not keep the user name"
 * Example #2: Then the ticket list should not show "The release checklist of the site"
 * Example #3: And the ticket list should show "Webship test list"
 * Example #4: But the ticket list should not show "Webship test list"
 * Example #5: Then the ticket list should show "Exported reports have no date"
 *
 */
Then(/^the ticket list should( not)? show "([^"]*)"$/, async function (notCase, subject) {
  const result = await waitForValue(() => readList(this), (l) => l.subjects.includes(subject) === !notCase, budget(this));
  if (!result.ok) {
    const l = result.value || { subjects: [], title: '' };
    throw friendly({
      message: notCase ? `Expected the ticket list not to show "${subject}", but it does.` : `Expected the ticket list to show "${subject}", but it shows ${l.subjects.length ? l.subjects.map((s) => `"${s}"`).join(', ') : `no ticket ("${l.title}")`}.`,
      hint: 'A list shows the active tickets the session may see; a resolved or rejected ticket, or one of a queue the account may not see, stays out.',
    });
  }
});

/**
 * Assert the ticket list on screen found nothing ("Found 0 tickets").
 *
 * Example #1: Then the ticket list should be empty
 * Example #2: And the ticket list should be empty
 * Example #3: Then the ticket list should be empty
 * Example #4: But the ticket list should be empty
 * Example #5: Then the ticket list should be empty
 *
 */
Then(/^the ticket list should be empty$/, async function () {
  const result = await waitForValue(() => readList(this), (l) => !l.subjects.length && /Found 0 tickets|no tickets/i.test(l.title), budget(this));
  if (!result.ok) {
    const l = result.value || { subjects: [], title: '' };
    throw friendly({ message: `Expected the ticket list to be empty, but the page is "${l.title}" and shows ${l.subjects.map((s) => `"${s}"`).join(', ') || 'nothing'}.`, hint: 'An empty search says "Found 0 tickets".' });
  }
});
