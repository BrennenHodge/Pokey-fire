# Poke Fire

Scan a Pokémon card, see what it's worth, and keep track of your collection. It runs as an installable web app and as an iOS and Android app, from one Expo (React Native) codebase. One Cloudflare Worker serves the web app and the API.

```
App.js, src/        the app
  store/            the collection: on-device database, backup, import and export
  scan/             camera and card recognition
  value/            selling fees, grading, alerts, set progress (plain functions)
  ui/, theme.js, nav.js   design system and navigation
  screens/, card/, portfolio/, sets/, settings/, tools/   the screens
shared/             code used by both the app and the server (search, sync, printings)
server/src/         the API: app.js lists the routes, worker.js runs on Cloudflare, index.js runs locally
public/             static files: PWA files, legal pages, data/ (card list), scan/ (recognition)
scripts/            builds the card list, the card recognition and the icon font
store/              App Store and Google Play listings
tests/              vitest
```

## Run it

You need Node.js 22.13 or newer.

```bash
npm install
npm install --prefix server
cp server/.env.example server/.env   # add an AI key to turn on scanning; everything else works without one

npm start --prefix server            # the API, on http://localhost:8797
npm run web                          # the app, in another terminal
```

For a phone, run `npm start` and open the QR code in Expo Go, on the same Wi-Fi. The app finds the API on your computer. To use a hosted API instead, set `EXPO_PUBLIC_API_URL`.

The local API keeps its data in `.data/`. Fill it with prices using `npm run sync:prices`.

### Accounts

People can sign in with an emailed link or code, or with Google. The local API doesn't send emails: it prints them in its terminal.

Google needs an OAuth client ID of the type "Web application", made at <https://console.cloud.google.com/auth/clients>. Add `https://pokefire.app/signin` and `http://localhost:8081/signin` as redirect URIs. No client secret is used.

## Test

```bash
npm test
```

## Deploy

```bash
npx wrangler login                       # once
npx wrangler secret put XAI_API_KEY      # once
npx wrangler email sending enable pokefire.app   # once, for sign-in emails
npm run deploy                           # builds the web app and deploys the Worker
```

It needs Cloudflare's Workers Paid plan: the free one gives a request 10 ms of CPU time, and the price update and the first search on a new instance take far more.

Bindings, rate limits and the price schedule are in `wrangler.jsonc`. Wrangler creates the database on the first deploy, and the first prices take about an hour to come in.

Cards are saved in the browser, separately for each address, so the ones you added on `localhost` aren't on the live site. To bring them over, save **Settings > Import and export > Full copy** there, then import that file on the live site.

### Undo a deploy

```bash
npx wrangler rollback
```

This can't go back past the deploy that first added the Durable Objects (`migrations` in `wrangler.jsonc`). If an older version is live when you add them, first deploy that version with only the two classes, their bindings and the migration added. You can then roll back to it.

Never put a class in `deleted_classes`: that erases everybody's backups.

### Keep an eye on it

```bash
node scripts/status.mjs
```

This shows each day's scans, how they turned out, what they cost, and the shared pages people have reported. To take a reported page down:

```bash
npx wrangler kv key put "portfolio:<link id>" '{"gone":true}' --binding PORTFOLIOS --remote
```

### Security headers

The app's pages send a full Content-Security-Policy in report-only mode (`server/src/security.js`; `npm run build:web` stamps it into `dist/_headers` with the hashes of the page's inline scripts). Browsers report what would have been blocked to `/api/csp-report`, which logs one line per report (`"event":"csp"`) in the Worker's logs. When those stay quiet for a couple of weeks, enforce it: send the same policy as `content-security-policy` in `security.js` and `scripts/stamp-build.mjs`.

### Files the build makes

- `src/assetVersions.js`: fingerprints of the scanner and card list, so each deploy downloads them at a new address. `npm run build:web` and `npm run build:catalogue` remake it; `node scripts/asset-versions.mjs` does it by hand.
- `public/icons/launch/`: what an iPhone shows while the Home Screen app starts. After changing the splash in `public/index.html`: `node scripts/build-launch-images.mjs <folder with node_modules/playwright>`.

### Phone apps

```bash
npx eas-cli login
npx eas-cli init                         # once; adds the project ID to app.json
npx eas-cli build --platform all --profile production
npx eas-cli submit --platform all
```

Store builds use the API address in `eas.json`. Listing text and the answers to both stores' privacy and age questions are in `store/`.

## Settings

Set these in `server/.env` locally. On Cloudflare, keys are secrets (`npx wrangler secret put NAME`) and the rest are `vars` in `wrangler.jsonc`.

| Name | What it does |
| --- | --- |
| `XAI_API_KEY`, `XAI_MODEL` | Card reading by xAI |
| `ANTHROPIC_API_KEY`, `CLAUDE_MODEL` | Card reading by Claude |
| `IDENTIFY_PROVIDER` | `xai` or `anthropic`. By default, xAI if it has a key |
| `SCANS_PER_DEVICE_PER_DAY`, `SCANS_PER_IP_PER_DAY`, `SCANS_PER_DAY` | Daily limits on AI scans: for a device, an address and everybody |
| `GOOGLE_CLIENT_ID` | Turns on "Sign in with Google" on the web. It's public, not a secret |
| `AI_USD_PER_DAY`, `EST_USD_PER_SCAN` | The daily spending cap (one address gets a tenth of it), and what a scan is assumed to cost until it's known |
| `AFFILIATE_TCGPLAYER`, `AFFILIATE_EBAY` | Affiliate links, off unless set |
| `REVENUECAT_IOS_KEY`, `REVENUECAT_ANDROID_KEY`, `REVENUECAT_WEB_KEY` | RevenueCat's public keys. Poke Fire Pro is on sale wherever its key is set; with none, every feature is unlocked. What Pro includes is in `src/pro.js`. The RevenueCat project is "Poke Fire": entitlement `pro`, offering `default` with monthly and annual packages; on Google Play a subscription `pro` with base plans `monthly` and `yearly` |
| `TCGCSV_OFF` | Stops the daily download of TCGplayer prices |

## Where the data comes from

| Data | Source | Updated |
| --- | --- | --- |
| Card list and pictures | [TCGdex](https://tcgdex.dev) | Weekly, when you merge the pull request |
| US prices, Japanese cards | TCGplayer, through [tcgcsv](https://tcgcsv.com) | Every day |
| European prices | Cardmarket's public price files | Every day |
| Selling fees, grading prices | By hand, in `src/value/fees.js` and `src/value/grading.js` | When they change: each entry has its source and date |

Prices from different sources are never mixed into one number, and a card in one language never gets another language's price.

Every Monday, `.github/workflows/card-list.yml` rebuilds the card list and opens a pull request if there are new cards. Merge it and deploy. (In the repository's settings, under Actions, allow workflows to create pull requests.) To do it by hand:

```bash
npm run build:catalogue
```

New cards can be searched and read by AI straight away. Recognising them on the device needs one more step, below.

## Measuring scan accuracy

`scripts/benchmark/` tests the AI reading on a folder of your own photos, with the same model and matching as the app. It costs money for each photo, and doesn't cover the on-device recognition that most scans use.

```bash
node scripts/benchmark/label.mjs photos   # say which card each photo shows
node --env-file=server/.env scripts/benchmark/run.mjs photos --yes
```

## Card recognition

The web app and the phone apps recognise cards on the device, with the same two models in `public/scan/`. `find.onnx` finds every card in a camera picture, whatever its place and angle. `read.onnx` straightens each of them and compares it with every card we know. Both take the camera's own bytes and do all the picture work inside the model, because JavaScript in the phone apps is too slow for that. The web runs them in a worker with ONNX Runtime Web, after downloading them once (about 16 MB with the runtime). The phone apps run them with ONNX Runtime for React Native (`src/scan/recognizer.js`); the models come with the app, and newer ones from the site are fetched in the background.

The camera (`src/scan/CardCamera.js` and `CardCamera.web.js`) gives each picture to `src/scan/scanLoop.js`. `src/scan/live.js` follows the cards from picture to picture and decides when to take one, so there's nothing to line up and no button to press. A photo goes to the server only when the device isn't sure, or can't run the models (Expo Go, or an old browser).

`version.json` also lists `corners`, `embed`, `text`, `vectors` and `wording`. The first version of the phone apps downloads those, so they have to stay.

Changing anything in `public/scan/` means running `node scripts/asset-versions.mjs`, so browsers and phones fetch the new files. The files are made by the Python scripts in `scripts/recognition/`, which need PyTorch and an NVIDIA GPU. `python scripts/recognition/retrain.py --cards` adds new cards in about 20 minutes; `retrain.py` explains the rest. Pictures and checkpoints go in `~/.cache/card-recognition`, or wherever `CARD_WORK` points.

Poke Fire is not affiliated with Nintendo, The Pokémon Company, Creatures or GAME FREAK.
