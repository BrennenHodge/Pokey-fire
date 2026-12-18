// The whole API. Runs inside the Cloudflare Worker (worker.js) and the development server (index.js).
import { routes as account } from './api/account.js';
import { routes as cards } from './api/cards.js';
import { routes as config } from './api/config.js';
import { routes as identify } from './api/identify.js';
import { routes as portfolios } from './api/portfolios.js';
import { routes as reports } from './api/reports.js';
import { routes as vault } from './api/vault.js';
import { router } from './http.js';

export const handle = router([...config, ...account, ...cards, ...identify, ...portfolios, ...reports, ...vault]);
