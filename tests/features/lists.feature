@lists
Feature: The tickets of a queue, mine, and the search
  The active tickets of the queue, the tickets an account owns, and a search; a resolved ticket leaves the lists.

  Scenario: The queue's list shows an active ticket, and leaves it once it is resolved
    Given there is a ticket "Webship test list"
    And I am a logged in user with the "developer" user
    When I open the tickets of the queue "Webship site"
    Then the ticket list should show "Webship test list"
    And the ticket list should show "The login page does not keep the user name"
    And the ticket list should not show "Attachments larger than 2 MB fail"
    When I open the ticket "Webship test list"
    And I set the status of the ticket to "resolved"
    And I open the tickets of the queue "Webship site"
    Then the ticket list should not show "Webship test list"

  Scenario: A search finds the active tickets that hold its words
    Given I am a logged in user with the "developer" user
    When I search for "user name"
    Then the ticket list should show "The login page does not keep the user name"
    When I search for "Webship nothing matches this"
    Then the ticket list should be empty

  Scenario: The tickets an account owns
    Given I am a logged in user with the "developer" user
    When I open the tickets I own
    Then the ticket list should show "The login page does not keep the user name"
    And the ticket list should not show "Exported reports have no date"
