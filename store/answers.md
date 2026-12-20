# Store questionnaire answers

These describe what the app does today. If the app starts to collect something new, update this file, `ios.privacyManifests` in app.json and `public/legal/privacy.html` together.

## Both stores

| Field | Answer |
| --- | --- |
| Privacy policy | `https://pokefire.app/legal/privacy` |
| Data deletion page (Google) | `https://pokefire.app/legal/privacy#delete` |
| Support page (Apple) | `https://pokefire.app/legal/about#contact` |
| Contact email | brennen@dbvantage.com |
| Price | Free, with in-app purchases: Poke Fire Pro, an auto-renewing subscription by the month or year. Until the RevenueCat keys are set (README, Settings) nothing is on sale, so a release made before then is "Free, no in-app purchases" and leaves out the Pro lines below and in the listing |
| Ads | None |
| Sign-in | Optional. By email in the phone apps, so Apple's rule about Sign in with Apple (4.8) doesn't apply; by email or Google on the web |
| Account deletion | In the app: Account, Delete account |
| Apple category | Reference, then Utilities |
| Google category | Entertainment |
| Languages | English (US) |

Keep Pokémon out of the app name, subtitle, keywords, icon and developer name (Apple 2.3.7, 4.1 and 5.2.1; Google's Impersonation and Intellectual Property policies). The description uses it only to say which cards the app identifies. Screenshots should show the app in use: no logos, and no card art used as decoration.

## Apple: App Privacy

Tracking: **No**.

Data linked to you, all for App Functionality only:

| Type | Why |
| --- | --- |
| Email Address | Signing in, if the user makes an account. |
| User ID | The username, and the account's own ID. |
| Other User Content | The collection backup, and share links if the user makes one. Linked only if they have an account. |
| Purchase History | Whether they have Pro, kept by RevenueCat under an ID that stands for the account. |

Data not linked to you, all for App Functionality only:

| Type | Why |
| --- | --- |
| Photos or Videos | Scan photos the phone can't recognise itself go to our server and an AI provider, which may hold them for up to 30 days. We don't keep them. |
| Device ID | A random ID made by the app, used to limit scans. It isn't an advertising ID. |

## Google: Data safety

Collects data: **Yes**. Shares data: **No** (Cloudflare, the AI provider and RevenueCat are service providers). Encrypted in transit: **Yes**. Users can ask for deletion: **Yes**, in the app.

| Type | Required? | Processed only in memory? | Purpose |
| --- | --- | --- | --- |
| Email address | Optional: only with an account | No | App functionality; account management |
| User IDs | Optional: only with an account | No | App functionality; account management |
| Photos | Optional | No: the AI provider may hold them for up to 30 days | App functionality |
| Other user-generated content | Optional: the backup can be turned off | No | App functionality |
| Device or other IDs | Required | No | App functionality; fraud prevention, security and compliance |
| Purchase history | Optional: only if they buy Pro | No | App functionality |

## Age rating

Set the minimum age to **13+** on Apple even if the questionnaire gives a lower one.

| Question | Apple and Google answer |
| --- | --- |
| Violence, sex, profanity, horror, drugs | None |
| Gambling, contests, loot boxes | None |
| Unrestricted web access | No |
| Messaging or chat | No |
| User-generated content | Yes: a username or display name, and a card list, on a page the user chooses to share by link. There is no feed, and every page has Report. |
| AI features | Yes: reads the text on a card. Users can't chat with it, and it makes no text or pictures. |
| Location sharing | No |
| Purchases of physical goods | No: links open other shops' sites |
| In-app purchases | Yes: the Pro subscription, bought through the store. Nothing random or consumable |

Google target age groups: **13 to 15, 16 to 17, 18 and over**. Don't join the Designed for Families programme or Apple's Kids category.
