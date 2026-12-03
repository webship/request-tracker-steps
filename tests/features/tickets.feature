@tickets
Feature: Tickets
  A requester creates a ticket; a developer takes a ticket, replies to it and comments on it, sets its custom field and
  takes it through its statuses, and gives a ticket to someone else. What a scenario makes goes after it.

  Scenario: A requester creates a ticket, which is new and theirs
    Given there is no ticket "Webship test created"
    And I am a logged in user with the "requester" user
    When I create a ticket "Webship test created" with the message "The page title shows the old name."
    Then the status of the ticket should be "new"
    And the requestors of the ticket should include "requester"
    And the owner of the ticket should be "Nobody in particular"

  Scenario: A developer works a ticket
    Given there is a ticket "Webship test work"
    And I am a logged in user with the "developer" user
    When I open the ticket "Webship test work"
    And I take the ticket
    Then the owner of the ticket should be "Developer Test"
    When I reply "Checked on the test site" to the ticket
    Then the ticket should show the reply "Checked on the test site" by "developer"
    And the status of the ticket should be "open"
    When I comment "The form forgets the field" on the ticket
    Then the ticket should show the comment "The form forgets the field" by "developer"
    When I set the custom field "Area" of the ticket to "Back end"
    Then the custom field "Area" of the ticket should be "Back end"
    When I set the status of the ticket to "resolved"
    Then the status of the ticket should be "resolved"

  Scenario: A ticket given to someone else
    Given there is a ticket "Webship test owner"
    And I am a logged in user with the "developer" user
    When I open the ticket "Webship test owner"
    And I give the ticket to "owner"
    Then the owner of the ticket should be "Owner Test"

  Scenario: The sample ticket's people, links and custom field
    Given I am a logged in user with the "developer" user
    When I open the ticket "The upload error page has no way back"
    Then the status of the ticket should be "stalled"
    And the owner of the ticket should be "developer"
    And the requestors of the ticket should include "owner"
    And the ticket should depend on "Attachments larger than 2 MB fail"
    And the custom field "Area" of the ticket should be "Interface"
