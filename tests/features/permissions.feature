@permissions
Feature: What each account may do in the queues
  A requester sees and answers its own tickets only; a viewer sees the queue's tickets but neither replies nor creates
  one; the private queue is its workers' only.

  @js-off
  Scenario: A requester sees its own ticket, and is refused someone else's
    Given I am a logged in user with the "requester" user
    When I open the ticket "Exported reports have no date"
    Then the status of the ticket should be "new"
    And I should be refused the ticket "The upload error page has no way back"

  Scenario: A viewer reads a ticket but may not reply to it
    Given I am a logged in user with the "viewer" user
    When I open the ticket "The login page does not keep the user name"
    Then the status of the ticket should be "open"
    And I should not be able to reply to the ticket
    When I go to "/Ticket/Create.html"
    Then I should be refused with "Permission Denied"

  @js-off
  Scenario: The private queue is its workers' only
    Given I am a logged in user with the "viewer" user
    Then I should be refused the ticket "The release checklist of the site"
    Given I am a logged in user with the "developer" user
    When I open the ticket "The release checklist of the site"
    Then the owner of the ticket should be "owner"
