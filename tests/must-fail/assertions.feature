@must-fail
Feature: Assertions that must fail
  Each scenario asserts something that is not true on the test site: its last step must fail with the message its
  description announces, and a hint. The scenarios only read; tests/check-must-fail.js runs them.

  Scenario: A session that is not the account named
    Fails with: Expected the session to be "Owner Test", but it is Developer Test (user name "developer").
    Given I am a logged in user with the "developer" user
    Then I should be logged in as "Owner Test"

  Scenario: A session when nobody is logged in
    Fails with: Expected the session to be "Developer Test", but nobody is logged in.
    Given I am not logged in
    Then I should be logged in as "Developer Test"

  Scenario: A logged in session is not a visitor's
    Fails with: Expected nobody to be logged in, but the session is "developer"'s.
    Given I am a logged in user with the "developer" user
    Then I should not be logged in

  Scenario: A login that worked is not refused
    Fails with: Expected the login to be refused with "is incorrect", but the page (
    Given I am not logged in
    When I log in with the "developer" user
    Then the login should be refused with "is incorrect"

  Scenario: A page that refuses nothing
    Fails with: Expected the site to refuse with "Permission Denied", but the page "Homepage" does not say so
    Given I am a logged in user with the "developer" user
    When I go to "/"
    Then I should be refused with "Permission Denied"

  Scenario: A status the ticket is not in
    Fails with: Expected the ticket to be "resolved", but it is "open".
    Given I am a logged in user with the "developer" user
    When I open the ticket "The login page does not keep the user name"
    Then the status of the ticket should be "resolved"

  Scenario: An owner the ticket does not have
    Fails with: Expected the owner of the ticket to be Owner Test, but it is
    Given I am a logged in user with the "developer" user
    When I open the ticket "The login page does not keep the user name"
    Then the owner of the ticket should be "Owner Test"

  Scenario: A requestor the ticket does not have
    Fails with: Expected viewer among the requestors of the ticket, but they are
    Given I am a logged in user with the "developer" user
    When I open the ticket "The login page does not keep the user name"
    Then the requestors of the ticket should include "viewer"

  Scenario: A custom field's value the ticket does not have
    Fails with: Expected the custom field Area of the ticket to be "Back end", but it is "Interface".
    Given I am a logged in user with the "developer" user
    When I open the ticket "The login page does not keep the user name"
    Then the custom field "Area" of the ticket should be "Back end"

  Scenario: A reply the ticket does not have
    Fails with: Expected the ticket's history to show the reply "Webship test nothing" by developer.
    Given I am a logged in user with the "developer" user
    When I open the ticket "The login page does not keep the user name"
    Then the ticket should show the reply "Webship test nothing" by "developer"

  Scenario: A link the ticket does not have
    Fails with: Expected the ticket to depend on #2 ("Exported reports have no date"), but its Links panel shows
    Given I am a logged in user with the "developer" user
    When I open the ticket "The upload error page has no way back"
    Then the ticket should depend on "Exported reports have no date"

  Scenario: A developer may reply
    Fails with: Expected no "Reply" in the ticket's Actions, but it is there.
    Given I am a logged in user with the "developer" user
    When I open the ticket "The login page does not keep the user name"
    Then I should not be able to reply to the ticket

  Scenario: A developer is not refused the private ticket
    Fails with: Expected the ticket #6 ("The release checklist of the site") to be refused, but the page is "#6: The release checklist of the site".
    Given I am a logged in user with the "developer" user
    Then I should be refused the ticket "The release checklist of the site"

  Scenario: A ticket the list does not show
    Fails with: Expected the ticket list to show "Webship test nothing", but it shows
    Given I am a logged in user with the "developer" user
    When I open the tickets of the queue "Webship site"
    Then the ticket list should show "Webship test nothing"

  Scenario: A ticket the list shows
    Fails with: Expected the ticket list not to show "Exported reports have no date", but it does.
    Given I am a logged in user with the "developer" user
    When I open the tickets of the queue "Webship site"
    Then the ticket list should not show "Exported reports have no date"

  Scenario: A list that is not empty
    Fails with: Expected the ticket list to be empty, but the page is "Found 1 ticket"
    Given I am a logged in user with the "developer" user
    When I search for "user name"
    Then the ticket list should be empty

  Scenario: A ticket that does not exist
    Fails with: There is no ticket "Webship test nothing" in the queue Webship site.
    Given I am a logged in user with the "developer" user
    When I open the ticket "Webship test nothing"
