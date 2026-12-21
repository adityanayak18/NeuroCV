# Putting NeuroCV online: the plan

_Written 2026-12-21. Prices and limits were read from each company's own pages that day unless marked otherwise. Check them again before signing up; free plans change often._

## The short version

**Host NeuroCV on Render's free plan, keep its data in Neon's free database, and let people sign in with Google.** Cost: ₹0, and no card needed.

It can't go online as it is today, for three reasons:

1. **There are no logins.** Anyone who opened the site could read everyone's interviews.
2. **The live voice is too heavy for a free server.** It has to be recorded in advance.
3. **Free servers wipe their disk** when they restart, so the data needs a proper online database.

Steps 1 to 3 below fix these.

## What I measured (your laptop, 2026-12-21)

| What | Result | What it means |
|---|---|---|
| Memory without the voice | about 80 MB | Fits a free 512 MB server easily |
| Memory with the live voice | 420–480 MB | Too tight for a free server |
| Five people asking for voice at once | last one waits **21 seconds** | Live voice can't serve a crowd |
| First visit, page plus one interviewer | about 3 MB once compressed | Fine on mobile data |
| First use of dictation | about 45 MB more | Fine on Wi-Fi, heavy on mobile data and on free limits |

## The steps

### Step 0. Try it yourself (you)

Listen to the four voices, dictate an answer with your real microphone, and run the camera check. Problems are easier to fix before other people arrive.

### Step 1. Make it safe for many people (Claude)

- **Sign in with Google.** You never store passwords, and it's free.
- Take each person's identity from their login. Today the browser simply states which profile it wants, and the server believes it.
- Remove the list of all profiles. "Delete my data" removes only that person's data and account.
- Add limits per person on interviews, uploads and messages, so nobody can overload the site.
- Keep the optional Gemini and Ollama features switched off online.
- Correct the wording. About 20 places say data "stays on this computer". That is true today but would be **false** online.
- Tests that prove one person can't open, change or delete another person's interview.

The version on your own PC keeps working without a login.

### Step 2. Record the voices in advance (Claude)

- Record all 161 questions, their follow-ups and the greetings in all four voices, using your PC once.
- The questions alone come to roughly 55 minutes of audio, or about 15 MB compressed. Follow-ups add more.
- Lip movement is saved with each recording, so the interviewers look the same as now.
- **One limit:** questions built from someone's own resume can't be recorded in advance. Online, those use the browser's voice, with the text on screen as always.

### Step 3. Package it for a server (Claude)

- Move the online version to a PostgreSQL database. The PC version keeps its simple file.
- Build a package (Docker) that runs on Linux. The current setup scripts are for Windows only.
- Compress pages before sending them. The server doesn't do this yet.
- Run every existing test against both databases.

### Step 4. Create the accounts (you)

Claude can't create accounts or enter passwords for you, but will walk you through each screen.

| Account | What it does | Card needed? |
|---|---|---|
| [Render](https://render.com) | Runs the site and gives it a secure `https://…onrender.com` address | No, for the free plan |
| [Neon](https://neon.com) | Stores the data | No |
| [Google Cloud console](https://console.cloud.google.com) | Provides the "Sign in with Google" button | Not expected; stop and ask if it requests one |

Choose **Singapore** for both Render and Neon. It is the closest region to India that both offer.

Don't add a card to Render. Without one, the site pauses when it reaches the free limit. With one, you are billed.

### Step 5. Private test with 5 to 10 friends (both)

- Only email addresses on your list can sign in.
- Test on real phones, slow laptops and different accents.
- Fix what they find.

**Go further only if:** nobody can see anyone else's data, nothing is lost after a restart, and interviews finish on a phone.

### Step 6. Open it to everyone (both)

- Privacy policy, terms and a contact address on the site.
- Clear consent before saving a resume or answers.
- Adults only (18+), at least at first. See the legal section.
- A weekly backup. Neon's free plan can only go back 6 hours.
- An alert if the site goes down.

Nothing goes public without your clear yes.

## Hosting options compared

| Option | Cost | Card? | Verdict |
|---|---|---|---|
| **Render free + Neon free** | ₹0 | No | **Best start.** 512 MB memory. Sleeps after 15 quiet minutes and takes about a minute to wake. 5 GB of traffic a month |
| Oracle Always Free | ₹0 | **Yes**, for identity | Most powerful: 2 processors and 12 GB, enough for the live voice. But Oracle halved the allowance in June 2026 without an announcement, and may take back servers it considers idle, which a quiet site would be |
| Hugging Face Spaces | Paid plan | Yes | Ruled out. It used to be free, but this type of app now needs a paid plan |
| Google Cloud Run | Free allowance, then billed | Yes | Ruled out for now: a busy month could cost money |
| Small rented server (Hetzner) | €5.99 a month + tax for 4 GB | Yes | Good later choice, with the live voice. Shown as "not available" on the day I checked |
| Your own PC with a Cloudflare link | ₹0 | No | Only for a quick demo. The PC must stay on, and the address changes every time |

### What the free plan can handle

5 GB a month is roughly:

- 1,600 first visits without dictation, or
- 100 first visits where people also use dictation.

People who come back use far less, because their browser keeps the files. Render itself says its free plan isn't meant for serious production use, so treat it as an early launch and not as the home of a business.

### When to start paying

Move to a small server (about €6 a month) when any of these happens:

- people complain about the one-minute wake-up,
- traffic reaches 4 GB in a month, or
- you start charging money.

## Legal points for India

This is general information, not legal advice. Have a lawyer check it before you charge money.

- **India's data protection rules (DPDP Rules 2025)** were notified in November 2025. The main duties for businesses start 18 months later, around **mid-May 2027**. They cover clear consent notices, security, deletion and reporting data leaks.
- **Under 18s need verifiable consent from a parent.** That is hard to build, so launching as 18+ is simplest. Note that this leaves out some first-year college students.
- Resumes contain phone numbers and addresses. NeuroCV already saves only the facts a person confirms, never the file. Keep it that way.

## What could go wrong

| Risk | Plan |
|---|---|
| Someone sees another person's interview | Tests in step 1, checked again by hand in step 5 |
| A free plan shrinks or ends | Docker and PostgreSQL run almost anywhere, so moving is a small job |
| Data is lost | Weekly backup, and practise restoring it once before launch |
| Too many visitors | The site pauses instead of charging you |
| A secret key leaks | Keys live only in Render's settings, never in the code |

## Decisions for you

| Question | Suggested answer |
|---|---|
| How do people sign in? | Google only, to begin with |
| Free plan without a card, or Oracle with one? | Render and Neon, no card |
| Who can join? | Invited friends first, then adults (18+) |
| Web address? | The free `onrender.com` one. Buy a domain only at public launch |

If you're happy with the suggested answers, step 1 can start straight away. It needs no accounts from you.

## Sources

- Render: [free plan](https://render.com/docs/free), [pricing](https://render.com/pricing), [traffic limits](https://render.com/docs/outbound-bandwidth), [regions](https://render.com/docs/regions)
- Neon: [plans](https://neon.com/docs/introduction/plans), [free plan limits](https://neon.com/faqs/free-plan-limits-and-quotas), [no card needed](https://neon.com/faqs/managed-postgres-databases-free-tier), [regions](https://neon.com/docs/introduction/regions)
- Oracle: [Always Free resources](https://docs.oracle.com/en-us/iaas/Content/FreeTier/resourceref.htm), [card requirement](https://www.oracle.com/cloud/free/faq/), [InfoQ on the reduced limits](https://infoq.com/news/2026/07/oracle-cloud-free-tier-limits/)
- [Hugging Face Spaces](https://huggingface.co/docs/hub/en/spaces-overview), [Google Cloud Run pricing](https://cloud.google.com/run/pricing), [Hetzner prices](https://www.hetzner.com/cloud/cost-optimized), [Cloudflare Quick Tunnels](https://developers.cloudflare.com/tunnel/get-started/quick-tunnels/)
- Google: [sign-in verification rules](https://support.google.com/cloud/answer/13463073)
- DPDP Rules: [India Briefing](https://www.india-briefing.com/news/dpdp-rules-2025-india-data-protection-law-compliance-40769.html)
