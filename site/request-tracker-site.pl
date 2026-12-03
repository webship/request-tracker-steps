#!/usr/bin/env perl
# Written by the Webship Workspace's Request Tracker plugin (webship/workspace-request-tracker): the site's
# administrator, its queues with their groups and rights, its accounts, their auth tokens, its sample tickets, through
# RT's own objects, in its container on Perl's command line:
#   perl request-tracker-site.pl <verb> < <JSON on its input>
#
# The builder runs them in this order: admin, queue, accounts, sample.
#
#   admin     {"login", "password", "realname", "email"}: the Workspace's account, privileged and SuperUser, made or
#             brought back to these values
#   queue     {"queue", "private", "description", "groups": {"owners", "developers", "requesters", "viewers"},
#             "custom_field": {"name", "values": [...]}}: the two queues (the sample one, and a private one only its
#             owners and developers see), the four groups with their rights on them, and a custom field of the sample
#             queue; made when they are not there, the rights given again
#   accounts  {"groups": {...}, "accounts": [{"login", "password", "realname", "email", "role"}]}: each account made,
#             or brought back to these values and enabled, privileged, in the group of its role and in no other of
#             the four. An owner administers the queues and works every ticket; a developer works them; a requester
#             creates tickets and sees and answers its own; a viewer sees the sample queue's tickets and changes none
#   token     {"login", "name"}: a new auth token of the account under that name (one of the same name is removed
#             first), printed
#   sample    {"queue", "private", "custom_field", "tickets": [...]}: the sample tickets, once (see sample() below)
#   cancel    {"accounts": [...]}: the accounts disabled; nothing else changes
#   counts    {}: the site's tickets, active tickets, replies, comments, attachments, accounts and queues, as JSON
#   list      {}: the accounts (SuperUser, groups, disabled) and the queues with their tickets
#   tidy      {}: what a test run left: its tickets ("Webship test …"), removed with RT's own shredder
#
# What it reads, accounts and their passwords, comes on its input, never on a command line. RT's own checks apply:
# a refusal of RT's ends the verb with its message and the exit code 1.
use 5.26.0;
use strict;
use warnings;

my $ROOT;
BEGIN { $ROOT = $ENV{RT_ROOT} || '/opt/rt6'; }
use lib ("$ROOT/local/lib", "$ROOT/lib");

use RT;
use JSON::PP;
use MIME::Entity;

RT::LoadConfig();
RT::Init();

my $SYSTEM = RT->SystemUser;

sub site_fail { print STDERR 'request-tracker-site.pl: ', $_[0], "\n"; exit 1; }
sub need { my ($ok, $msg) = @_[0, 1]; site_fail("$_[2]: $msg") unless $ok; return $ok; }

sub site_user {
  my ($login, $as) = @_;
  my $user = RT::User->new($as || $SYSTEM);
  $user->Load($login // '');
  return $user->id ? $user : undef;
}

sub as_user { my ($user) = @_; return RT::CurrentUser->new($user); }

# An account made, or brought back to these values and enabled; privileged, so it has RT's own interface.
sub site_account {
  my ($in) = @_;
  for my $key (qw(login password realname email)) {
    site_fail("an account needs its $key") unless defined $in->{$key} && length $in->{$key};
  }
  my $user = site_user($in->{login});
  if (!$user) {
    $user = RT::User->new($SYSTEM);
    my ($id, $msg) = $user->Create(Name => $in->{login}, RealName => $in->{realname}, EmailAddress => $in->{email},
      Privileged => 1, Password => $in->{password});
    site_fail("the account $in->{login} could not be made: $msg") unless $id;
  }
  else {
    $user->SetRealName($in->{realname}) if ($user->RealName // '') ne $in->{realname};
    $user->SetEmailAddress($in->{email}) if ($user->EmailAddress // '') ne $in->{email};
    $user->SetPrivileged(1) unless $user->Privileged;
    $user->SetDisabled(0) if $user->Disabled;
    # A new password only when it differs: it would end the account's sessions.
    if (!$user->IsPassword($in->{password})) {
      my ($ok, $msg) = $user->SetPassword($in->{password});
      site_fail("the password of $in->{login} could not be set: $msg") unless $ok;
    }
  }
  return $user;
}

sub admin {
  my ($in) = @_;
  my $user = site_account($in);
  $user->PrincipalObj->GrantRight(Right => 'SuperUser', Object => RT->System) unless $user->HasRight(Right => 'SuperUser', Object => RT->System);
  site_fail($user->Name . ' is not a SuperUser after the change') unless site_user($user->Name)->HasRight(Right => 'SuperUser', Object => RT->System);
  say 'The administrator is ', $user->Name, '.';
}

sub site_queue {
  my ($name, $description) = @_;
  my $queue = RT::Queue->new($SYSTEM);
  $queue->Load($name);
  return $queue if $queue->id;
  my ($id, $msg) = $queue->Create(Name => $name, Description => $description);
  site_fail("the queue $name could not be made: $msg") unless $id;
  return $queue;
}

sub site_group {
  my ($name, $description) = @_;
  my $group = RT::Group->new($SYSTEM);
  $group->LoadUserDefinedGroup($name);
  return $group if $group->id;
  my ($id, $msg) = $group->CreateUserDefinedGroup(Name => $name, Description => $description);
  site_fail("the group $name could not be made: $msg") unless $id;
  return $group;
}

# The rights of each role on a queue. Requestors (a role of each ticket) see and answer their own tickets.
my @SEE = qw(SeeQueue ShowTicket ShowTicketComments SeeCustomField);
my @WORK = (@SEE, qw(CreateTicket ReplyToTicket CommentOnTicket ModifyTicket OwnTicket TakeTicket StealTicket Watch ModifyCustomField));
my %RIGHTS = (
  owners     => [@WORK, qw(AdminQueue DeleteTicket WatchAsAdminCc ModifyQueueWatchers ShowOutgoingEmail)],
  developers => [@WORK],
  requesters => [qw(SeeQueue CreateTicket SeeCustomField ModifyCustomField)],
  viewers    => [@SEE],
);

sub grant {
  my ($principal, $object, @rights) = @_;
  for my $right (@rights) {
    next if $principal->HasRight(Right => $right, Object => $object);
    my ($ok, $msg) = $principal->GrantRight(Right => $right, Object => $object);
    site_fail("the right $right could not be given: $msg") unless $ok;
  }
}

sub groups_of {
  my ($in) = @_;
  my $g = $in->{groups} || {};
  for my $role (keys %RIGHTS) { site_fail("no $role group named") unless $g->{$role}; }
  return map { $_ => site_group($g->{$_}, "The $_ of the queue " . ($in->{queue} // '') . '.') } keys %RIGHTS;
}

sub queue {
  my ($in) = @_;
  site_fail('no queue named') unless $in->{queue} && $in->{private};
  my $queue = site_queue($in->{queue}, $in->{description} || $in->{queue});
  my $private = site_queue($in->{private}, "Only the owners and developers of $in->{queue} see this queue.");
  my %groups = groups_of($in);
  for my $role (keys %RIGHTS) {
    grant($groups{$role}->PrincipalObj, $queue, @{$RIGHTS{$role}});
    grant($groups{$role}->PrincipalObj, $private, @{$RIGHTS{$role}}) if $role eq 'owners' || $role eq 'developers';
  }
  # Requestors see and answer their own tickets of the sample queue.
  my $requestor = $queue->RoleGroup('Requestor');
  $requestor = RT::Group->new($SYSTEM), $requestor->LoadRoleGroup(Object => $queue, Name => 'Requestor') unless $requestor && $requestor->id;
  grant($requestor->PrincipalObj, $queue, qw(ShowTicket ReplyToTicket));
  if (my $cf_in = $in->{custom_field}) {
    my $cf = RT::CustomField->new($SYSTEM);
    $cf->LoadByName(Name => $cf_in->{name}, LookupType => RT::Ticket->CustomFieldLookupType);
    if (!$cf->id) {
      my ($id, $msg) = $cf->Create(Name => $cf_in->{name}, Type => 'Select', MaxValues => 1, LookupType => RT::Ticket->CustomFieldLookupType,
        Description => 'The part of the site a ticket is about.');
      site_fail("the custom field $cf_in->{name} could not be made: $msg") unless $id;
      my $sort = 0;
      $cf->AddValue(Name => $_, SortOrder => ($sort += 10)) for @{$cf_in->{values} || []};
    }
    $cf->AddToObject($queue) unless $cf->IsOnlyGlobal || $cf->IsAdded($queue->id);
  }
  say 'The queue ', $queue->Name, ' and the private queue ', $private->Name, ', with the groups ', join(', ', map { $groups{$_}->Name } sort keys %groups), '.';
}

sub accounts {
  my ($in) = @_;
  my %groups = groups_of($in);
  for my $row (@{$in->{accounts} || []}) {
    my $role = $row->{role} // '';
    my %by_role = (owner => 'owners', developer => 'developers', requester => 'requesters', viewer => 'viewers');
    my $mine = $by_role{$role} or site_fail("no role '$role' (" . join(', ', sort keys %by_role) . ')');
    my $user = site_account($row);
    for my $key (keys %groups) {
      my $group = $groups{$key};
      my $in_it = $group->HasMember($user->PrincipalObj);
      if ($key eq $mine && !$in_it) { my ($ok, $msg) = $group->AddMember($user->id); site_fail("$row->{login} could not join " . $group->Name . ": $msg") unless $ok; }
      if ($key ne $mine && $in_it) { $group->DeleteMember($user->id); }
    }
    say 'The account ', $user->Name, " ($role): ", $groups{$mine}->Name;
  }
}

sub token {
  my ($in) = @_;
  my $user = site_user($in->{login} || '');
  site_fail("no active account '" . ($in->{login} || '') . "'") unless $user && !$user->Disabled;
  my $name = $in->{name} || 'Webship Workspace';
  my $tokens = RT::AuthTokens->new($SYSTEM);
  $tokens->LimitOwner(VALUE => $user->id);
  while (my $old = $tokens->Next) { $old->Delete if ($old->Description // '') eq $name; }
  my $token = RT::AuthToken->new($SYSTEM);
  my ($id, $msg, $authstring) = $token->Create(Owner => $user->id, Description => $name);
  site_fail("no token could be made: $msg") unless $id && $authstring;
  say $authstring;
}

sub mime {
  my ($text, $file) = @_;
  my $entity = MIME::Entity->build(Type => 'text/plain', Charset => 'UTF-8', Data => [ $text ]);
  if ($file) {
    $entity->make_multipart('mixed');
    $entity->attach(Type => $file->{type} || 'text/plain', Filename => $file->{name}, Data => [ $file->{content} ], Disposition => 'attachment');
  }
  return $entity;
}

# The sample tickets, once: each {"subject", "queue" (the sample one unless "private"), "requestor", "content",
# "owner", "status", "cc": [...], "due", "area", "attachment": {"name", "content", "type"}, "depends_on": [positions],
# "refers_to": [positions], "worker", "replies": [{"author", "text", "comment"}]}, created by its requestor, taken by
# its owner, answered and commented on by the authors, then linked and moved to its status by its owner (or "worker").
sub sample {
  my ($in) = @_;
  my $queue = site_queue($in->{queue}, $in->{queue});
  my $private = site_queue($in->{private}, $in->{private});
  my $tickets = RT::Tickets->new($SYSTEM);
  $tickets->FromSQL("Queue = '" . $queue->Name . "' OR Queue = '" . $private->Name . "'");
  if ($tickets->Count) { say 'The sample tickets are there already.'; return; }
  for my $row (@{$in->{tickets} || []}) {
    for my $login ($row->{requestor}, $row->{owner} || (), @{$row->{cc} || []}, map { $_->{author} } @{$row->{replies} || []}) {
      site_fail("no account '" . ($login // '') . "'") unless site_user($login);
    }
  }
  my @made;
  for my $row (@{$in->{tickets} || []}) {
    my $requestor = site_user($row->{requestor});
    my $ticket = RT::Ticket->new(as_user($requestor));
    my %cf = ();
    if ($row->{area} && $in->{custom_field}) {
      my $cf = RT::CustomField->new($SYSTEM);
      $cf->LoadByName(Name => $in->{custom_field}, LookupType => RT::Ticket->CustomFieldLookupType);
      $cf{'CustomField-' . $cf->id} = $row->{area} if $cf->id;
    }
    my ($id, undef, $msg) = $ticket->Create(Queue => ($row->{private} ? $private : $queue)->id, Subject => $row->{subject},
      Requestor => [ $requestor->EmailAddress ], Cc => [ map { site_user($_)->EmailAddress } @{$row->{cc} || []} ],
      ($row->{due} ? (Due => $row->{due}) : ()), MIMEObj => mime($row->{content} || $row->{subject}, $row->{attachment}), %cf);
    site_fail("the ticket '$row->{subject}' could not be made: $msg") unless $id;
    push @made, $ticket;
    if (my $login = $row->{owner}) {
      my $owner = site_user($login);
      my $as = RT::Ticket->new(as_user($owner)); $as->Load($id);
      need($as->SetOwner($owner->id), "$login takes '$row->{subject}'");
    }
    for my $reply (@{$row->{replies} || []}) {
      my $as = RT::Ticket->new(as_user(site_user($reply->{author}))); $as->Load($id);
      need($reply->{comment} ? $as->Comment(Content => $reply->{text}) : $as->Correspond(Content => $reply->{text}), "the answer of $reply->{author} on '$row->{subject}'");
    }
    # Links and the status as the ticket's owner, else as the account named to work it.
    my $worker = site_user($row->{owner} || $row->{worker} || $row->{requestor});
    my $as = RT::Ticket->new(as_user($worker)); $as->Load($id);
    for my $pos (@{$row->{depends_on} || []}) { need($as->AddLink(Type => 'DependsOn', Target => $made[$pos - 1]->id), "the dependency of '$row->{subject}'"); }
    for my $pos (@{$row->{refers_to} || []}) { need($as->AddLink(Type => 'RefersTo', Target => $made[$pos - 1]->id), "the reference of '$row->{subject}'"); }
    if ($row->{status} && $row->{status} ne $as->Status) {
      need($as->SetStatus($row->{status}), "the status of '$row->{subject}'");
    }
    my $done = RT::Ticket->new($SYSTEM); $done->Load($id);
    say 'Ticket ', $id, ' (', $done->Status, ', ', $done->QueueObj->Name, '): ', $done->Subject;
  }
}

sub cancel {
  my ($in) = @_;
  for my $login (@{$in->{accounts} || []}) {
    my $user = site_user($login) or next;
    next if $user->Disabled || $user->HasRight(Right => 'SuperUser', Object => RT->System);
    $user->SetDisabled(1);
    say "$login can no longer log in.";
  }
}

sub counts {
  my $dbh = RT->DatabaseHandle->dbh;
  my $n = sub { my ($v) = $dbh->selectrow_array($_[0]); return $v + 0; };
  my @active = RT::Lifecycle->Load(Type => 'ticket')->Valid('initial', 'active');
  my $active = join(', ', map { $dbh->quote($_) } @active);
  print JSON::PP->new->canonical->encode({
    tickets     => $n->("SELECT COUNT(*) FROM Tickets WHERE Status <> 'deleted' AND id = EffectiveId"),
    active      => $n->("SELECT COUNT(*) FROM Tickets WHERE Status IN ($active) AND id = EffectiveId"),
    replies     => $n->("SELECT COUNT(*) FROM Transactions WHERE ObjectType = 'RT::Ticket' AND Type = 'Correspond'"),
    comments    => $n->("SELECT COUNT(*) FROM Transactions WHERE ObjectType = 'RT::Ticket' AND Type = 'Comment'"),
    attachments => $n->("SELECT COUNT(*) FROM Attachments WHERE Filename IS NOT NULL AND Filename <> ''"),
    accounts    => $n->("SELECT COUNT(*) FROM Users"),
    queues      => $n->("SELECT COUNT(*) FROM Queues WHERE Disabled = 0"),
  }), "\n";
}

sub site_list {
  my $users = RT::Users->new($SYSTEM);
  $users->LimitToPrivileged;
  $users->OrderBy(FIELD => 'id');
  while (my $user = $users->Next) {
    next if $user->Name eq 'RT_System';
    my $groups = $user->OwnGroups; my @names;
    while (my $g = $groups->Next) { push @names, $g->Name; }
    my $what = $user->HasRight(Right => 'SuperUser', Object => RT->System) ? 'SuperUser' : join(', ', sort @names) || 'in no group';
    $what .= ', disabled' if $user->Disabled;
    printf "  %-24s %-20s %s\n", $user->Name, $user->RealName // '', $what;
  }
  my $queues = RT::Queues->new($SYSTEM);
  $queues->UnLimit;
  while (my $q = $queues->Next) {
    my $t = RT::Tickets->new($SYSTEM); $t->FromSQL("Queue = '" . $q->Name . "'");
    my $a = RT::Tickets->new($SYSTEM); $a->FromSQL("Queue = '" . $q->Name . "' AND Status = '__Active__'");
    printf "  queue %s: %d tickets (%d active)\n", $q->Name, $t->Count, $a->Count;
  }
}

sub tidy {
  require RT::Shredder;
  my $tickets = RT::Tickets->new($SYSTEM);
  # Deleted tickets too (what a run deleted): RT reads this when it builds the query.
  $tickets->{allow_deleted_search} = 1;
  $tickets->FromSQL("Subject LIKE 'Webship test%'");
  my @gone = @{$tickets->ItemsArrayRef || []};
  if (!@gone) { say 'Nothing a test run left.'; return; }
  # One ticket at a time: the shredder given the whole search goes round it without end.
  for my $ticket (@gone) {
    my ($id, $subject) = ($ticket->id, $ticket->Subject);
    my $shredder = RT::Shredder->new;
    $shredder->PutObjects(Objects => $ticket);
    $shredder->WipeoutAll;
    say "Removed ticket $id: $subject";
  }
}

my $verb = $ARGV[0] || '';
my $input = do { local $/; <STDIN> } // '';
my $in = length $input ? eval { decode_json($input) } : {};
site_fail('its input is not JSON') unless ref $in eq 'HASH';
my %verbs = (admin => \&admin, queue => \&queue, accounts => \&accounts, token => \&token, sample => \&sample,
  cancel => \&cancel, counts => \&counts, list => \&site_list, tidy => \&tidy);
site_fail("no verb '$verb' (" . join(', ', sort keys %verbs) . ')') unless $verbs{$verb};
eval { $verbs{$verb}->($in); 1 } or do { my $e = "$@"; $e =~ s/ at \S+ line \d+\.?\s*\z//; site_fail($e); };
exit 0;
