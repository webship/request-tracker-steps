<p align="center"><img src="https://raw.githubusercontent.com/webship/request-tracker-steps/2.0.x/assets/logo.svg" alt="Request Tracker logo" width="64"></p>

# request-tracker-steps

[![Test](https://github.com/webship/request-tracker-steps/actions/workflows/test.yml/badge.svg)](https://github.com/webship/request-tracker-steps/actions/workflows/test.yml)

<!-- links:start -->
**Links:** [npm](https://www.npmjs.com/package/@webship-js/request-tracker-steps) · [GitHub](https://github.com/webship/request-tracker-steps) · [Issues](https://github.com/webship/request-tracker-steps/issues) · [Releases](https://github.com/webship/request-tracker-steps/releases) · [Docs](https://webship.co/docs/webship-js/2.0.x/request-tracker-step-definitions) · [Webship-js](https://webship.co/docs/webship-js/2.0.x)
<!-- links:end -->

Cucumber step definitions for testing Request Tracker (RT), the open-source ticket tracking system, with
[webship-js](https://webship.co/docs/webship-js/2.0.x), a BDD browser automation harness built on Playwright and
Cucumber-js. The pack covers what a ticket goes through:

- **logging in and out**: an account of the users registry by its handle (RT logs in with the user name), the login
  form, a refused login, who the session is, logging out;
- **creating a ticket** through the form;
- **one ticket**: taking it, a reply and a comment, its status, its owner, a custom field, each through its pages; and
  what its panels show: its requestors, its links, its history;
- **the lists**: the active tickets of a queue, the tickets an account owns, the search;
- **what an account may not do**: a ticket it may not see ("No permission to view ticket"), a reply it may not write,
  a ticket it may not create ("Permission Denied").

The steps make and remove their test content through the site's own REST2 API, as a managing account (HTTP Basic, its
user name and password in a header, never in a URL): a ticket a scenario made is deleted after it (RT keeps it as
deleted, out of every list); the Webship Workspace's `cmd-tools-request-tracker-cli.sh <site> --tidy`, or the build
script's `TIDY_ONLY=1`, removes it for good with RT's own shredder.

No step phrase names the platform: a scenario reads `When I reply "…" to the ticket` and
`Then I should be refused the ticket "…"`.

CI builds a real Request Tracker site with [DDEV](https://ddev.com) on the runner (RT 6.0.4 at a pinned commit, in an
image built from the Webship Workspace plugin's Dockerfile, on the project's own MariaDB, set up by RT's own
rt-setup-database, with the accounts of the suite, two queues and the sample tickets), runs the whole suite against it
twice on every push and pull request, removes what each run made and checks the site then holds what it held before,
then runs the assertions that must fail; see [The test site](#the-test-site) and
[`.github/workflows/test.yml`](.github/workflows/test.yml).

## Logging in first

Every scenario starts by logging in, so these are the steps to know first:

| Step | What it does |
| --- | --- |
| `Given I am a logged in user with the "developer" user` | Logs in as an account of the users registry, by its handle. The first time in a run through the login form, then its session is put back |
| `When I log in with the "developer" user` | Fills and submits the login form with the account's user name and password, and asserts nothing: for scenarios about the login itself |
| `When I log in as "developer" with the password "wrong"` | The same with a user name and a password as typed |
| `Given I am not logged in` | The browser forgets its session |
| `When I log out` | Logs out through the site, and waits until the session is a visitor's |
| `Then I should be logged in as "Developer Test"` | The session is the account's: its real name, or its user name (`"developer"`) |
| `Then I should not be logged in` | The session is a visitor's |
| `Then the login should be refused with "Your username or password is incorrect"` | The login was refused with that message |
| `Then I should be refused with "Permission Denied"` | The site refused the last page or action with that message |

```gherkin
Scenario: An account logs in through the form and out again
  Given I am not logged in
  When I log in with the "developer" user
  Then I should be logged in as "Developer Test"
  When I log out
  Then I should not be logged in
```

## From nothing to a green run

What the machine needs: Docker, [DDEV](https://ddev.com), git, python3, and Node.js 24 or later with npm. RT and its
database run in DDEV's containers.

**1. The site.** The pack's own build script (the one CI runs) makes the site in a DDEV project: RT 6.0.4 at the commit
it pins, its image (`webship-request-tracker:6.0.4-dd5c5ab2b703`, built from `site/request-tracker.Dockerfile` when the
tag is missing: about 10 minutes the first time), MariaDB 11.4, RT's own rt-setup-database, the four accounts of
[Test users](#test-users), the queues Webship site and Webship private and the sample tickets (see
[The test site](#the-test-site)).

```bash
git clone https://github.com/webship/request-tracker-steps.git
SITE_DIR="$PWD/request-tracker-site" request-tracker-steps/.github/scripts/build-ddev-site.sh
```

The site answers at `https://requesttrackersteps.ddev.site`. In the
[Webship Workspace](https://github.com/webship/workspace) (container-based, DDEV by default), its Request Tracker
plugin builds the same site in a sites folder, on DDEV, Docker Compose, Podman or Kubernetes, and wires this pack into
the testing setup of the site:

```bash
bash core/scripts/plugins.sh --require request-tracker --with-needs
bash core/scripts/plugins.sh --activate request-tracker --with-needs
bash core/scripts/plugins.sh --install request-tracker
bash dev/cmd-request-tracker-project.sh rtsite --install --add-users --sample-content
bash dev/cmd-tools-testing.sh rtsite --run
```

**2. A test project.**

```bash
mkdir rt-tests && cd rt-tests
npm init -y
npm install --save-dev webship-js @webship-js/request-tracker-steps
npx init-webship-js
```

**3. `cucumber.js`.** Add the pack's step definitions after webship-js's own, and give the world its parameters:

```javascript
require: [
  'node_modules/webship-js/tests/step-definitions/**/*.js',
  'node_modules/@webship-js/request-tracker-steps/tests/step-definitions/**/*.js',
],
tags: process.env.CUCUMBER_TAGS || 'not @wip and not @must-fail',
worldParameters: {
  launchUrl: process.env.LAUNCH_URL || 'https://requesttrackersteps.ddev.site',
  // The account that makes and removes test content through the site's REST2 API: one that works the queue's tickets.
  manager: process.env.MANAGER || 'owner',
  // The queue a step works in when it names none.
  queue: process.env.QUEUE || 'Webship site',
  users: {
    owner: { username: process.env.REQUEST_TRACKER_OWNER_USER || 'owner', password: process.env.REQUEST_TRACKER_OWNER_PASSWORD, name: 'Owner Test' },
    developer: { username: process.env.REQUEST_TRACKER_DEVELOPER_USER || 'developer', password: process.env.REQUEST_TRACKER_DEVELOPER_PASSWORD, name: 'Developer Test' },
    requester: { username: process.env.REQUEST_TRACKER_REQUESTER_USER || 'requester', password: process.env.REQUEST_TRACKER_REQUESTER_PASSWORD, name: 'Requester Test' },
    viewer: { username: process.env.REQUEST_TRACKER_VIEWER_USER || 'viewer', password: process.env.REQUEST_TRACKER_VIEWER_PASSWORD, name: 'Viewer Test' },
  },
  // … webship-js's own parameters (minWaitTime, screenshot, javascript …)
},
```

This repository's own [`cucumber.js`](cucumber.js) is a whole example.

**4. Run.**

```bash
npx cucumber-js                                      # every feature
npx cucumber-js tests/features/tickets.feature       # one feature
CUCUMBER_TAGS=@permissions npx cucumber-js           # one tag
```

## Install

```bash
npm install --save-dev webship-js @webship-js/request-tracker-steps
```

Then add its steps to `cucumber.js`, after those of webship-js, as in [From nothing to a green run](#from-nothing-to-a-green-run).

In the [Webship Workspace](https://webship.co/docs/webship-workspace/1.0.x) (container-based, DDEV by default), the [`@webship.co/workspace-request-tracker`](https://webship.co/docs/webship-workspace/1.0.x/plugins/request-tracker) plugin builds a site and wires this pack into its tests: see [its Install section](https://github.com/webship/workspace-request-tracker#install).

## Steps

### Test content

| Step | What it does |
| --- | --- |
| `Given there is a ticket "Webship test reply"` | Makes a ticket through REST2 as the managing account, in the queue of cucumber.js (`in the queue "…"` names another); an active one of the subject left by a stopped run goes first. It goes after the scenario |
| `Given there is no ticket "Webship test new"` | Removes any active ticket of that subject |

### Creating a ticket

| Step | What it does |
| --- | --- |
| `When I create a ticket "Webship test new"` | Creates a ticket through the form ("Create Ticket"), `in the queue "…"`, `with the message "…"`; it goes after the scenario |

### One ticket

| Step | What it does |
| --- | --- |
| `When I open the ticket "Exported reports have no date"` | Opens a ticket by its subject (the active one first; one of another queue the managing account sees) |
| `When I take the ticket` | Its "Take": the session's account owns it |
| `When I reply "…" to the ticket` | A reply (correspondence its requestors see), through its update page |
| `When I comment "…" on the ticket` | A comment (the queue's workers only) |
| `When I set the status of the ticket to "resolved"` | A status of RT's lifecycle: new, open, stalled, resolved, rejected |
| `When I give the ticket to "owner"` | Its owner, by user name or real name |
| `When I set the custom field "Area" of the ticket to "Back end"` | A custom field, through its Jumbo page |
| `Then the status of the ticket should be "open"` | Its status |
| `Then the owner of the ticket should be "Developer Test"` | Its owner ("Nobody in particular" for none) |
| `Then the requestors of the ticket should include "requester"` | One of its requestors |
| `Then the custom field "Area" of the ticket should be "Interface"` | A custom field's value |
| `Then the ticket should show the reply "…" by "developer"` | A reply (or `the comment`) in its history, by its author |
| `Then the ticket should depend on "…"` | A link (or `refer to`), by the other ticket's subject |

### The lists

| Step | What it does |
| --- | --- |
| `When I open the tickets of the queue "Webship site"` | The active tickets of the queue |
| `When I open the tickets I own` | The active tickets the session's account owns |
| `When I search for "user name"` | The header's search (active tickets whose subject or description holds the words) |
| `Then the ticket list should show "…"` | A ticket of the list on screen, by its subject (`should not show` for the opposite) |
| `Then the ticket list should be empty` | "Found 0 tickets" |

### What an account may not do

| Step | What it does |
| --- | --- |
| `Then I should not be able to reply to the ticket` | The ticket's Actions offer no "Reply" |
| `Then I should be refused the ticket "…"` | The site refuses the ticket ("RT Error", "No permission to view ticket"); give the scenario `@js-off`, as RT answers 403 |
| `Then I should be refused with "Permission Denied"` | The site refused the last page or action |

```gherkin
@js-off
Scenario: A requester sees its own ticket, and is refused someone else's
  Given I am a logged in user with the "requester" user
  When I open the ticket "Exported reports have no date"
  Then the status of the ticket should be "new"
  And I should be refused the ticket "The upload error page has no way back"
```

## Rules of a suite

- Log in by a handle of the users registry; never write a password into a feature.
- Never create or delete an account in a suite: accounts are configuration, made by the build of the site.
- Change only what the scenario made: a reply, a comment, a status, an owner and a custom field go on a ticket of
  `Given there is a ticket "…"` or one the scenario created, which goes after it.
- Name test content "Webship test …": the Workspace's `cmd-tools-request-tracker-cli.sh <site> --tidy` (or the build
  script's `TIDY_ONLY=1`) removes it for good.
- A ticket an account may not see is answered with status 403, which the browser logs: give those scenarios `@js-off`.

## Users and roles

The accounts this suite signs in as, each with a real role of Request Tracker (the build makes them with its own tools).

| User | Role in Request Tracker | What they can do |
| --- | --- | --- |
| `owner` | privileged, AdminQueue + ticket rights | Administers queues, works every ticket |
| `developer` | privileged (staff) | Works tickets |
| `requester` | unprivileged (self service) | Creates and follows own tickets |
| `viewer` | privileged, ShowTicket only | Reads tickets |

Roles as Request Tracker documents them: https://docs.bestpractical.com/rt/6.0.3/ticket_metadata.html

## Test users

The accounts the features log in as, each with the password `dD.123123ddd`:

| Handle | User name | Name | In the queues |
| --- | --- | --- | --- |
| `owner` | `owner` | Owner Test | Administers both queues and works every ticket: the managing account |
| `developer` | `developer` | Developer Test | Works the tickets of both queues |
| `requester` | `requester` | Requester Test | Creates tickets in Webship site, sees and answers its own |
| `viewer` | `viewer` | Viewer Test | Sees the tickets of Webship site, changes none |

## The test site

`.github/scripts/build-ddev-site.sh` builds it; `COUNTS_ONLY=1` makes it print what the site holds (tickets, active
tickets, replies, comments, attachments, accounts, queues), which CI compares before and after each run, and
`TIDY_ONLY=1` removes the tickets a run left. The queue Webship site has the custom field Area (Interface, Back end);
Webship private is its owners' and developers' only. The sample tickets:

- "The login page does not keep the user name": by the requester, open, owned by the developer, the owner in Cc, a reply
  and a comment, Area Interface;
- "Exported reports have no date": by the requester, new, Area Back end;
- "Attachments larger than 2 MB fail": by the requester, resolved, with an attachment;
- "The upload error page has no way back": by the owner, stalled, owned by the developer, depending on the one before;
- "A theme of another colour": by the requester, rejected, referring to the first;
- "The release checklist of the site": in Webship private, open, owned by the owner.

The features read them and never change them.

## The assertions that must fail

`tests/must-fail/` holds scenarios that assert something that is not true on the test site; `npm run test:must-fail`
runs them and checks that each fails at its last step with the message its description announces, and a hint. A step
that cannot fail proves nothing.

## Logo

The logo is Request Tracker's own small logo, as RT's source ships it (`share/static/images/request-tracker-small-logo.svg`),
under RT's licence, the GNU General Public License 2.0. It names the platform the pack tests.

## Sponsor

Webship-js, its step packs, Webship Workspace and its plugins are free and open source. If they help your team, please [sponsor Webship](https://webship.co/sponsor). Sponsorship keeps them working with every new release of the platforms they test.

## License

MIT (see `LICENSE`).
