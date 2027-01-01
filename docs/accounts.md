# CSRevision accounts and classes

The public login page uses a Cloudflare Worker at `https://api.csrevision.org.uk`.
The Worker owns the D1 database and issues sessions. The Pages job packages only
the public pages, resources and data. It does not deploy or configure the Worker.

## Accounts

The registration form collects first name, surname, email and a password. The
class code is optional. A wrong code leaves a working account with a chance to
retry. An email is a unique, case-insensitive username. Mailbox ownership is
unverified. There is no email delivery or self-service password recovery.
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
**Dashboard** and **Sign out**. Each card shows the teacher's class, student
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
per topic in a GCSE unit. Choose a heading for all six scores, or choose
an activity to compare it across topics. Use the arrow keys to change the
selected cell and Enter to inspect a topic.

The teacher-only POST `/classes/markbook` reads one owned, active class and
one unit (1–8). It returns each member's name and latest completed scores
only. An unattempted activity is a dash. Zero is a real score. A topic is
the arithmetic mean of each completed activity's score divided by its own
maximum. Class averages give each scored student equal weight. Only
displayed percentages are rounded, including for the red (0–50), amber
(51–79) and green (80–100) bands.

There is no public score submission endpoint. Future trusted activity
graders call `saveActivityResult` with the verified student ID, catalogue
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

Apply migrations through 0004 before deploying the Worker. Verify `GET /health`, the
unauthenticated session and rejection of unauthenticated changes, including
`/students/save` and `/students/delete`, over HTTPS. Publish the matching client by the
repository's normal main-branch Pages workflow. Check the served revision,
registration, sign-in, class access and sign-out. Never use pupil data for QA.
