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

## Part 2. Cloudflare (the website)

1. Create a free account at <https://dash.cloudflare.com/sign-up>. You don't need to add a domain or a card.
2. Connect your PC to both accounts. Each command opens your browser and asks you to allow it:

```powershell
cd hosting; npx firebase login
```

```powershell
cd hosting; npx wrangler login
```

3. Create the empty website. If the name `neurocv` is taken, choose another and use it from here on:

```powershell
cd hosting; npx wrangler pages project create neurocv --production-branch main --force
```

   Cloudflare shows its address, usually `https://neurocv.pages.dev`. `--force` makes a classic Pages project, which the publish script uses. Without it, newer versions of the tool try to make a Workers project instead and stop with "Could not detect a directory containing static files". It's needed only this once.

4. Tell Firebase about that address: Firebase console → Authentication → Settings → **Authorised domains** → Add domain → `neurocv.pages.dev`. Without this, sign-in fails.

## Part 3. Publish

```powershell
.\scripts\deploy-online.ps1
```

It tests, builds and then **asks you to type `yes`** before it uploads anything. If you chose another name in part 2, add `-Project your-name`.

Then open the address, sign in and do one interview.

**Please check these three things yourself.** They can't be tested without real accounts:

- [ ] Google's sign-in window opens and brings you back.
- [ ] A Google account that is **not** on your list sees "NeuroCV is in a private test".
- [ ] On your phone, an interview works, and you can dictate and hear the interviewer.

## Part 4. Your own web address

1. Cloudflare dashboard → Workers & Pages → `neurocv` → **Custom domains** → Set up a domain → type `neurocv.yourdomain.com`. **Do this first.** The next step alone gives an error page.
2. Vercel → Domains → your domain → DNS records → Add: Type **CNAME**, Name `neurocv`, Value `neurocv.pages.dev`.
3. Add `neurocv.yourdomain.com` to Firebase's **Authorised domains**, as in part 2.

It usually works within minutes. The main domain and any email on it are not touched.

## Private test with 5 to 10 friends

- **Add or remove people** in Firestore: `config` → `access` → `emails`. It works immediately, with nothing to publish.
- Ask them to try a real phone, a slow laptop and their own accent.
- **Watch the free limits:** Firebase console → Firestore → Usage.

Go further only if nobody can see anyone else's data, nothing gets lost, and interviews finish on a phone.

## Opening it to everyone

1. **Have a lawyer read the privacy policy and terms.** They were written with care, but not by a lawyer.
2. In `hosting/firestore.rules`, make `openToEveryone()` return `true`.
3. In `frontend/.env.online.local`, set `VITE_LISTED=1` so search engines can find the site.
4. Firebase → Authentication → Settings → Branding: set the name people see when they sign in.
5. Publish again with `.\scripts\deploy-online.ps1`.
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
| "Sign-in didn't work" right after the Google window | Add the exact address to Authorised domains (part 2, step 4) |
| "NeuroCV is in a private test" for someone you invited | Check the address in `config/access`: small letters, no spaces, the same Google account |
| "NeuroCV has reached its free limit for today" | It resets around midday or early afternoon in India. Nothing is billed |
| A change is not visible | Reload the page once |
| You need to go back to an older version | Cloudflare → Workers & Pages → `neurocv` → Deployments → the older one → Rollback |
