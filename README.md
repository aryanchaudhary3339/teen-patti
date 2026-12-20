# Teen Patti Chips

Virtual money for Teen Patti when you play with **real cards**. Up to 6 friends join one table from their own phones with a 4-letter code, then bet blind or seen, raise, pack, ask for a show or side show, and the app moves the pot to the winner. No real money and no login: everyone just types a name.

It comes in two forms that share the same tables:
- **Web app**: a link that opens in any phone browser and can be added to the home screen.
- **Android app (APK)**: an app you send on WhatsApp and install.

Both use your Firebase project **teen-patti-chips-bd8ae**. It is already set up: anonymous sign-in is on, the database is in Mumbai, the security rules are published, and the settings are in `src/firebase-config.js`.

---

## Easiest: GitHub builds both for you (no software to install)

1. Make a free account at https://github.com and create a **new public repository** (e.g. `teen-patti`). The free plan only hosts websites from public repos. The Firebase settings inside are safe to be public, because the security rules protect the data.
2. Click **uploading an existing file**, then drag in **everything inside this folder**, including the `.github` folder. On a phone or where hidden folders don't show, use GitHub Desktop instead. Then click **Commit changes**.
3. Open the **Actions** tab. Two jobs run on their own:
   - **Publish web app**: when it finishes, your link is `https://YOUR-NAME.github.io/teen-patti/`. If it fails the first time, go to **Settings → Pages**, set *Source* to **GitHub Actions**, and re-run the job.
   - **Build Android APK**: open the finished run and download **teen-patti-apk** under *Artifacts*. Unzip it to get `app-debug.apk`.

## Installing
- **Web app on Android or iPhone:** open the link in Chrome or Safari and choose **Add to Home screen**.
- **Android APK:** send `app-debug.apk` on WhatsApp and tap it. Allow **Install unknown apps** once. If Play Protect warns, tap **Install anyway**, because the app isn't from the Play Store.

The **Copy invite** button in the lobby copies the table code. On the web app it also copies a link that fills the code in.

## Other way: build on your own computer
Install Node.js 24+, then run `npm install` in this folder. After that:
- **Web app on Firebase Hosting:** run `npm install -g firebase-tools`, `firebase login`, `firebase use teen-patti-chips-bd8ae`, then `npm run deploy`. This gives a `teen-patti-chips-bd8ae.web.app` link.
- **APK with Android Studio:** run `npm run android:sync`, then `npm run android:open`, then choose **Build → Build APK(s)**.

---

## How the game works in the app

1. The host taps **Create table** and sets the starting money, boot, chaal limit (the biggest single bet), pot limit, and whether side show is on. Then they share the code.
2. Friends enter their name and the code and tap **Join**. The host taps **Start game**.
3. Each hand, the boot is taken from everyone and the dealer moves round by itself. Physically deal the real cards.
4. On your turn:
   - **Blind**: bet 1× the stake, or **Raise** to 2×.
   - **See my cards**: after that you're *seen* and bet 2× (**Chaal**) or 4× (**Raise**).
   - **Pack**: fold your cards.
   - **Show**: only when 2 players are left. It costs your normal bet. Both players turn their cards over and tap who won.
   - **Side show**: you must be seen, and the player before you must be seen too. It costs 2× the stake. They accept or refuse. If they accept, you compare cards privately and tap who lost; the loser packs. If the cards are equal, the player who asked loses.
5. When the pot reaches the **pot limit**, everyone left shows.
6. Other buttons:
   - **Rebuy** adds the starting amount again when someone runs out.
   - **Undo last** is for the host, to fix a mis-tap.
   - **Settle up** shows each player's net and who pays whom.
   - **End game** is for the host.

Virtual money only. It's just for keeping score among friends.

## Files
- `src/index.html`, `src/app.js`: the app (one screen, game logic in `app.js`)
- `src/firebase-config.js`: your Firebase settings (already filled in)
- `firestore.rules`: database security rules
- `android/`: the Android project (made with Capacitor)
- `.github/workflows/`: cloud builds of the web app and the APK
