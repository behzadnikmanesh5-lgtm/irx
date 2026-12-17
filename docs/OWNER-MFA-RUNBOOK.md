# IRX — turning on the owner's second factor, and getting back in

This is the exact procedure. It uses only what is in the repository, and it never puts
a secret in a file, a report, a reply or a log.

## 1. Where the secret may live

Only one place: the app's key card for `OWNER_MFA_SECRET`. Never in a file, never in
`docs/`, never in a message. A secret written into this repository is a secret spent,
because the repository is public and `tools/secret-scan.js` is not able to see every
form a key can be pasted in.

## 2. Turning it on (once)

1. On the phone or laptop: `node server/mfa.js enrol`
   It prints one secret and one `otpauth://totp/IRX:…` address. It writes nothing.
2. In the app: **Integrations / key cards → `OWNER_MFA_SECRET`** — paste the secret.
   (`IRX_ENV` must be set already; the sign-in is only for the owner.)
3. In an authenticator app: add the account by its URI (or type the secret by hand).
   Confirm the app shows six digits that change every thirty seconds.
4. Tap **Run**. From this moment a password alone is not a sign-in: `/api/auth/login`
   answers `401` with `mfa: true` until a correct code arrives with the password, and
   the sign-in page grows a code field by itself (`/api/auth/me` says `mfa: true`).
5. Check: sign out, sign in with the password and one code. Then `/api/auth/me` must
   answer `role: "owner"`, `mfa: true`.

**A code is accepted once.** The same six digits are refused a second time within
their thirty seconds; that memory is in the process, so a restart does not remember a
code — the protection is the code's own thirty-second life, and this limitation is
stated rather than hidden.

## 3. What the code is needed for

Two things, and nothing else:

- **Signing in** (password **and** code) once `OWNER_MFA_SECRET` is set.
- **The acts that cannot be undone** — a whole backup (`GET /api/backup`), a restore
  (`POST /api/restore`), the database string (`/api/setup/database`), the seed reset
  (`/api/reset`) and every account change — need a session that was signed in **with**
  a code. A session without one is refused with `403, mfa: true` and one sentence
  saying to sign in again with the code. An older cookie that predates this change
  carries no code, so it is told exactly that instead of being let through.

## 4. Losing the phone (the exact recovery)

There is no "recovery code" list in this project, on purpose: a list of printed codes
is a second password kept beside the first. The way back is the key card.

1. On a device you still control, open the app and **remove or replace**
   `OWNER_MFA_SECRET`. Ending it ends **every session** of the install at once, which
   is what makes a lost phone stop being a key.
2. Tap **Run**. The sign-in is a password alone again; `/api/auth/me` answers
   `mfa: false`.
3. Enrol again from step 2 above with a new secret. Do **not** re-use the old one:
   the old phone still holds it.
4. If the password is also lost: replace `OWNER_PASSWORD` (or `OWNER_PASSWORD_HASH`)
   and remove `OWNER_MFA_SECRET` in the same sitting; the session signature changes
   with the password, so every cookie of the old install is refused.

## 5. If a key card is wrong

With `IRX_ENV` unset or misspelt the process is **blocked** and opens no database, so
a wrong key card cannot quietly fall back to the live database. `/api/health` answers
`env: "invalid"`, `blocked: true`. Fix `IRX_ENV` (`preview` or `production`) and Run
again. This is by design and it is the behaviour the build tests.
