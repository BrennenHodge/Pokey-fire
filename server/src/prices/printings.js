// The printings of a card and what each is worth.
//
// A "printing" is something a collector can own: one TCGplayer product (which may have several finishes,
// each with its own price) or, where TCGplayer has none, one Cardmarket product. It looks like
//   { product, group, cardmarket, name, types, firstEdition, shadowless, stamped, main }
// `name` says how it differs from the ordinary card ("Master Ball", "Staff", "Shadowless"; '' for the
// ordinary one); `main` marks the one older app versions saved without a product number.
// They come from TCGdex, checked and completed against TCGplayer's product list when the catalogue is
// built (scripts/build-catalogue.mjs); a card newer than the catalogue uses TCGdex's word alone.
import { cardmarketPrices, headlineEur } from './cardmarket.js';

const titleCase = (s) => s.replace(/-/g, ' ').replace(/\b[a-z]/g, (m) => m.toUpperCase());

// TCGdex's names for foils, stamps and print runs, where title case alone doesn't read well.
const WORDS = {
  pokeball: 'Poké Ball',
  masterball: 'Master Ball',
  friendball: 'Friend Ball',
  loveball: 'Love Ball',
  duskball: 'Dusk Ball',
  quickball: 'Quick Ball',
  rocket: 'Team Rocket',
  cosmos: 'Cosmos Holo',
  'cracked-ice': 'Cracked Ice Holo',
  starlight: 'Starlight Holo',
  tinsel: 'Tinsel Holo',
  confetti: 'Confetti Holo',
  galaxy: 'Galaxy Holo',
  league: 'League Holo',
  energy: 'Energy Symbol',
  'pre-release': 'Prerelease',
  'wotc': 'WotC',
  'w-promo': 'W Stamp',
  mcdonalds: "McDonald's",
  'eb-games': 'EB Games',
  gamestop: 'GameStop',
  'poke-ball-league': 'Poké Ball League',
  '1st-movie': '1st Movie',
  'pokemon-center': 'Pokémon Center',
  'pokemon-center-ny': 'Pokémon Center NY',
  'pokemon-4-ever': 'Pokémon 4Ever',
  'poketour-99': 'PokéTour 99',
  'shadowless-red-cheek': 'Shadowless Red Cheeks',
  'd-edition-error': 'Edition D Error',
};
const wordFor = (code) => WORDS[code] || titleCase(code);

const FIRST_EDITION = '1st-edition';
const stampsOf = (v) => (v.stamp || []).filter((s) => s !== FIRST_EDITION);
// The subtypes that only say "the ordinary print".
const printRun = (v) => (v.subtype && v.subtype !== 'unlimited' ? [v.subtype] : []);

const common = (lists) => lists.reduce((all, list) => all.filter((x) => list.includes(x)));
const unique = (list) => [...new Set(list)];

function group(list, keyOf) {
  const out = new Map();
  for (const item of list) {
    const key = keyOf(item);
    if (key) out.set(key, [...(out.get(key) || []), item]);
  }
  return out;
}

// How the entries sharing a product differ from the ordinary card: only what all of them have.
function describe(entries) {
  const subtypes = common(entries.map(printRun));
  const stamps = common(entries.map(stampsOf));
  const foils = common(entries.map((v) => (v.foil ? [v.foil] : [])));
  const firsts = entries.filter((v) => v.stamp?.includes(FIRST_EDITION)).length;
  return {
    name: [...subtypes, ...foils, ...stamps].map(wordFor).join(' '),
    types: unique(entries.map((v) => v.type).filter(Boolean)),
    firstEdition: firsts === 0 ? false : firsts === entries.length ? true : 'mixed',
    shadowless: subtypes.some((s) => s.startsWith('shadowless')),
    stamped: stamps.length > 0,
  };
}

const isPlain = (v) => !v.foil && !stampsOf(v).length && !printRun(v).length;

/**
 * Printings from a TCGdex card's `variants_detailed`. Many older sets only have product ids for the card as
 * a whole: `card` is { tcgplayer, cardmarket }. `productFor(id)` may replace a wrong TCGplayer product id,
 * or reject it by returning null.
 */
export function printingsOf(detailed, { card = {}, productFor = (id) => id } = {}) {
  const standard = (detailed || []).filter((v) => !v.size || v.size === 'standard');
  // With no ids of their own, the entries are guesses (often just "normal"): go by the card.
  const own = standard.some((v) => v.thirdParty?.tcgplayer || v.thirdParty?.cardmarket);
  const listed = own ? standard : [{ thirdParty: card }];
  const mainProduct = card.tcgplayer ? productFor(card.tcgplayer) : null;
  const entries = listed.map((v) => {
    const id = v.thirdParty?.tcgplayer;
    const product = id ? productFor(id) : own && isPlain(v) ? mainProduct : null;
    // If one link is wrong, don't trust the one beside it.
    return { ...v, product, cardmarket: id && !product ? null : (v.thirdParty?.cardmarket ?? null) };
  });
  const out = [];
  for (const [product, members] of group(entries, (v) => v.product)) {
    out.push({ product, group: null, cardmarket: members.find((v) => v.cardmarket)?.cardmarket ?? null, ...describe(members), main: false });
  }
  const main = out.find((p) => p.product === mainProduct) || out.find((p) => !p.name) || out[0];
  if (main) main.main = true;

  // Cardmarket doesn't separate 1st Edition copies, so entries sharing a product there are one printing.
  const covered = new Set(out.map((p) => p.cardmarket));
  for (const [cardmarket, members] of group(entries.filter((v) => !v.product && !covered.has(v.cardmarket)), (v) => v.cardmarket)) {
    const about = describe(members);
    // Next to other printings, one with nothing to tell it apart can't be chosen on purpose.
    if (out.length && !about.name && about.firstEdition === false) continue;
    out.push({ product: null, group: null, cardmarket, ...about, main: false });
  }
  return out;
}

const FINISH_OF_TYPE = { holo: 'holofoil', reverse: 'reverse-holofoil', normal: 'normal' };
const FINISH_NAMES = { holofoil: 'Holo', 'reverse-holofoil': 'Reverse Holo', normal: '' };

function readFinishKey(key) {
  const rest = key.replace(/^(1st-edition|unlimited)-?/, '');
  return {
    finish: rest === 'holofoil' || rest === 'reverse-holofoil' ? rest : 'normal',
    firstEdition: key.startsWith('1st-edition'),
    unlimited: key.startsWith('unlimited'),
  };
}

// "Holofoil", "1st Edition Holo", "Master Ball", "Staff Reverse Holo", "Unlimited".
function labelFor({ name, finish, firstEdition, unlimited, besideOldPrints, showFinish }) {
  if (!name && !firstEdition && !unlimited && !besideOldPrints) return { holofoil: 'Holofoil', 'reverse-holofoil': 'Reverse Holo', normal: 'Normal' }[finish];
  const edition = firstEdition === true ? '1st Edition' : !name && (unlimited || besideOldPrints) ? 'Unlimited' : '';
  // Every 1st Edition Base Set card is shadowless: saying both is noise.
  const what = firstEdition === true ? name.replace(/^Shadowless ?/, '') : name;
  const foil = showFinish && !what.endsWith('Holo') ? FINISH_NAMES[finish] : '';
  return ([edition, what, foil].filter(Boolean).join(' ') || 'Normal') + (firstEdition === 'mixed' ? ' (incl. 1st Edition)' : '');
}

const positive = (n) => (typeof n === 'number' && n > 0 ? n : null);
const round2 = (n) => Math.round(n * 100) / 100;

// One seller can ask anything: for a card that might be worth this much, that isn't a price.
const LONE_LISTING_MAX = 25;
const isLoneListing = ({ low, mid, high }) => low === mid && low === high;

// A market price well under every copy on sale is from sales long ago.
const OLD_SALES_MIN = 20;
const isOldSales = ({ market, low }) => market >= OLD_SALES_MIN && low > market * 1.5;

// The headline price: one source, never a blend. With no market price, the lower of what copies sell for
// in Europe and what sellers ask. Converted euros and asking prices are estimates.
function headline(tcg, euro, eurUsd) {
  if (tcg?.market) return { price: tcg.market, source: 'tcgplayer', basis: 'market', estimate: isOldSales(tcg), asOf: tcg.asOf };
  const basis = tcg && !(isLoneListing(tcg) && tcg.low > LONE_LISTING_MAX) ? ['low', 'mid'].find((name) => tcg[name]) : null;
  const asking = basis ? { price: tcg[basis], source: 'tcgplayer', basis, estimate: true, asOf: tcg.asOf } : null;
  const sold = euro && eurUsd ? { price: round2(headlineEur(euro) * eurUsd), source: 'cardmarket', basis: 'trend', estimate: true, asOf: euro.asOf } : null;
  if (asking && sold) return asking.price < sold.price ? asking : sold;
  return asking || sold || { price: null, source: null, basis: null, estimate: false, asOf: null };
}

function euroPrices(printing, finish, firstEdition, lookup) {
  // Cardmarket mixes 1st Edition copies in with the rest, so its price says nothing about one.
  const found = firstEdition === true && printing.product ? null : printing.cardmarket && lookup(printing.cardmarket);
  if (!found) return null;
  const prices = cardmarketPrices(found.row, finish === 'reverse-holofoil');
  return prices && { currency: 'EUR', ...prices, asOf: found.asOf, url: `https://www.cardmarket.com/en/Pokemon/Products?idProduct=${printing.cardmarket}` };
}

function variant(printing, { key, legacyKeys, label, finish, firstEdition, tcgplayer, cardmarket, eurUsd }) {
  const { market = null, low = null, mid = null, high = null } = tcgplayer || {};
  return {
    key,
    legacyKeys,
    label,
    finish,
    firstEdition,
    shadowless: printing.shadowless,
    stamped: printing.stamped,
    productId: printing.product,
    url: printing.product ? `https://www.tcgplayer.com/product/${printing.product}` : null,
    ...headline(tcgplayer, cardmarket, eurUsd),
    tcgplayer,
    cardmarket,
    market,
    low,
    mid,
    high,
  };
}

/**
 * The variants of a card, ready for the app.
 * tcgplayer(product) -> { asOf, prices: { [finishKey]: [market, low, mid, high] } } | null
 * cardmarket(id)     -> { asOf, row } | null   (see cardmarket.js)
 */
export function buildVariants(printings, { tcgplayer, cardmarket, eurUsd }) {
  const besideOldPrints = printings.some((p) => p.shadowless);
  const out = [];
  for (const p of printings) {
    const found = p.product ? tcgplayer(p.product) : null;
    const keys = Object.keys(found?.prices || {});
    // A pattern or stamp printing has one product per finish; TCGdex knows better than "holofoil" what it is.
    const ownFinish = p.name && p.types.length === 1 ? FINISH_OF_TYPE[p.types[0]] : null;
    for (const finishKey of keys) {
      const about = readFinishKey(finishKey);
      const finish = keys.length === 1 && ownFinish ? ownFinish : about.finish;
      const [market, low, mid, high] = found.prices[finishKey].map(positive);
      const legacyKeys = p.main ? [finishKey] : [];
      if (p.cardmarket && !about.firstEdition && !out.some((v) => v.legacyKeys.includes(`cm-${p.cardmarket}`))) legacyKeys.push(`cm-${p.cardmarket}`);
      out.push(
        variant(p, {
          key: `tp-${p.product}-${finishKey}`,
          legacyKeys,
          label: labelFor({ ...about, name: p.name, finish, besideOldPrints, showFinish: keys.length > 1 || !p.name || p.shadowless }),
          finish,
          firstEdition: about.firstEdition,
          tcgplayer: market || low || mid || high ? { market, low, mid, high, asOf: found.asOf } : null,
          cardmarket: euroPrices(p, finish, about.firstEdition, cardmarket),
          eurUsd,
        })
      );
    }
    if (keys.length) continue;
    // TCGplayer doesn't price it: Cardmarket may.
    const finish = FINISH_OF_TYPE[p.types[0]] || 'normal';
    const euro = euroPrices({ ...p, product: null }, finish, p.firstEdition, cardmarket);
    if (!euro) continue;
    out.push(
      variant(p, {
        key: `cm-${p.cardmarket}`,
        // Copies saved while TCGplayer did price it.
        legacyKeys: [p.main && finish, p.product && `tp-${p.product}-${finish}`].filter(Boolean),
        label: labelFor({ name: p.name, finish, firstEdition: p.firstEdition, besideOldPrints, showFinish: true }),
        finish,
        firstEdition: p.firstEdition,
        tcgplayer: null,
        cardmarket: euro,
        eurUsd,
      })
    );
  }
  return distinctLabels(out);
}

// Two printings the sources describe alike still need different names on their buttons.
function distinctLabels(variants) {
  const seen = new Map();
  return variants.map((v) => {
    const count = (seen.get(v.label) || 0) + 1;
    seen.set(v.label, count);
    return count === 1 ? v : { ...v, label: `${v.label} (version ${count})` };
  });
}

// Printings as stored in public/data/printings-en.json: [product, group, cardmarket, name, types, flags].
const TYPE_LETTERS = { normal: 'n', holo: 'h', reverse: 'r' };
const FLAGS = { main: 1, shadowless: 2, stamped: 4, firstEdition: 8, mixed: 16 };

export function packPrinting(p) {
  const flags =
    (p.main ? FLAGS.main : 0) | (p.shadowless ? FLAGS.shadowless : 0) | (p.stamped ? FLAGS.stamped : 0) |
    (p.firstEdition === true ? FLAGS.firstEdition : 0) | (p.firstEdition === 'mixed' ? FLAGS.mixed : 0);
  return [p.product || 0, p.group || 0, p.cardmarket || 0, p.name, p.types.map((t) => TYPE_LETTERS[t] || '').join(''), flags];
}

export function unpackPrinting([product, group, cardmarket, name, types, flags]) {
  return {
    product: product || null,
    group: group || null,
    cardmarket: cardmarket || null,
    name,
    types: Object.keys(TYPE_LETTERS).filter((t) => types.includes(TYPE_LETTERS[t])),
    firstEdition: flags & FLAGS.firstEdition ? true : flags & FLAGS.mixed ? 'mixed' : false,
    shadowless: Boolean(flags & FLAGS.shadowless),
    stamped: Boolean(flags & FLAGS.stamped),
    main: Boolean(flags & FLAGS.main),
  };
}
