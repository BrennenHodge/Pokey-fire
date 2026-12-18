# Release checklist: live site and Google Play

Last updated 2026-12-18.

## 1. Ship the code

- [x] Tests pass (`npm test`: 46 files, 1147 tests)
- [ ] Web build and `wrangler deploy --dry-run` pass
- [ ] Keep `phone-shots/` out of git
- [ ] Commit everything on `build-all`
- [ ] Fast-forward `main` to `build-all` and push to GitHub
- [ ] Deploy the Worker and web app to pokefire.app (`npm run deploy`)
- [ ] Check the live site: API smoke test, phone audit at 360/390/430 and dark mode, PWA check

## 2. Get the Android app ready

- [ ] Put a real contact email in `public/legal/about.html` (Play needs a contact address, and the privacy policy should link to it), then redeploy
- [ ] Link the project to EAS (`eas init`: adds `extra.eas.projectId` and `owner` to app.json)
- [ ] Preview build (`eas build -p android --profile preview`): an APK to install on a phone and test scanning, sign-in and backup against pokefire.app
- [ ] Production build (`eas build -p android --profile production`): the .aab for Play. EAS keeps the upload key.

## 3. Play Console (needs you in the browser)

- [ ] Developer account: $25, identity check. A personal account made after Nov 2023 must run a closed test with at least 12 testers for 14 days before it can publish to production; an organization account (D-U-N-S number) skips that.
- [ ] Create the app: "Poke Fire: Card Scanner", app, free
- [ ] App content, answers in `store/answers.md`: privacy policy URL, app access (sign-in is optional), ads: none, content rating, target audience 13+, data safety, no news/government/financial/health features
- [ ] Store listing: title, short and full description from `store/google-play/`, 512 px icon, 1024x500 feature graphic, at least 2 phone screenshots (4 to 8 is better), category Entertainment, contact email
- [ ] Upload the first .aab by hand to the internal testing track (Google requires the first upload in the console), with Play App Signing on
- [ ] Closed test with 12+ testers for 14 days, if the account is personal
- [ ] Service account key for `eas submit`, so later releases upload from the command line
- [ ] Apply for production access, then send the release for review
