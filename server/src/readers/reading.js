// What every reader returns for a photo: the schema and prompt sent to the model, and
// cleanReading(), which turns the model's answer into the tidy form matching relies on.

const LANGUAGES = ['en', 'ja', 'ko', 'zh', 'fr', 'de', 'es', 'it', 'pt', 'th', 'id', 'other'];
const FINISHES = ['normal', 'holofoil', 'reverse-holofoil', 'unknown'];

const text = (description) => ({ type: 'string', description });
const flag = (description) => ({ type: 'boolean', description });

const properties = {
  is_pokemon_card: flag('False unless the photo shows the front of a Pokémon TCG card'),
  name: text('Name as printed, with suffixes such as ex, V, VMAX, GX, LV.X, δ, ☆. On a Japanese card, the official English name'),
  number: text('Collector number before the slash: "199", "TG05", "SWSH050"'),
  set_total: text('What follows the slash: "165", "TG30"'),
  set_code: text('Set code printed by the number: "MEW", "PAL", "SVP", "sv2a"'),
  set_name: text('Expansion name, your best guess'),
  language: { type: 'string', enum: LANGUAGES, description: 'Language the card is printed in' },
  first_edition: flag('True only if the Edition 1 stamp is visible'),
  shadowless: flag('1999 Base Set only: no drop shadow right of the picture frame'),
  finish: { type: 'string', enum: FINISHES },
  graded: flag('True only if the card is sealed in a grading company’s case with a label'),
  stamped: flag('True only if an extra stamp is printed on the card, such as STAFF, PRERELEASE or a shop’s logo. Not Edition 1'),
  legible: flag('True if the name and the number were both clearly readable'),
};

export const READING_SCHEMA = { type: 'object', additionalProperties: false, required: Object.keys(properties), properties };

export const PROMPT =
  'Read this Pokémon card. The number is in a bottom corner. Report only what you can see; use "" for anything you cannot read. Only set_name may be a guess.';

const string = (value, max = 80) => (typeof value === 'string' ? value.trim().slice(0, max) : '');

// Letters a reader confuses with digits: "1O2" is 102.
const digits = (s) => s.toUpperCase().replace(/[OQ]/g, '0').replace(/[IL|]/g, '1');

/** "165" from "/165", "TG30" or "1O2"; null when there is no number in it. */
function total(value) {
  const n = Number(digits(value.replace(/^\/|^(TG|GG|SV|RC)/i, '').trim()));
  return Number.isInteger(n) && n > 0 && n < 1000 ? n : null;
}

/** The model's answer in the shape the API returns and decide() reads. `lang` is used when the model didn't name a language. */
export function cleanReading(raw, lang = 'en') {
  const r = raw && typeof raw === 'object' ? raw : {};
  let number = string(r.number, 20).toUpperCase().replace(/^(NO\.?|#)\s*/, '').replace(/\s+/g, '');
  let setCode = string(r.set_code, 12).toUpperCase().replace(/[\s-]*EN$/, '');
  let after = string(r.set_total, 12).toUpperCase();
  // Models sometimes put "199/165" in one field.
  const slash = number.indexOf('/');
  if (slash >= 0) {
    after ||= number.slice(slash + 1);
    number = number.slice(0, slash);
  }
  // Recent promos print the set code beside the number: "SVP EN 020".
  const promo = number.match(/^(SVP|MEP)(?:EN)?(\d+)$/);
  if (promo) [, setCode, number] = promo;
  // Japanese ones print it after the slash: "098/SV-P".
  if (/^[A-Z]+-P$/.test(after)) setCode ||= after;
  return {
    isCard: r.is_pokemon_card === true,
    name: string(r.name),
    number,
    setTotal: total(after),
    setCode,
    setName: string(r.set_name),
    lang: LANGUAGES.includes(r.language) ? r.language : lang,
    firstEdition: r.first_edition === true,
    shadowless: r.shadowless === true,
    finish: FINISHES.includes(r.finish) ? r.finish : 'unknown',
    graded: r.graded === true,
    stamped: r.stamped === true,
    legible: r.legible !== false,
  };
}
