# Going live: what you do

Everything on NeuroCV's side is built and tested. What's left needs **your** accounts, because Claude can't create accounts, enter passwords or accept terms for you. It takes about 30 to 40 minutes, costs ₹0 and needs no card.

Do the parts in order. Company screens change, so a button may have a slightly different name.

## Part 1. Firebase (sign-in and saved interviews)

1. Open <https://console.firebase.google.com> and sign in with the Google account that should own NeuroCV.
2. **Create a project** and name it `NeuroCV`. When asked about **Google Analytics, switch it off**. NeuroCV promises no tracking.
3. Check the plan at the bottom left. It must say **Spark** (free). Never choose Blaze unless you decide to pay.
4. **Sign-in:** Security (or Build) → **Authentication** → Get started → Sign-in method → **Google** → Enable. Choose a support email and save. People see this email when they sign in.
5. **Database:** Databases & storage (or Build) → **Firestore Database** → Create database.
   - Edition: **Standard**
   - Location: **asia-south1 (Mumbai)**. This **can't be changed later**, and the privacy policy says Mumbai.
   - Start in **production mode**
6. **Who may use it:** in Firestore, press **Start collection**.
   - Collection ID: `config`
   - Document ID: `access`
   - Field: `emails`, type **array**. Add your testers' Google addresses, one per entry, all in **small letters**. Include your own.
7. **Your project's settings:** gear icon → Project settings → General → Your apps → the web icon `</>`. Name it `NeuroCV`, leave "Firebase Hosting" unticked, and register. You'll see a block of code with `apiKey`, `authDomain`, `projectId` and `appId`.
8. In the NeuroCV folder, copy `frontend\.env.online.example` to `frontend\.env.online.local` and fill in those four values, plus a contact email.

   The contact email is **shown publicly** on the privacy page, so consider a separate address for it.

## Part 2. Database rules (from your PC)

The rules decide who may read and write what. Until they are published, nobody can use the database.

1. Connect your PC to Firebase. It opens your browser and asks you to allow it:

```powershell
cd hosting; npx firebase login
```

2. Test and publish the rules. It runs the safety tests first and **asks you to type `yes`** before it uploads anything:

```powershell
.\scripts\deploy-online.ps1
```

Run it again whenever `hosting/firestore.rules` changes. The website doesn't need it: Cloudflare publishes that from GitHub.

## Part 3. Cloudflare (the website, built from GitHub)

Cloudflare builds the website from the GitHub repository and publishes it on every push to `master`.

1. Create a free account at <https://dash.cloudflare.com/sign-up> if you don't have one. You don't need to add a domain or a card.
2. Cloudflare dashboard → **Workers & Pages** → **Create application**. Choose **Pages** → **Import an existing Git repository**. If the screen only offers Workers, look for the link "Looking to deploy Pages? Get started".
3. Connect GitHub and choose the `NeuroCV` repository. If it isn't listed, choose to add or configure the GitHub account and give Cloudflare access to that repository.
4. Fill in:

   | Setting | Value |
   |---|---|
   | Project name | `neurocv` (gives `neurocv.pages.dev`) |
   | Production branch | `master` |
   | Framework preset | None |
   | Build command | `npm run build:cloudflare` |
   | Build output directory | `dist-online` |
   | Root directory (under Advanced) | `frontend` |

5. Under **Environment variables**, add these five, with the values from your `frontend\.env.online.local`: `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_AUTH_DOMAIN`, `VITE_FIREBASE_PROJECT_ID`, `VITE_FIREBASE_APP_ID`, `VITE_CONTACT_EMAIL`. They identify your project and are not passwords.
6. **Save and Deploy.** The first build takes a few minutes: it installs the tools, downloads the face and speech models (checking each against a fixed fingerprint) and builds the site.
7. Project → **Settings** → **Builds** (or Builds & deployments) → **Preview deployments** → **None**. Otherwise every other branch gets its own public copy, where sign-in doesn't work.
8. Tell Firebase about the address: Firebase console → Authentication → Settings → **Authorised domains** → Add domain → `neurocv.pages.dev`. Without this, sign-in fails.

Then open `https://neurocv.pages.dev`, sign in and do one interview.

**Please check these three things yourself.** They can't be tested without real accounts:

- [ ] Google's sign-in window opens and brings you back.
- [ ] A second Google account signs in and sees none of your interviews.
- [ ] On your phone, an interview works, and you can dictate and hear the interviewer.

## Part 4. Your own web address

1. Cloudflare dashboard → Workers & Pages → `neurocv` → **Custom domains** → Set up a domain → type `neurocv.yourdomain.com`. **Do this first.** The next step alone gives an error page.
2. Vercel → Domains → your domain → DNS records → Add: Type **CNAME**, Name `neurocv`, Value `neurocv.pages.dev`.
3. Add `neurocv.yourdomain.com` to Firebase's **Authorised domains**, as in part 3.

It usually works within minutes. The main domain and any email on it are not touched.

## Limiting it to a list (optional)

NeuroCV is open to everyone with a confirmed Google account. To allow only a list of people instead, make `openToEveryone()` in `hosting/firestore.rules` return `false` and publish the rules again. Everyone else then sees "NeuroCV is in a private test".

- **Add or remove people** in Firestore: `config` → `access` → `emails`. It works immediately, with nothing to publish.
- Ask them to try a real phone, a slow laptop and their own accent.
- **Watch the free limits:** Firebase console → Firestore → Usage.

Go further only if nobody can see anyone else's data, nothing gets lost, and interviews finish on a phone.

## Opening it to everyone

1. **Have a lawyer read the privacy policy and terms.** They were written with care, but not by a lawyer.
2. In `hosting/firestore.rules`, make `openToEveryone()` return `true`. (Done in this repository on 2026-12-24.)
3. In the Cloudflare project's **Settings → Variables**, add `VITE_LISTED` = `1` so search engines can find the site.
4. Firebase → Authentication → Settings → Branding: set the name people see when they sign in.
5. Publish the rules with `.\scripts\deploy-online.ps1`, then push to `master` (or press **Retry deployment** in Cloudflare) so the website is rebuilt.
6. Start weekly safety copies (below).

If you change the privacy policy or terms in a way that matters, change `TERMS_VERSION` in `frontend/src/online/config.ts`. Everyone is then asked to agree again.

### Safety copies

Firebase's own backups need its paid plan, so a small tool saves a copy to your PC and deletes copies older than 35 days.

1. Firebase → Project settings → Service accounts → **Generate new private key**.
2. Save it as `service-account.json` in `C:\Users\<you>\NeuroCV-backups`. **This file opens everyone's data.** Never put it in this project, OneDrive or a chat.
3. Once a week:

```powershell
cd hosting; npm run backup
```

Someone who deletes their account stays in older copies until those are deleted, at most 35 days later. The privacy policy says so.

## If something goes wrong

| What you see | What to do |
|---|---|
| "Sign-in didn't work" right after the Google window | Add the exact address to Authorised domains (part 3, step 8) |
| The Cloudflare build failed | Cloudflare → Workers & Pages → `neurocv` → Deployments → the failed one → View details. "Missing settings" means an environment variable from part 3, step 5 is missing or misspelled |
| Signed in, but nothing saves | Publish the database rules (part 2) |
| "NeuroCV is in a private test" for someone you invited | Check the address in `config/access`: small letters, no spaces, the same Google account |
| "NeuroCV has reached its free limit for today" | It resets around midday or early afternoon in India. Nothing is billed |
| A change is not visible | Reload the page once |
| You need to go back to an older version | Cloudflare → Workers & Pages → `neurocv` → Deployments → the older one → Rollback |
