# CSRevision accounts and classes

Home, sign-in, registration, verification and password recovery stay public.
Courses, models, activities and tutorials require a current CSRevision session.
Opening a protected link sends a signed-out visitor to sign-in and returns
them to the requested page or activity afterwards.

## Serving revision pages

The Cloudflare Worker at `https://api.csrevision.org.uk` owns D1 and issues
sessions. Its build runs `node ../scripts/package-revision.mjs worker` from
`backend/`. This prepares the current revision pages in `.revision/` and
includes the 1.1 question bank only on its lesson. Keep `run_worker_first`
enabled. Only `GET /revision/<catalogued path>` with the expected origin and
a valid session gets a page. The Worker rejects expired or frozen accounts.
Responses have private, no-store caching. Signing out clears revision in open tabs.

GitHub Pages publishes entry pages at the original addresses. These contain
loading code and styles. The public build excludes lesson bodies, exercise data,
archived slides and narration. Results use a course index stripped of deck URLs.
Source files in the GitHub repository remain public. School Slides sharing
settings remain independent.

When changing a lesson body, concept, programme of questions or game bank,
deploy the matching Worker from the tested checkout before pushing to main.
The Pages job cannot deploy the Worker. Test the packaged entry pages against
the local Worker with a fictional class. Check direct entry, sign-out in another
tab, Back and the original deep link. Check the deployed site revision and
anonymous rejection on both the site and Worker after release.

## Accounts

The registration form collects first name, surname, email and a password. The
class code is optional. A wrong code leaves a working account with a chance to
retry. An email is a unique, case-insensitive username. Mailbox ownership is
unverified at registration. Keep each account’s email current because its
mailbox controls password recovery.

## Student email verification

The Worker sends a confirmation link after registration. Students have 30 days
from registration to verify the current address. The account page shows the
freeze and deletion deadlines in UK time. Both run from the same database
timestamp. Password resets and replacement links never extend either deadline.

At 30 days, sign-in and existing student sessions stop working. The student
can still request a link at `/resend-verification.html`. Signing in with the
correct password also shows this route and the deletion date. The email opens
`/verify-email.html`. Only selecting **Verify email** consumes the link.
Verification during the freeze preserves classes and scores and requires a
fresh sign-in. After 60 days without verification, the Worker refuses any
remaining links. Its five-minute schedule deletes up to 100 overdue students
per run along with dependent sessions, history, memberships and results.

Migration 0007 leaves the 15 original fictional classroom accounts outside the
deadline. Their verification dates stay empty. This exception belongs to the
existing accounts. A new account with a test address follows the deadlines
even though a .test mailbox cannot receive mail. Teachers are outside the
student policy. Check aggregate counts before and after applying the migration.
Never advance the clock or create test accounts in production to test deletion.

A changed address invalidates previous links. It triggers a new verification
period for a previously verified student. Correcting an unverified address
keeps the original deadline. D1 stores only token digests. Outstanding links
expire within 24 hours or at the deletion deadline, whichever comes first.
One successful confirmation revokes every remaining link. The sender allows
one new verification link per minute and five active links per student.

## Sign-in and password recovery

Cloudflare Turnstile protects registration, sign-in, verification requests and
password recovery. The Worker verifies
the hostname, action and single-use response with Cloudflare before checking a
password or requesting email. Four consecutive
incorrect passwords show a final-attempt warning. The fifth locks the address
for ten minutes across devices. An expired lock, successful sign-in or completed
self-service reset clears the count. Invalid challenges never spend attempts.

**Forgot password?** opens `/forgot-password.html`. The response is identical
for known and unknown addresses. The existing Cloudflare sending domain sends
from `no-reply@csrevision.uk`. Links return to `https://csrevision.org.uk/reset-password.html`.
Keep tokens in the fragment only and remove them immediately. No password,
token or email goes into diagnostics. D1 holds a token digest for 15 minutes.
Opening the link does not change credentials. Saving a new password revokes
every session and invalidates outstanding links. A teacher’s password or
email change also invalidates the links.

The Worker sends at most one reset link per minute and allows up to three
outstanding reset links per account. Password resets and verification share a
limit of 90 messages issued per UTC day.
Check Cloudflare Email Sending for aggregate delivery and suppression status.
Use a test inbox and Turnstile test keys only in isolated local previews.
Never replace the production key with a test key.
Confirm who owns a registration before using it for class administration.

The form requests a minimum of 15 characters. The browser derives a 256-bit key
with PBKDF2-SHA256 and 600,000 iterations. New credentials use a random
per-credential salt, so changing an address preserves the password. The
sign-in form requests this salt from `POST /login/salt`. Older accounts and
unknown addresses receive placeholders in the same format. Sign-in also
supports the original email-based derivation for older accounts.
This key is equivalent to a password. Treat it as a credential and never log it.
The Worker verifies it with a keyed HMAC, a per-user random salt and the user ID.
D1 stores the verifier, the salt, the user's profile, class data and hashed
session identifiers. Opaque session cookies are Secure, HttpOnly, host-only and
SameSite Strict with a 12-hour lifetime. Sign out removes the server session.
The API requires the canonical site origin for account requests. The public
health endpoint returns only readiness. Credentials, class codes, cookies,
class lists and request bodies must stay out of site assets, Git, logs and QA.

## Teacher access

All new accounts start as students. There is no public role selection.
An administrator must establish the teacher's identity independently and
confirm the account ID privately with the intended teacher using their own
authenticated session response. The page no longer displays an account ID.
Check that both that reference and the exact email match one row. Never grant
access by email alone, by signup order or by a class code. In the correct
Cloudflare D1 database, use the verified values as parameters for both statements
in a single transaction or batch. Revoke prior sessions as part of the grant.

```sql
UPDATE users SET is_teacher = 1 WHERE id = ? AND email = ?;
DELETE FROM sessions WHERE user_id = (SELECT id FROM users WHERE id = ? AND email = ?);
```

Sign in again. The account icon on the homepage and in class management opens
**Dashboard**, **Session history** and **Sign out**. Each card shows the teacher's class, student
count and current code. **View students** opens that register. Use **Manage
classes** to create a class or replace its code. Replacing a code invalidates
the previous code and retains members. In **Manage students**, a teacher can
use **Add student** with a registered student's email
without sending an invitation. Repeating the action keeps one membership. The
teacher can see only the registers for their classes. A student can see only
their own classes and can enter a code at registration or later.

In **Manage classes**, **Edit name** keeps the same class, code and register.
**Delete class** requires entering the current name exactly, including capitals
and spaces. The server checks the active class ID, owner and current name in
the write itself. Deletion removes the class, code and its memberships. Student
accounts and other classes are unaffected. Use disposable local classes when
checking this action.

## Student accounts

Only a designated administrator can open a student row in **Manage students**.
Migration 0003 creates an empty `student_managers` table. Restrict its entries
to independently verified administrator IDs with existing teacher access.
Class creation, enrolment and registration grant no account management rights.
The Worker checks the administrator, active class ownership, student membership,
student role and record version on every change. Reopen a stale register before
trying again.

**Save changes** updates first name, surname and sign-in email across classes.
Open **Set a new password** to replace the password. Older accounts with an
email-based credential need a new password the first time the email changes.
An email change or password reset ends existing student sessions. Editing
names alone keeps those sessions. **Delete student** requires the exact current
email and permanently removes the account, sessions and every class membership.
Test deletion only on disposable accounts in the isolated local database.

## Class codes

Only the owner receives codes from `POST /classes/cards`. Joining still uses
the original code hash. Migration 0002 adds a nullable encrypted copy for
display. AES-GCM binds each copy to its class and owner using a fresh nonce.
An older class with only a hash keeps working. Only save an existing code
after verifying its exact hash, active class and owner. Never silently replace
a class code while migrating or reading cards.

## Teacher markbook

Open Markbook from the teacher dashboard. The sheet starts with one column
per topic in a GCSE unit. Choose a heading for all seven scores, or choose
an activity to compare it across topics. Use the arrow keys to change the
selected cell and Enter to inspect a topic.

The teacher-only POST `/classes/markbook` reads one owned, active class and
one unit (1–8). It returns each member's name and latest completed scores
only. An unattempted activity is a dash. Zero is a real score. A topic is
the arithmetic mean of each completed activity's score divided by its own
maximum. Class averages give each scored student equal weight. Only
displayed percentages are rounded, including for the red (0–50), amber
(51–79) and green (80–100) bands.

**Written Test** on [topic 1.1](https://csrevision.org.uk/courses/gcse-computer-science/1-1-variables-constants-data-types-casting.html#test)
is set by the class owner from **1.1 Test** on the dashboard or the lesson.
**Set for class** assigns only students without an attempt. **Set again**
allows one more sitting after marking. Each assignment fixes four randomly
ordered three-mark questions, one variant per skill. One question is served
at a time. Next locks the answer and the last question submits the paper.

The test blocks clipboard actions. Hiding the page, activating another
CSRevision tab or leaving an open question flags it for the teacher and
makes that question worth zero. A fresh document cannot reuse the old
question ticket. These signals can also result from minimising the browser.
They do not establish intent. The teacher sees flags on refreshing the list.

[Messages](https://csrevision.org.uk/messages.html) is available in teacher navigation
and the account menu. The shared teacher account control includes a bell on
the homepage, revision pages, dashboard, class screens, markbook and history.
It turns red and counts unread completed tests. The header checks on entry,
when the tab becomes visible and every 30 seconds while visible. Outside
Messages the header requests only the count. Opening a paper from Messages
pauses checks until the review closes. The inbox lists the newest submissions
first. Ready and in-progress attempts stay out of the list.

The Worker checks the current visit and the owner of each active class.
The list contains the name, class, topic, submission time, review ID and status.
A review address uses `messages.html#review/<attempt-id>`. Session history receives
only the screen name. Opening the script from Messages or the class register
sets `teacher_read_at` on that submission. Opening the list alone leaves the
count unchanged. Each retake is a separate message. Marked papers remain
available and never count as unread. Removing membership removes its messages.

**Review** opens the answers. **Approve AI marking** makes one Workers AI
request for the non-void questions using the AI binding, the questions,
their criteria and written answers. Account identifiers and class details
are excluded. A fully void paper receives zero without inference. D1 checks
the teacher and completion state and stores the returned points. The total
goes directly to Messages, My results and the assigning class markbook.
The last mark stays during a retake. Deleting membership removes its scripts.

Apply migrations through 0010 and bind AI before deployment. The site reserves up
to 35 requests and 8,500 estimated Neurons per UTC day across teachers.
Failed calls count. Verify the [model rates](https://developers.cloudflare.com/workers-ai/platform/pricing/)
when changing the model or token limits. Other uses of the Cloudflare account
share its allowance. If marking fails, returns malformed data or reaches
the limit, the script stays submitted for retry. Never substitute a score.

**Quiz** on [topic 1.1](https://csrevision.org.uk/courses/gcse-computer-science/1-1-variables-constants-data-types-casting.html#quiz)
draws one question from each of ten pairs. Teachers can try it without a
student score. There is no teacher setup or live AI service. The protected
lesson contains prompts and controls. The Worker holds the answer key.
Students can revisit answers until they select **Submit quiz**. Closing an
unfinished attempt leaves the last mark intact.

The Worker checks the current visit and all ten answers at
`/activities/quiz/complete`. Each question earns one mark. A question with
several parts needs all parts correct. The response includes an explanation
for each question. Only the latest total and completion time go into the
existing Quiz result for each active class. Test remains separate.

**Shoot the answer** on topic 1.1 draws two random questions from each of five
sets. The first question and the instructions stay visible until the learner
presses Start. The same question then opens for play without a timed delay.
A correct bird earns one point. Each question has one shot and the whole
round shares two additional shots. A missed question earns zero. Students can
pause, use the letter keys A–E or wait for up to three passes. A falling
whistle marks the correct bird’s final escape. Feedback stays visible for
four seconds, with a beep for each of 3, 2 and 1 before the next question.
Mute silences all cues. Pause freezes the flights, clouds and countdown.
The last result stays visible until replay or close.

Closing early discards the round and leaves the last saved mark untouched.
Only a finished round posts its question IDs and shot choices to
`/activities/shoot/complete`. The Worker checks the session visit, question set,
unique IDs, shots and spare allowance and calculates the mark out of ten.
A pupil cannot supply a score, pupil ID, topic or class. The question bank
is visible for practice. This is a low-stakes revision activity. It does not
proctor the timing of a round. Teachers and signed-in pupils without a class
can practise without a saved mark.

Mix and Match on 1.1 uses its own protected bank. Each round shuffles six
keywords and their six descriptions into a single deck with identical backs.
Any two different face-down cards can be chosen.
An incorrect choice costs one of five lives only if both cards for the first
selection were revealed before that turn. A match stays face up. On six
matches or the fifth lost life the browser posts the deal and the turns that
changed it to `/activities/mix-match/complete`. The Worker replays the round
for the same visit and grades matched pairs out of six. Closing early discards
the attempt. Only the result is stored, with no card history.

Crossword on 1.1 chooses one of four connected grids with eight clues. The
board and clue bank travel inside the protected lesson. Type an entire
answer from a clue or square. Tap a crossing again to change direction.
Check answers previews the completed words locally. It keeps the grid
editable and leaves the previous mark untouched, even on a full grid.
Save and submit sends the layout ID and one character per shared square
to `/activities/crossword/complete`. After the service responds, a partial
grid returns to the topic and a full grid shows the final review in place.
A failed save leaves the grid open for a retry.
Only an explicit early finish can include blanks, represented by dots.
The Worker checks the visit and grid and awards one mark per correct word
out of eight. Blank, incomplete and incorrect words score zero. For a
student in a class, only the result is stored and the latest submitted mark
replaces the previous one. Close alone leaves the previous mark in place.

Wordsearch on 1.1 draws eight definitions from its own bank. Students drag
across a word or select both ends in either order. Keyboard users can move
with the arrow keys and select each end with Enter or Space. Finding all
eight words submits the score automatically. **Save and submit** finishes
a partial attempt. Closing an unfinished grid keeps the previous score.

The Worker reconstructs the grid from its seed and checks the selected
paths at `/activities/wordsearch/complete`. Each distinct word scores one
point. Migration 0008 adds the Wordsearch result key and copies existing
scores and timestamps unchanged. My results and the markbook use the
latest submitted score.

In each game a perfect score triggers confetti and a short crowd cheer.
Mute covers the audio and reduced motion suppresses the confetti.
The revision loader blocks ordinary clipboard operations and text drops in
native activity areas. Login and class management retain their normal controls.
A separate Google Slides player controls its own clipboard events. These
browser controls cannot prevent screenshots or access to delivered content.

Activity graders call `saveActivityResult` with the verified student ID, catalogue
topic number as text, activity key, integer points and maximum, and the
completion time in epoch milliseconds. A result belongs to memberships in
effect when it was completed. Leaving or deleting the class removes its
copy. Opening a lesson alone earns no mark. No marks are seeded.

## Student results

Students open **My results** from their account or the signed-in menu.
The read-only `GET /students/results` endpoint uses only the current session.
It accepts no query parameters or student identifier. It returns one latest
completed mark per topic and activity across the student's active class
memberships, with no names, class details, peer results or class averages.
A student without a current result sees a dash. No new grade storage or
submission route is introduced.

The unit list and lesson links use the GCSE catalogue. The personal view
shares the markbook's scores and colour thresholds. Every unit starts with
its topics collapsed. The page removes results while hidden and checks the
session before restoring the view. Test two students in a shared class,
overlapping memberships, sign-out and return from a lesson with local data.

## Addresses and session history

The public site serves each account entry as a real HTML file. The course builder
generates the account entries from the shared sign-in template. After a session
check the student home is `account.html` and the teacher home is `dashboard.html`.
Sign-in and account creation use `login.html` and `register.html`. Teachers also
have `classes.html` and `students.html`. The menu links to the signed-in account's
`history.html`. A direct link never grants access.

- Class and student selections use opaque record IDs in a fragment. The roster
  and teacher permissions are checked again before opening an editor. Opening
  a URL never submits an action or restores a password or confirmation.
- Results and the markbook use unit, topic and activity parameters. The class
  selection in a markbook link uses a fragment.
- Each lesson uses `#slides` on its own topic URL. Keyword dialogs use `#keywords`.
  A Google Slides player controls its own internal slide navigation.
- Programming routes describe the collection, category, problem and learning
  view. Each line, stage and checkpoint has its own position. Only the current
  browser attempt can resume answers. A copied link stops at the first unmet
  checkpoint. Layout, focus and transient menu state are not screens.

The existing secure first-party session cookie associates signed-in screens and
errors with the account. No tracking cookie is issued to visitors. The Worker
creates a separate, random visit ID for each session. It is not a sign-in
credential. The Worker accepts an event only when that visit matches the active
cookie and checks the route against the generated catalogue. The session stays
linked to the existing user ID. History never stores a second copy of the email.
Timestamps use UTC epoch seconds. The viewer displays local time.

Events remain in D1 across sign-out, cookie expiry, password changes and later
logins. Login sessions still expire after 12 hours. There is no student switch
or automatic history expiry. The existing permanent deletion of an account
removes its linked sessions and events. The history list is read-only and
scoped to the authenticated account, including for teachers.

For authorised support checks, use the private D1 database. Bind the known
account ID, or look it up separately in the existing users table. Keep rows
and identifiers out of public files and support screenshots.

```sql
SELECT datetime(e.recorded_at, 'unixepoch') AS time_utc,
       e.route, e.feature, e.error_code, e.http_status
FROM visit_sessions s JOIN visit_events e ON e.visit_id = s.id
WHERE s.user_id = ? AND e.error_code IS NOT NULL
ORDER BY e.id DESC LIMIT 50;
```

The Worker records supported feature failures before replying. The browser
reports failures including missing resources, uncaught script errors and
failed network requests. For an unknown address, the diagnostic route is
`/404.html` so a mistyped URL cannot store personal data. Form data, answers,
class identifiers, student selections, exception text and credentials are
excluded. Client reports are diagnostic hints and can be incomplete if a
page cannot load the recorder or reach the Worker. An external player's
private errors are outside the host page's visibility. Keep the route
catalogue and Worker in sync when adding new screens or problem IDs.

## Service maintenance

Use Node 24 for `node --test tests/accounts.test.mjs`. Run both site builder
checks and the full site tests before publishing. Check the Worker separately
from the Pages build. Work in `backend/` with an authenticated Wrangler session
for the CSRevision owner and check the configured database name and ID first.
Use an isolated local database for tests. For a loopback preview use port 8787
for the Worker and 8766 for the site. Point the local preview at the loopback
API in its responses only. Use fictional identities.

The existing D1 database uses the EU jurisdiction. Run `wrangler deploy --dry-run`,
review outstanding migrations, apply intended changes with
`wrangler d1 migrations apply csrevision-accounts --remote` and deploy Worker
changes with `wrangler deploy`. Keep the existing `ACCOUNT_PEPPER` secret. A
replacement breaks existing passwords. Only a brand new installation uses a
new random 32-byte secret via Wrangler's private secrets file option outside
the checkout. Set a separate `CLASS_CODE_KEY` Worker secret once before
enabling class cards. Use 32 random bytes in lowercase hexadecimal. Keep that
key unchanged across releases. Replacing it requires re-encrypting all saved
codes. Never store secrets in a public or synced folder. Keep workers.dev
and preview URLs disabled. No changes to the main or www records are needed.

Keep `TURNSTILE_SECRET` encrypted in the Worker, matched to the public widget
in `assets/challenge.mjs` for `csrevision.org.uk`. The `EMAIL` binding is restricted
to the configured sender. Apply migrations through 0010 before deploying the Worker.
Confirm its five-minute cleanup schedule. Verify `GET /health`, the
unauthenticated session and rejection of unauthenticated changes, including
`/students/save` and `/students/delete`, over HTTPS. Publish the matching client by the
repository's normal main-branch Pages workflow. Check the served revision,
registration, sign-in, class access and sign-out. Never use pupil data for QA.
