# Security

## Reporting a problem

If you find a security problem in NeuroCV, please don't open a public issue. Use GitHub's
**Report a vulnerability** button on the Security tab of this repository, or email
team.neurocv@gmail.com.

Say what you found, how to reproduce it, and what someone could do with it. You'll get a reply
within a week. Please give us a chance to fix it before telling anyone else.

## What is covered

- The website at https://neurocv.openarc.in and its database rules (`hosting/firestore.rules`).
- The PC edition (`backend/`, `frontend/`), which only listens on this computer (`127.0.0.1`).

## How NeuroCV protects data

- Online, each person can read and write only their own data. The database rules refuse everyone
  else, and tests check this (`hosting/rules.test.mjs`).
- Sign-in is Google only, with a confirmed email address.
- No passwords, payment details or keys are stored by NeuroCV. The Firebase web settings in the
  website are public by design; access is controlled by the database rules.
- Raw audio, video and face landmarks never leave the device and are never stored.
- Dependencies are checked with `npm audit` and `pip-audit`, and GitHub warns about new problems.
