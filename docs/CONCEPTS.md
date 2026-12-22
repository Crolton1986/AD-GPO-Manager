# AD Test OU Manager: concepts

Status: concepts agreed. No application code exists yet. Section 11 lists the
decisions; `design/prototype` shows the screens on sample data.

## 1. What we're building

A PowerShell tool with a local Pode web UI. An admin picks part of production,
and the tool builds a test copy of that OU structure with matching GPO links.
They then make test copies of the GPOs they want to change, and clean up
afterward.

The Python version assumed one company's layout and naming format. This version
moves those choices into a **profile** each company writes for itself. The safety
rules stay in code, where a profile can't reach them.

Nothing company-specific ships with the tool. Code, defaults, tests, sample data and
docs use made-up names and `example.com`. The tool gets the domain and username from
Windows at run time, and everything else from the profile, which stays out of the
repository.

## 2. Vocabulary

| Term | Meaning |
|---|---|
| Profile | A company's JSON rules: where test OUs go, how they're shaped and named, what's required |
| Boundary | An OU registered as a place the tool may write. Pinned by objectGUID as well as DN |
| Workspace | One test environment: the OUs, links and GPO copies built from one production source |
| Source | The production OU a workspace was built from. Always read-only |
| Change | One ticket and every GPO copy made for it. A workspace can hold several |
| Marker | A short tag the tool writes in AD on each object it creates. It's how any admin's copy of the tool recognizes that object |
| Run log | The local record of what this admin's copy of the tool did. Useful history, never proof of ownership |
| Plan | An ordered list of exact changes, built without writing anything |
| Run | One execution of an approved plan, with its results |

## 3. Invariants and policy

An invariant is hard-coded and has no setting. A policy belongs to the profile.
A policy can make the tool stricter, but no policy value can relax an invariant.

### Invariants

1. Every OU write lands inside a registered boundary. That includes linking and
   unlinking GPOs, which only works on test OUs.
2. Production GPOs are read and linked, never edited or deleted. A copy that's been
   made ready for production counts as one.
3. The tool never deletes a user, computer, group, or anything else it didn't
   create. It never moves any object, including OUs. There's no code path for
   either.
4. Deletes are never recursive. OUs go one at a time, deepest first.
5. An object is deleted only if it carries the tool's marker, and that marker names
   the object's own objectGUID.
6. Nothing is written without a plan that someone reviewed and approved.
7. Every write is read back from AD and compared before the next step starts.
8. If a check can't be completed, the answer is no. A timeout, access denied or
   unexpected object type counts as a failed check.

A boundary can't be the domain root, the Domain Controllers OU, or an ancestor of
either. It can't contain a domain controller or a critical system object. If the
OU at a boundary's DN no longer has the pinned GUID, writes stop until someone
registers it again.

### Policies

| Area | Examples |
|---|---|
| Placement | Boundary OUs, one area per admin / team / ticket, layout strategy |
| Naming | Templates for OUs and GPO copies, date format, maximum length |
| Tickets | Required or not, format, which operations need one |
| Source scope | OUs that may be cloned, OUs that never may, maximum depth and object count |
| GPO copies | Copy ACLs, copy WMI filter, disable or keep the original's link |
| Cleanup | Hold period, workspace expiry, whether a GPO backup is kept and for how long |
| Limits | Maximum changes per plan, how long an approved plan stays valid |

## 4. Layout strategies

Companies organize production differently, so the profile picks how a source maps
into the test area. Example source: `OU=Sales,OU=Office,OU=Workstations`.

| Strategy | Result | Fits |
|---|---|---|
| `mirror` | Rebuilds the ancestors with their links, then the subtree | A separate `OU=Test`, when you want the same chain as production. This is what the Python version did |
| `flatten` | Rebuilds only the subtree, and puts the ancestors' effective links on its top OU | A separate test root, when deep trees are a nuisance |
| `sibling` | Builds under a test OU inside the production branch, such as `OU=Test,OU=Workstations` | Companies that keep test next to production. Ancestor policy is inherited naturally |

`flatten` has to reorder links. Non-enforced links favor the nearest OU, while
enforced links favor the farthest, so the planner computes the effective order and
the parity check confirms it.

`sibling` needs one boundary per branch. Each is registered individually; a
wildcard such as "any OU named Test" isn't accepted, because someone could create
one.

### Parity, and what it can't prove

After a build, the tool compares effective GPO links, order, enforcement and Block
Inheritance between source and workspace. The report has to be honest about
things that can still differ:

- Group Policy Preferences items targeted at a specific OU won't match the clone.
  The planner scans for these and lists them.
- OU permissions aren't cloned, so delegation differs. A computer moved into a
  test OU may also be unable to update its LAPS password.
- If Entra Connect filters by OU, moving a synced user or device into an unsynced
  test OU can remove it from Entra ID. The UI warns about this before anyone
  moves an account.

## 5. The profile

Profiles are created, edited, imported and exported in the UI. Nobody needs to open
a file. Behind the forms, a profile is stored as JSON and checked against a schema
on every save and load. It is never a `.ps1` file, and no value is ever executed or expanded as PowerShell. Anyone who could edit a script
profile could run code as a domain admin.

What the UI saves looks like this:

```json
{
  "schemaVersion": 1,
  "name": "Example profile",
  "boundaries": [
    { "id": "main", "dn": "OU=Test,DC=example,DC=com", "guid": "set at registration" }
  ],
  "placement": {
    "strategy": "mirror",
    "workspacePath": ["{Username}", "{Ticket}"]
  },
  "source": {
    "allow": ["OU=Company,DC=example,DC=com"],
    "deny": ["OU=Tier0,OU=Company,DC=example,DC=com"],
    "maxDepth": 8,
    "maxOUs": 200
  },
  "naming": {
    "gpoCopy": "TEST-{Ticket}-{Name}-{Date}",
    "gpoProduction": "{Scope}-{Name}-{Date}",
    "dateFormat": "yyyyMMdd",
    "tokens": [
      { "name": "Site", "type": "fixed", "value": "HQ" },
      { "name": "Team", "type": "list", "value": ["Desktop", "Server"] }
    ],
    "scope": { "computer": "C", "user": "U", "both": "CU" }
  },
  "ticket": { "requiredFor": ["build", "copyGpo", "cleanup"], "pattern": "^CHG\\d{7}$" },
  "gpoCopy": { "copyAcl": true, "copyWmiFilter": true, "originalLink": "disable" },
  "cleanup": { "holdDays": 14, "expireAfterDays": 90, "backupGpo": true }
}
```

Every `{Date}` uses the profile's one date format, in test and production names
alike. With `yyyyMMdd`, December 22, 2026 is `20261222`. In a test name it's the day
the copy was made; in a production name it's the day the GPO was made ready.
`{Scope}` is C, U or CU, from which halves of the GPO are enabled.

### One schema, one name per GPO

The profile defines the naming schema, and everyone uses it. There are two formats, one
for test copies and one for production, and no screen lets an admin type a different
one. That's what keeps names consistent across a team.

What's set on each GPO is the value of its variables:

- `{Name}`, which starts as the original's name without its prefix and date.
- Any custom list or typed token the schema uses.

They're filled in when the GPO is copied, can be changed until it's handed off, and are
stored in the copy's marker so every admin's tool shows the same thing.

With the schema `{Scope}-{Name}-{Date}`:

| Original | `{Name}` | Production name, on December 22, 2026 |
|---|---|---|
| `CU-Web Browser-20250602` | Web Browser | `CU-Web Browser-20261222` |
| `C-Workstation Security-2025` | Workstation Security | `C-Workstation Security-20261222` |

An original that doesn't follow the schema gets a name that does, once its copy is made
ready. The original itself is never renamed.

Splitting an existing name into prefix, name and date is a guess. A bare year is the
risky case, since `2025` could be a date or a product version, so the tool points it
out and asks the admin to check. Two GPOs can't end up with the same name. A production
name already in use blocks Get ready until `{Name}` is changed.

### Sharing a profile

One person sets up the profile and exports it. Everyone else imports the file on their
own machine. An import is checked field by field, shows what differs from the current
profile, and isn't used until it's saved. Unknown fields are refused. The boundary's
GUID is checked against the live domain before the profile can be used.

Nothing stops an admin from editing their own copy, so the schema is a team agreement,
not a lock. The tool makes a mismatch visible instead:

- Every profile shows a fingerprint of its contents. Matching fingerprints mean
  matching profiles.
- Every workspace and GPO copy records the fingerprint it was made with. The tool
  points out any that were made with a different one.

### Tokens

The Profile screen lists every token, where its value comes from and what it looks
like today. Nobody should have to guess or read code. Each name field shows the
tokens it accepts as buttons that insert them.

| Kind | Tokens | Value |
|---|---|---|
| Built in | `{Ticket}` `{Name}` `{Date}` `{Scope}` `{Username}` `{SourceOU}` | Worked out by the app |
| Custom, fixed | Such as `{Site}` | Always the same text |
| Custom, list | Such as `{Team}` | Picked from the company's list when building or copying |
| Custom, typed | Anything | Typed when building or copying |

Companies can define any number of custom tokens. If a name uses one that needs an
answer, the Build, Copy and Get ready screens ask for it. A token in use can't be
removed, and one that isn't defined blocks saving.

The date format is free text using PowerShell's own letters: `yyyy`, `yy`, `MMMM`,
`MMM`, `MM` and `dd`, with `-`, `_`, `.` or spaces between. It must include a year. The
labels for `{Scope}` can be changed too. When reading the date off an existing GPO
name, the tool tries the current format, then common older ones.

What stays fixed is that tokens are only ever text. They can't run a command or read
from AD. Values are limited to safe characters, OU names are DN-escaped, and ticket
patterns run with a timeout so a bad regex can't hang the app. The whole list is
defined once in Core and used by the naming code, validation and the screen.

A profile is validated in two passes: the JSON shape, then the live domain. Each
plan records the profile's hash, so editing the profile invalidates open plans.

First run is a wizard in the UI: detect the domain, choose a boundary, pick a strategy, set
naming, then preview the result for a real OU. The preview writes nothing.

## 6. What the tool can do to each thing

This says which actions exist at all. Section 9 covers who's allowed to run them.

| Entity | Create | Read | Update | Delete |
|---|---|---|---|---|
| Profile | Wizard or import | View, validate, export | Yes, versioned. Existing workspaces keep the version they were built with | Archive, only with no active workspaces |
| Workspace | Build from a source | Tree, parity, history | Owner, expiry, notes. Re-sync from source comes later | Two-stage cleanup |
| Test OU | As part of a build, or added by hand inside a workspace | Contents, links, marker | Rename, Block Inheritance | Two-stage cleanup, empty only |
| GPO link | On workspace OUs: a production GPO, or a copy this tool made | Order and flags | Order, enforced, enabled | Unlink, on workspace OUs. The GPO itself is untouched |
| GPO copy | From a linked GPO | Settings report, diff against original | Name, comment. Settings are edited in GPMC | Two-stage cleanup, backup first |
| Production OU / GPO | No | Yes | No | No |
| User / computer / group | No | Counted and listed as blockers | No | No |
| Run / audit record | Automatic | Yes | No | No |

Link and unlink previews show how many computers and users sit in or below the OU,
since the change affects them at their next policy refresh. An unlink records the
link's order and flags so it can be put back.

Update goes through the same plan, approval and verification as create and delete.

### Working on several GPOs at once

A **change** is one ticket plus the GPO copies made for it. The ticket is in each
copy's marker, so the tool can group copies whoever made them.

| Situation | How it works |
|---|---|
| Several GPOs, one ticket | Pick them all and copy them in one approved run. They're linked, switched and tracked together |
| Several tickets, tested together | Put them in one workspace. Each copy keeps its own ticket |
| Several tickets, tested apart | Build a workspace for each. Every workspace needs its own test computer, since a computer sits in only one OU |
| Two tickets changing the same GPO | Allowed, because the ticket is in the copy's name. The tool warns both ways. In one OU the second copy starts off, and switching to one turns the other off. If both are turned on, the higher link wins any setting they share |

Any copy, or a whole change, can be switched back to the original and forward again.
That shows which GPO caused a result without deleting anything.

The tool records the original's version when it's copied. If production changes
later, the copy is flagged "Original changed since", because promoting it as is would
undo that newer edit.

A finished change can be retired and purged by itself, with the same checks and hold
as a workspace, while the rest of the workspace stays in use.

The GPOs screen lists changes in progress, then every GPO attached to a test OU and
where. A workspace shows the GPOs under each OU, and what the selected OU inherits.

### Comparing a copy with production

`Get-GPOReport` exports any GPO as HTML or XML, and the tool uses both.

- **Differences** comes from the XML, compared setting by setting. It shows three
  values: when copied, production now, and the test copy. That separates what you
  changed from what someone changed in production since. The tool saves the first
  report when it makes the copy; without it, only the other two are compared.
- **Full reports** shows the two HTML reports side by side, the same ones GPMC makes.
  They contain scripts, so they load in a sandboxed frame with scripts off.

GUIDs, timestamps, version numbers and links always differ, so they're listed apart
from settings. Security filtering, delegation, the WMI filter and enabled halves are
compared too. If the tool finds a section it can't read, it shows the raw difference
and says so. It never reports a match it couldn't check.

### Getting a copy ready for production

The tool prepares a GPO for production but never links it there.

Before it can be made ready: the differences have been reviewed, any newer production
edit has been dealt with, the new name is free and valid, filtering matches
the original, and the AD and SYSVOL versions agree.

The run backs up the copy, renames it using the production schema, removes any cleanup
group added to its permissions, and puts the ticket and the name of the GPO it
replaces in the Comment. The marker changes to "handed over". It's the same GPO, so
what was tested is exactly what goes live.

The admin then gets a handoff sheet: the production OUs where the current GPO is
linked, with position and enforcement, and the steps to follow in GPMC. The old GPO
stays in place with its link off, as the way back.

After handoff the tool won't edit or delete the GPO, and purging the workspace leaves
it alone. "Back to testing" reverses the rename, only while nothing outside the
workspace links to it.

### Approvals through Git (optional)

Off by default. When a repo is connected, a GPO can't be made ready for production
until a pull request with exactly that content has been approved and merged. The
profile moves into the repo too, and changing it takes a pull request.

```
profile.json
gpos/<scope>-<name>/
  report.xml      from Get-GPOReport, cleaned up so diffs show only real changes
  backup/         from Backup-GPO, for restoring
  info.json       ticket, who submitted it, which GPO it replaces, content hash
```

The report is for people to review. It can't be turned back into a GPO, which is why
the backup sits next to it. The folder name leaves out the date, so a pull request
shows the new version against the one it replaces.

1. **Submit for review** exports every copy under one ticket and pushes a branch,
   `change/<ticket>`. One ticket is one pull request.
2. The admin opens the pull request in their Git service, and someone else approves it.
3. The app fetches `main` and compares content hashes. A match unlocks Get ready.
4. Editing a copy after approval changes its hash and locks it again.

The hash covers settings, security filtering, the WMI filter and enabled halves. It
leaves out names, comments, GUIDs, dates, links and the cleanup group, since Get ready
changes some of those itself.

**The app uses only plain Git:** it pushes branches and reads `main`. It has no API
tokens and never approves or merges, so any Git server works. Who may approve is
enforced by branch rules there: no direct pushes to `main`, an approval from someone
other than the author, and approvals reset by new commits. The app can't check those
rules, so the setup screen lists them.

**It monitors production.** The app compares production GPOs with `main` and lists any
that differ. A newly merged version that isn't live yet is shown as pending, not as an
unapproved change. The app reports and never corrects production. It can't stop someone
editing in GPMC; it can only make sure that gets noticed.

**Merging deploys nothing.** Linking in production is still done by a person.

**Two tickets can't merge the same GPO.** Parts of a backup are binary, so a Git merge
would produce something nobody tested. If `main` has moved on since a copy was made,
that copy is flagged and the change is redone on top of the newer version.

Risks and controls:

| Risk | Control |
|---|---|
| GPO backups show how security is configured | A private repo used only for this. The app refuses one it can read without signing in |
| Old GPOs may hold recoverable passwords | Exports are scanned first, and a hit blocks the push |
| A repo address that runs a command | Only `https://` and SSH addresses. Hooks, submodules and filters are off |
| Bad files in the repo | Everything read from it goes through the same checks as an import |
| Stored credentials | Git's own credential manager on the admin account. The app stores none |

## 7. How a run works

1. **Preflight.** PowerShell version, modules, GroupPolicy worker, permissions, boundary GUIDs, no unfinished runs. One
   domain controller is picked and used for the whole run, so replication lag
   can't produce a stale answer.
2. **Plan.** Reads AD and produces exact steps with before and after values.
3. **Approve.** The browser sends back only the plan ID and fingerprint. The
   server rebuilds the plan from live AD and refuses if anything changed.
   Destructive plans also require typing the workspace name.
4. **Execute.** For each step: record the intent, recheck the guard, write, read
   back, compare, record the result.
5. **Verify.** Read the whole workspace again and compare it to the plan. A run is
   "Verified" only if this passes, otherwise "Needs attention".

One run at a time, held by a lock.

If a build or copy step fails, the tool rolls back only the objects that run
created, using the same delete checks as cleanup. If a cleanup step fails, it
stops; there is nothing safe to undo.

Intent is recorded before each write, so a crash leaves evidence. On the next start
the app is read-only until the unfinished run is reconciled against AD.

## 8. Cleanup

This is the riskiest feature, so it has two stages with a wait between them.

**Retire** disables the workspace's GPO links and marks it retired. It's fully
reversible. It is refused while accounts are inside, since disabling links would
change policy on live machines.

**Purge** becomes available after the hold period. It needs a fresh plan and a new
approval; approving a retire never approves a purge.

Before purging, every item must pass:

| Check | OU | GPO copy |
|---|---|---|
| Inside a boundary, and not the boundary itself | yes | n/a |
| Marker present, and it names this object's own GUID | yes | yes |
| Hold period is over | yes | yes |
| Contains nothing except OUs that are also in this plan | yes | n/a |
| No links outside this workspace, checked across the domain and sites | n/a | yes |
| Backup written and readable | structure snapshot | `Backup-GPO` |

"Contains nothing" means any object, not just users, computers and groups.
Contacts, printers, shared folders and service accounts all block it. The UI names
each blocker and leaves it for the admin to move. There's no force button.

The checks are repeated right before each delete. A computer could still be moved
in during the gap between the last check and the delete. Because the delete isn't
recursive, the domain controller itself refuses to delete an OU with a child.
The Python version used `Remove-ADOrganizationalUnit -Recursive` and had no such
backstop.

Accidental-deletion protection stays on until an OU's own step, then goes back on
if the delete fails. Preflight warns if the AD Recycle Bin is off.

Objects without a valid marker can't be deleted by the tool and are removed by hand
in ADUC. That includes test OUs built by the Python version. Expired workspaces are
flagged for review; nothing is ever cleaned up on a timer.

### The marker

Any admin can clean up any workspace, as long as their profile includes its boundary
and AD gives them the rights. The marker makes that possible because it lives in AD
instead of on the laptop of whoever built the workspace.

It holds the workspace ID, the object's own GUID, who created it and when. Retiring
adds the retire date and which links were enabled, so another admin can see the hold
period and can undo the retire. On OUs it goes in `adminDescription`; on GPO copies
it goes in the Comment, after the ticket. Length limits need checking in the lab.

The GUID matters most for GPOs. If someone duplicates a test copy in GPMC and its
Comment comes along, the duplicate has a different GUID, so the tool won't treat it
as its own. If someone promotes a test copy by linking it in production, the check
for outside links blocks the delete.

A marker isn't proof against a malicious admin, since anyone who can edit an OU can
write one. The other checks still apply: a marked OU outside the boundary, or with
anything unexpected inside, isn't deleted.

When the workspace was built by someone else, the approval screen says so by name.
GPO rights can also get in the way. A delegated admin can usually delete only GPOs
they created, so a profile can name an admin group that gets edit rights on every
copy. Preflight checks this before a retire, not halfway through a purge.

## 9. Security

Running locally doesn't make it safe. A web server running as a domain admin is a
target for other processes, other users on a shared jump box, and any website open
in the admin's browser.

| Threat | Control |
|---|---|
| Another user or process calls the local port | Bind to 127.0.0.1 and require a session on every route except the static page and launch exchange. The launcher opens the browser with a single-use token that expires in seconds |
| A website sends requests to localhost | The session travels in a request header, not a cookie, so browsers never attach it automatically. `Origin` must match on writes, and a missing one is refused |
| DNS rebinding | `Host` must be the exact address and port |
| Hostile names in AD, such as an OU containing HTML | The page renders data as text only, with a strict Content Security Policy and no CDN |
| PowerShell or LDAP injection | No `Invoke-Expression`. Values are passed as parameters; filters and DNs go through one escaping module |
| Tampered code or profile | Signed scripts, a pinned Pode version shipped with the app, profile hash on every plan |
| Tampered history | Append-only log, each entry hashed with the previous one. This reveals edits but can't prevent them, so entries can also go to the Windows Event Log |
| Tool left running | Idle timeout stops the server |

The Python version had no session check and allowed requests with no `Origin`. On
a shared jump box, that let any logged-in user act as the admin running the tool.

Pode 2.14's session cookies have no `SameSite` option, which is another reason to
use header sessions.

### Signing in

The tool has no accounts, roles or password form of its own. Windows does the sign-in, and
AD decides what that account can do.

1. The admin starts the launcher from their normal desktop session.
2. It asks which admin account to use, then starts the server through Windows
   `runas`. Windows prompts for the password or smart card.
3. The server runs as the admin account. The browser opens as the normal user, so
   nobody browses the web as a domain admin.
4. The UI always shows the account and domain controller in use. Signing out stops
   the server.

A password form in the web page was considered and rejected. The GroupPolicy
cmdlets have no `-Credential` parameter and always run as the process owner, so the
app would have to hold an admin password and start another process with it. It
would also lock out anyone who signs in with a smart card.

What this requires:

- The launcher creates the single-use token and gives the server only its hash,
  because command lines can be visible to other processes.
- The install folder must not be writable by the normal account. Otherwise anything
  running as that user could change code that then runs as an admin. Preflight
  refuses to start if it is.
- Profiles and the run log live in the admin account's own folder.
- If `runas` is blocked, or the launcher is already running as the admin account,
  the server prints its address instead of opening a browser as that account.
- Malware already running in the normal session could still tamper with the browser.
  Companies that worry about that should run the tool from a dedicated admin
  workstation.

### Least privilege

The best guard is one our bugs can't get past. The recommended setup is a delegated
account with rights to manage OUs and links **only under the boundary**, plus
membership in Group Policy Creator Owners. AD then refuses a production write even
if our code tries one. Preflight shows a warning when run as Domain Admin. Whether
`Copy-GPO -CopyAcl` works fully with those rights needs testing in a lab.

## 10. Technical shape

- **PowerShell 7.6 or later,** enforced with `#Requires`. 7.6 is the current LTS,
  supported until November 2028. 7.4 and 7.5 both left support on November 10, 2026.
- **ActiveDirectory module,** loaded natively in PowerShell 7. That needs RSAT on
  Windows 10 1809 / Server 2019 or later.
- **GroupPolicy module,** run in a worker (see below).
- **Pode 2.14.2,** bundled. It ships a .NET 10 build, which is what 7.6 runs on.
- **Front end:** static HTML, CSS and plain JavaScript over a JSON API. No Node, no
  build step.
- **Storage:** JSON files under `%LOCALAPPDATA%`, readable only by the current
  user. No database module.
- **Tests:** Pester, against a fake in-memory directory, so logic runs without a
  domain. A static test fails the build if banned commands appear, including
  `-Recursive`, `Move-ADObject`, `Remove-ADObject`, `Remove-ADComputer`, `Remove-ADUser` and
  `Invoke-Expression`.

```
src/
  Start-ADTestOU.ps1      launcher
  Core/                   DN handling, profile, naming, planners. No AD calls
  Guard/                  invariants. Small, no dependency on the profile
  Directory/              Real and Fake providers behind one interface
  Worker/                 GroupPolicy functions, run in 5.1
  Engine/                 executor, verification, run log
  Web/                    Pode routes and static files
lib/Pode/                 pinned copy
build/                    test, sign, zip
tests/
```

Only the Engine can call a provider's write functions, and it always goes through
the Guard. Routes can create and approve plans but can't write to AD.

### The GroupPolicy worker

Microsoft lists GroupPolicy as untested in PowerShell 7. It loads through a
compatibility layer that runs it in a background Windows PowerShell 5.1 process
and passes back copies of objects instead of live ones. Admins have reported
`Get-GPInheritance` returning strings where 5.1 returns link objects. A tool that
verifies link order can't rely on that.

So the app runs entirely in PowerShell 7 and starts one 5.1 worker process for
Group Policy calls only. The worker has a short fixed list of functions, such as
"copy this GPO" and "read links on this OU". Each one works with live objects
inside the worker and returns plain values. It never accepts script text, and it
repeats the Guard check before a write. 5.1 is part of Windows, so there's nothing
extra to install.

### Packaging

PyInstaller, the Python environments and the npm build all go away. The build
script runs the tests, collects `src/` and the pinned `lib/Pode/`, signs every
script, and writes a versioned zip with a hash list. There's no exe, which also
removes the antivirus false positives the old build warned about. The fake
directory still ships so anyone can try the tool with `-Fake`, and the console
window stays visible so startup errors are readable.

### Screens

Every task happens in the UI; the launcher is the only thing run by hand.

Setup wizard, Workspaces, GPOs, Compare, Get ready for production, Approvals, Build (pick source, preview, approve), Workspace detail
(tree with ORIGINAL and COPY markers, link and unlink, parity), Cleanup, Runs,
Profiles.

### Build order

1. Core, Guard, fake directory, tests
2. Engine, with plan, verify, rollback and crash recovery
3. Pode shell, session security, read-only screens
4. Build and Copy GPO
5. Retire and Purge
6. Real AD provider, checked in a lab domain
7. Git approvals

The real provider comes late so that everything that decides *whether* to write is
tested before anything *can*.

## 11. Decisions

- PowerShell 7.6 or later.
- The tool never moves objects. Links change only on test OUs.
- Profiles are managed in the UI, exported by one person and imported on each machine.
  Fingerprints show when two don't match.
- Windows handles sign-in. There is no user management in the app.
- Ownership is a marker in AD, so any admin with the rights can clean up. Run logs
  stay local to each admin.
- `mirror` and `sibling` layouts ship first, `flatten` later.
- Copies are compared with production, then renamed and handed off. The tool never
  links to production.
- The profile defines the naming schema and no screen can override it. Each GPO
  stores only the values for its variables.
- Git approvals are optional. When on, Get ready needs a merged pull request that
  matches the GPO's content, and the profile comes from the repo.
- One date format per profile, `yyyyMMdd` by default.
- 14-day hold by default, never less than 1.

Still to prove in a lab: whether report hashes stay stable between exports,
which report sections the comparison can read,
`Copy-GPO -CopyAcl` with delegated rights, marker length
and where it's writable, and the `runas` launch.
