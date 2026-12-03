'use strict';

// Session step definitions: logging in with the users registry, the login form and its refusal, logging out, who the
// session is, and a refusal of the site (its error page, or a message on the page it answers with).
//
// The other step files: request-tracker-tickets.steps.js (test content, creating a ticket, one ticket and what a person
// does on it, what an account may not do) and request-tracker-lists.steps.js (a queue's tickets, the search).

const { Given, When, Then } = require('@cucumber/cucumber');
const { friendly } = require('webship-js/tests/step-definitions/webship');
const { budget, exactly, tidy, open, pageTitle, waitForValue, resolveUser, whoAmI, currentUser, dropSession, submitLogin, signInAs } = require('./request-tracker-helpers');

/**
 * Log in with an account of the users registry in cucumber.js (`worldParameters.users`), by its handle, and make sure
 * the session is that account's. The first time in a run the account goes through the login form; after that its
 * session is put back.
 *
 * Example #1: Given I am a logged in user with the "developer" user
 * Example #2: Given I am a logged in user with the "owner" user
 * Example #3: Given we are a logged in user with the "requester" user
 * Example #4: And I am a logged in user with the "viewer" user
 * Example #5: When I am a logged in user with the "developer" user
 *
 */
Given(/^(I am|we are) a logged in user with the "([^"]*)" user$/, async function (pronounCase, handle) {
  await signInAs(this, handle);
});

/**
 * Log in through the form with the user name and the password of an account of the users registry, and assert
 * nothing: the step to use when the scenario is about the login itself.
 *
 * Example #1: When I log in with the "developer" user
 * Example #2: When I log in with the "owner" user
 * Example #3: When we log in with the "requester" user
 * Example #4: And I log in with the "viewer" user
 * Example #5: When log in with the "developer" user
 *
 */
When(/^(I |we )*log in with the "([^"]*)" user$/, async function (pronounCase, handle) {
  const user = resolveUser(this, handle);
  await dropSession(this);
  await submitLogin(this, user.username, user.password);
});

/**
 * Fill in the login form with a user name and a password as typed in the step, and submit it. It asserts nothing.
 *
 * Example #1: When I log in as "developer" with the password "not-the-right-password"
 * Example #2: When I log in as "nobody" with the password "whatever"
 * Example #3: When we log in as "requester" with the password "wrong"
 * Example #4: And I log in as "owner" with the password "wrong-password"
 * Example #5: When I log in as "viewer" with the password "x"
 *
 */
When(/^(I |we )*log in as "([^"]*)" with the password "([^"]*)"$/, async function (pronounCase, login, password) {
  await dropSession(this);
  await submitLogin(this, login, password);
});

/**
 * Make sure nobody is logged in: the browser forgets its session.
 *
 * Example #1: Given I am not logged in
 * Example #2: Given we are not logged in
 * Example #3: And I am not logged in
 * Example #4: When I am not logged in
 * Example #5: Given I am not logged in
 *
 */
Given(/^(I am|we are) not logged in$/, async function (pronounCase) {
  await dropSession(this);
});

/**
 * Log out through the site ("Logout" of the user menu), and wait until the session is a visitor's.
 *
 * Example #1: When I log out
 * Example #2: When we log out
 * Example #3: And I log out
 * Example #4: Then I log out
 * Example #5: When log out
 *
 */
When(/^(I |we )*log out$/, async function (pronounCase) {
  await open(this, '/NoAuth/Logout.html');
  const result = await waitForValue(() => currentUser(this), (login) => login === '', budget(this));
  if (!result.ok) throw friendly({ message: `Logging out did not end the session: it is still "${result.value}"'s.`, hint: 'The site logs out at /NoAuth/Logout.html, the Logout of its user menu.' });
});

/**
 * Assert who the session is: the real name the site shows ("Developer Test"), or the user name ("developer").
 *
 * Example #1: Then I should be logged in as "Developer Test"
 * Example #2: Then I should be logged in as "developer"
 * Example #3: Then we should be logged in as "Owner Test"
 * Example #4: And I should be logged in as "requester"
 * Example #5: Then should be logged in as "Viewer Test"
 *
 */
Then(/^(I |we )*should be logged in as "([^"]*)"$/, async function (pronounCase, who) {
  const result = await waitForValue(() => whoAmI(this), ([login, name]) => login === who || exactly(who).test(name), budget(this));
  if (!result.ok) {
    const [login, name] = result.value || ['', ''];
    throw friendly({
      message: login ? `Expected the session to be "${who}", but it is ${name || 'an account'} (user name "${login}").` : `Expected the session to be "${who}", but nobody is logged in.`,
      hint: 'Log in first with Given I am a logged in user with the "…" user, or with the login form.',
    });
  }
});

/**
 * Assert that nobody is logged in.
 *
 * Example #1: Then I should not be logged in
 * Example #2: Then we should not be logged in
 * Example #3: And I should not be logged in
 * Example #4: But I should not be logged in
 * Example #5: Then should not be logged in
 *
 */
Then(/^(I |we )*should not be logged in$/, async function (pronounCase) {
  const result = await waitForValue(() => currentUser(this), (login) => login === '', budget(this));
  if (!result.ok) throw friendly({ message: `Expected nobody to be logged in, but the session is "${result.value}"'s.`, hint: 'A refused login keeps the visitor\'s session; a login that worked opens the account\'s.' });
});

/**
 * Assert that the login form refused the last login with a message that holds the text.
 *
 * Example #1: Then the login should be refused with "Your username or password is incorrect"
 * Example #2: Then the login should be refused with "incorrect"
 * Example #3: And the login should be refused with "username or password"
 * Example #4: But the login should be refused with "is incorrect"
 * Example #5: Then the login should be refused with "Your username or password"
 *
 */
Then(/^the login should be refused with "([^"]*)"$/, async function (text) {
  const result = await waitForValue(async () => tidy(await this.page.locator('body').innerText({ timeout: 1000 })), (t) => t.toLowerCase().includes(text.toLowerCase()) && /Login/i.test(t), budget(this));
  if (!result.ok || !(await this.page.locator('form#login').count())) {
    throw friendly({ message: `Expected the login to be refused with "${text}", but the page ("${await pageTitle(this)}") does not say so (${this.page.url()}).`, hint: 'Use it right after "I log in as … with the password …". A login that worked shows no error.' });
  }
});

/**
 * Assert that the site refused the last page or action, with a message that holds the text: its error page ("RT Error",
 * "No permission to view ticket", "Permission Denied") or the message of the page it answered with. Give a scenario
 * that opens a page it is refused @js-off: the site answers it with an error status the browser logs.
 *
 * Example #1: Then I should be refused with "Permission Denied"
 * Example #2: Then I should be refused with "No permission to view ticket"
 * Example #3: And I should be refused with "Permission Denied"
 * Example #4: Then we should be refused with "No permission to create tickets"
 * Example #5: Then should be refused with "Permission Denied"
 *
 */
Then(/^(I |we )*should be refused with "([^"]*)"$/, async function (pronounCase, text) {
  const result = await waitForValue(async () => tidy(await this.page.locator('#body, body').first().innerText({ timeout: 1000 })), (t) => t.toLowerCase().includes(text.toLowerCase()), budget(this));
  if (!result.ok) {
    throw friendly({ message: `Expected the site to refuse with "${text}", but the page "${await pageTitle(this)}" does not say so (${this.page.url()}).`, hint: 'An account with the right is not refused: check who is logged in.' });
  }
});
