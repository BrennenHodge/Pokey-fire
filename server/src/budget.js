// What may be used in a day. Every AI scan is counted here at its estimated cost first, then at the
// real one. Days are UTC. One instance counts for everybody (a Durable Object in production), so the
// caps hold however many requests arrive at once.
import { randomId } from './secrets.js';

const DAY_MS = 24 * 60 * 60 * 1000;
// The most one scan costs: what xAI charges for a photo it refuses. Until we hear, any scan may be one of those.
const MOST_USD = 0.05;
const RUNNING_MS = 2 * 60 * 1000; // a scan that started longer ago than this isn't going to settle
// Money is counted in millionths of a dollar, so adding it up stays exact.
const micros = (usd) => Math.round(usd * 1e6);

const number = (value, fallback) => (value !== undefined && value !== '' && Number(value) >= 0 ? Number(value) : fallback);

/** The caps on scanning, from server settings. */
export function budgetLimits(vars) {
  const usd = number(vars.AI_USD_PER_DAY, 5);
  const estimate = number(vars.EST_USD_PER_SCAN, 0.01);
  return {
    device: number(vars.SCANS_PER_DEVICE_PER_DAY, 100),
    ip: number(vars.SCANS_PER_IP_PER_DAY, 200),
    noDevice: 60, // scans from one address that doesn't say which device it is
    scans: number(vars.SCANS_PER_DAY, 2000),
    usd,
    ipUsd: Math.max(usd / 10, estimate * 10), // so one visitor can't use up everybody's scans
    estimate,
    most: Math.max(estimate, MOST_USD),
  };
}

// What anyone may store without an account, per day: from one network, and from everybody. `own`: what a
// backup may always save, whoever has used up the rest.
const QUOTAS = {
  vaults: { each: 20, all: 2000 },
  records: { each: 50_000, all: 2_000_000, own: 1000 }, // cards saved to a backup
  links: { each: 20, all: 1000 },
  emails: { each: 30, all: 1000 }, // to sign in with
};

// Anyone can have a whole IPv6 /48, for free.
const networkOf = (ip) => ip.replace(/^((?:[\da-f]+:){3})[\da-f]+::\/56$/i, '$1:/48');

const today = () => new Date().toISOString().slice(0, 10);

export class Budget {
  constructor(storage, limits) {
    this.storage = storage;
    this.limits = limits;
    storage.sql('CREATE TABLE IF NOT EXISTS counts (day TEXT, what TEXT, n INTEGER NOT NULL, PRIMARY KEY (day, what))');
    storage.sql('CREATE TABLE IF NOT EXISTS running (id TEXT PRIMARY KEY, day TEXT NOT NULL, ip TEXT NOT NULL, micros INTEGER NOT NULL, at INTEGER NOT NULL)');
  }

  #count(what) {
    return this.storage.sql('SELECT n FROM counts WHERE day = ? AND what = ?', today(), what)[0]?.n ?? 0;
  }

  #add(what, n, day = today()) {
    this.storage.sql('INSERT INTO counts VALUES (?, ?, ?) ON CONFLICT (day, what) DO UPDATE SET n = n + excluded.n', day, what, n);
  }

  #spend(ip, amount, day) {
    this.#add('micros', amount, day);
    this.#add(`micros:ip:${ip}`, amount, day);
  }

  #forgetOldDays() {
    for (const table of ['counts', 'running']) this.storage.sql(`DELETE FROM ${table} WHERE day < ?`, today());
  }

  /** Why one more scan might cost too much: `code` for today, 'too-fast' until the running ones are done, or null. */
  #overspends(what, limit, running, code) {
    const { estimate, most } = this.limits;
    const spent = this.#count(what) + micros(most);
    if (spent > micros(limit)) return code;
    return spent + running * micros(most - estimate) > micros(limit) ? 'too-fast' : null;
  }

  async reserve({ device, ip }) {
    const { limits } = this;
    const estimate = micros(limits.estimate);
    const tomorrow = Math.ceil((DAY_MS - (Date.now() % DAY_MS)) / 1000);
    const refuse = (code) => ({ ok: false, code, retryAfter: code === 'too-fast' ? 60 : tomorrow });

    return this.storage.transaction(() => {
      this.#forgetOldDays();
      if (device && this.#count(`scans:device:${device}`) >= limits.device) return refuse('device-limit');
      if (this.#count(`scans:ip:${ip}`) >= (device ? limits.ip : Math.min(limits.ip, limits.noDevice))) return refuse('device-limit');
      if (this.#count('scans') >= limits.scans) return refuse('daily-limit');
      const running = this.storage.sql('SELECT ip FROM running WHERE at > ?', Date.now() - RUNNING_MS);
      const mine = running.filter((scan) => scan.ip === ip).length;
      const over = this.#overspends('micros', limits.usd, running.length, 'daily-limit') || this.#overspends(`micros:ip:${ip}`, limits.ipUsd, mine, 'device-limit');
      if (over) return refuse(over);

      for (const what of ['scans', `scans:ip:${ip}`, device && `scans:device:${device}`].filter(Boolean)) this.#add(what, 1);
      this.#spend(ip, estimate);
      const ticket = randomId(20);
      this.storage.sql('INSERT INTO running VALUES (?, ?, ?, ?, ?)', ticket, today(), ip, estimate, Date.now());
      return { ok: true, ticket };
    });
  }

  /** Replaces a ticket's estimate with the real cost. Only the first call for a ticket counts. */
  async settle(ticket, { usd }) {
    this.storage.transaction(() => {
      const [reserved] = this.storage.sql('DELETE FROM running WHERE id = ? RETURNING day, ip, micros', ticket);
      // Cost unknown: leave the estimate.
      if (reserved && usd >= 0) this.#spend(reserved.ip, micros(usd) - reserved.micros, reserved.day);
    });
  }

  /** Uses up `n` of a visitor's daily quota of something, for a backup if it has an id. False, using nothing, if that's too many. */
  async take(what, ip, n = 1, vaultId = null) {
    const { each, all, own } = QUOTAS[what];
    const network = `${what}:ip:${networkOf(ip)}`;
    const vault = vaultId && `${what}:vault:${vaultId}`;
    return this.storage.transaction(() => {
      this.#forgetOldDays();
      const allowed = vault && this.#count(vault) + n <= own;
      if (!allowed && (this.#count(network) + n > each || this.#count(what) + n > all)) return false;
      for (const key of [what, network, vault].filter(Boolean)) this.#add(key, n);
      return true;
    });
  }

  /** Counts how a scan turned out, for the day's report. */
  async note(result) {
    this.#add(`result:${result}`, 1);
  }

  /** Today's totals: nothing in them says who. */
  async status() {
    const results = this.storage.sql("SELECT what, n FROM counts WHERE day = ? AND what LIKE 'result:%'", today());
    return {
      day: today(),
      scans: this.#count('scans'),
      usd: this.#count('micros') / 1e6,
      usdLimit: this.limits.usd,
      results: Object.fromEntries(results.map(({ what, n }) => [what.slice(7), n])),
      ...Object.fromEntries(Object.keys(QUOTAS).map((what) => [what, this.#count(what)])),
    };
  }
}
