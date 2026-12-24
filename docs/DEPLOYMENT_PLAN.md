# Putting NeuroCV online: the plan

_Updated 2026-12-21 for the owner's choices: **Cloudflare** for hosting, **Firebase** for the database, and a domain registered at **Vercel**. Limits were read from each company's own pages that day. Check them again before signing up; free plans change often._

## The short version

Your three choices work together, cost ₹0 and need no card. There is one big job first:

> **NeuroCV's Python server can't run on Cloudflare's free plan, so its work has to move into the visitor's browser.**

| Part | Where it will live |
|---|---|
| The website, interviewers and recorded voices | Cloudflare Pages |
| Questions, scoring, reports, coach and resume reading | The visitor's own browser |
| Sign-in | Firebase Authentication, with Google |
| Saved interviews and reports | Firebase Firestore |
| Web address | Your domain. It stays registered at Vercel |

## Why the Python server has to go

| Cloudflare free plan allows | NeuroCV's server needs (measured on your laptop) |
|---|---|
| 10 ms of processing per request | about 47 ms to score one answer |
| 1 second to start | about 1.8 seconds |
| 128 MB of memory | about 80 MB, but 420–480 MB with the live voice |

Cloudflare's paid plan ($5 a month, card needed) could run it. I don't recommend that: moving the logic to the browser is better anyway.

- **Free, and hard to overload.** Each visitor's device does its own work.
- **More private.** A resume is read on the person's own device and never uploaded.
- **It helps the Android app.** `ANDROID_ROADMAP.md` already recommends exactly this change, so the work counts twice.

## The steps

### Step 0. Try it yourself (you)

Listen to the four voices, dictate with your real microphone, and run the camera check.

### Step 1. Move the interview logic into the browser (Claude) — done 2026-12-21

- Questions, scoring, follow-ups, reports, the coach and resume reading now also exist in TypeScript, in `frontend/src/engine`.
- The 161 questions and all scoring rules are exported from Python, so none were retyped.
- **Scores don't change.** Tens of thousands of random answers, plus whole recorded interview histories, gave identical results in both versions. `npm run parity` repeats this with new random answers.
- A version that needs no server can be built (`npm run build:browser`). It saves interviews in the browser and passed a full interview, history, coach, dictation and PDF test with Python switched off.
- Your PC version works as before. It is still the one to use, because it has the natural voices.

### Step 2. Record the voices in advance (Claude) — done 2026-12-21

- All questions, follow-ups and greetings are recorded in all four voices, made by your PC: 1,228 files in `frontend/recordings`.
- Lip movement is saved with each recording, so the interviewers look the same as now.
- **One limit:** questions built from someone's own resume can't be recorded in advance. The interviewer then says "the project shown on your screen" instead of its name.

### Step 3. Add sign-in and saving (Claude) — done 2026-12-21

- "Sign in with Google" through Firebase. You never handle passwords.
- Database rules let each person open **only their own** data. 20 tests try to break in, and all are refused.
- People can download everything, or delete their account and all data themselves.
- Unfinished answers stay in the browser and are saved only on submit. Lists come from one small document, which keeps the free limits far away.
- The app can contact Firebase and nobody else.
- No page claims that data "stays on this computer" online.
- A privacy policy, terms and a consent step (18+) are included. Have a lawyer check them before opening to everyone.

All of it was tested on your PC with Firebase's free test tools. **Not tested yet:** Google's real sign-in window, which needs your account.

### Step 4. Prepare the Cloudflare version (Claude) — done 2026-12-21

- The 25.6 MB file was indeed unused and is gone. Dictation works without it.
- The security settings are carried over and stricter than on the PC.
- The optional Gemini and Ollama features are left out online.
- Cloudflare builds and publishes the website from GitHub on every push to `master` (`npm run build:cloudflare`). `scripts\deploy-online.ps1` tests and publishes the database rules, and asks before uploading.

### Step 5. Create the accounts (you) — done 2026-12-24

**Followed [GO_LIVE.md](GO_LIVE.md).** Firebase project `neurocv-d9dfd` (Spark, Firestore in Mumbai, database rules published) and the Cloudflare Pages project `neurocv`, built from GitHub on every push to `master` that changes `frontend/`. The site went live at <https://neurocv.openarc.in> (a CNAME in Vercel to `neurocv.pages.dev`, which keeps working too).

### Step 6. Private test with 5 to 10 friends (both) — skipped 2026-12-24

The owner chose to open NeuroCV to everyone straight away. The owner's own accounts and phone were checked on the live site first. The list still works if it is ever needed again: see "Limiting it to a list" in [GO_LIVE.md](GO_LIVE.md).

### Step 7. Open it to everyone (both) — done 2026-12-24

Anyone with a confirmed Google account can sign up at <https://neurocv.openarc.in>, and search engines may list the site. Still open: a lawyer's read of the privacy policy and terms, and the weekly backup.

- A lawyer checks the privacy policy and terms.
- A weekly backup to your PC, with the included tool. Firebase's automatic backups need its paid plan.
- The steps are in [GO_LIVE.md](GO_LIVE.md).

Nothing goes public without your clear yes.

## Connecting your domain

You don't need to move the domain away from Vercel. Pick one:

| Address | What you change in Vercel | Good when |
|---|---|---|
| **`neurocv.yourdomain.com`** (suggested) | Add one CNAME record pointing to the Cloudflare Pages address | You use, or may use, the main address for something else |
| `yourdomain.com` | Replace the nameservers with Cloudflare's two. This can take up to 48 hours | The domain is only for NeuroCV |

**Careful with the second option:** it hands control of the whole domain to Cloudflare. If a website or email already uses it, copy those records to Cloudflare first or they will stop working.

## What the free plans can handle

| Limit | Free amount | In practice |
|---|---|---|
| Cloudflare page and file requests | Unlimited | Fine for launch |
| Firebase sign-in | 50,000 active people a month | Far more than you need at first |
| Firestore saves | 20,000 a day | Roughly 1,000 interviews a day, if one takes about 20 saves |
| Firestore reads | 50,000 a day | Depends on how often people open History; I'll keep it low |
| Firestore storage | 1 GB in total | Tens of thousands of interviews (estimate) |

If you pass a Firebase limit on the Spark plan, saving stops until the next day. **You are not billed.** Keep it on Spark, and don't upgrade to Blaze unless you decide to pay.

## Legal points for India

This is general information, not legal advice. Have a lawyer check it before you charge money.

- **India's data protection rules (DPDP Rules 2025)** were notified in November 2025. The main duties for businesses start 18 months later, around **mid-May 2027**. They cover clear consent notices, security, deletion and reporting data leaks.
- **Under 18s need verifiable consent from a parent.** That is hard to build, so launching as 18+ is simplest. Note that this leaves out some first-year college students.
- The privacy policy must say that Google (Firebase) stores the data and Cloudflare delivers the site.

## What could go wrong

| Risk | Plan |
|---|---|
| Scores change in the rewrite | Old and new versions must give identical results before release |
| Someone sees another person's data | Database rules, tests that attack them, and a check by hand in step 6 |
| Someone cheats their own score | Possible, because scoring runs on their device. Harmless for private practice, but don't use these scores for hiring or certificates |
| Someone copies the questions | Possible, because they are sent to the browser. Accept this, or keep future paid questions on a server |
| Someone floods the database | Rules limit the size and shape of saves. A person could still use up a day's free limit; saving then stops until the next day. Firebase App Check can be added if it happens |
| Sign-in fails in some browsers | Serve the sign-in helper from your own domain, as Firebase advises |

## Decisions for you

| Question | Suggested answer |
|---|---|
| Move the logic into the browser? | Yes. It's what makes your choices work for free |
| Which address? | `neurocv.yourdomain.com` |
| How do people sign in? | Google only, to begin with |
| Who can join? | Invited friends first, then adults (18+) |

## Sources

- Cloudflare: [Workers limits](https://developers.cloudflare.com/workers/platform/limits/), [pricing](https://developers.cloudflare.com/workers/platform/pricing/), [Pages limits](https://developers.cloudflare.com/pages/platform/limits/), [free static files](https://developers.cloudflare.com/pages/functions/pricing/), [custom domains](https://developers.cloudflare.com/pages/configuration/custom-domains/)
- Firebase: [pricing](https://firebase.google.com/pricing), [Firestore limits](https://firebase.google.com/docs/firestore/quotas), [locations](https://firebase.google.com/docs/firestore/locations), [backups](https://firebase.google.com/docs/firestore/backups), [sign-in advice](https://firebase.google.com/docs/auth/web/redirect-best-practices)
- Vercel: [changing nameservers](https://vercel.com/docs/domains/managing-nameservers)
- DPDP Rules: [India Briefing](https://www.india-briefing.com/news/dpdp-rules-2025-india-data-protection-law-compliance-40769.html)
