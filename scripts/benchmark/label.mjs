// Says which card each photo shows, for run.mjs:  node scripts/benchmark/label.mjs <folder>
// Goes through the photos that have no label yet and adds your answers to <folder>/labels.csv.
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { briefOf, buildIndex, search } from '../../shared/search.js';
import { formatLabels, NOT_A_CARD, parseLabels } from './score.mjs';

const folder = process.argv[2];
if (!folder) {
  console.error('Which folder of photos?');
  process.exit(1);
}
const file = join(folder, 'labels.csv');
const labels = existsSync(file) ? parseLabels(readFileSync(file, 'utf8')) : [];
const todo = readdirSync(folder).filter((f) => /\.(jpe?g|png|webp)$/i.test(f) && !labels.some((l) => l.file === f));
const [en, ja] = ['en', 'ja'].map((lang) => buildIndex(JSON.parse(readFileSync(new URL(`../../public/data/catalogue-${lang}.json`, import.meta.url), 'utf8'))));

console.log(`${labels.length} labelled, ${todo.length} to go.
Type a card id (sv03.5-199) or a search (charizard ex 199/165; start with "ja " for Japanese), then pick from the list.
"${NOT_A_CARD}" if it isn't a Pokémon card, Enter to skip, "q" to stop.\n`);

const show = (c) => `${c.name} ${c.number}${c.setTotal ? `/${c.setTotal}` : ''}, ${c.setName} (${c.id})`;
const input = createInterface({ input: process.stdin, output: process.stdout });
// Also when the terminal is closed or Ctrl+C is pressed: every answer is saved as it's given.
input.on('close', () => {
  console.log(`
${labels.length} labelled.`);
  process.exit(0);
});

/** A card id, NOT_A_CARD, null to skip, or undefined to stop. */
async function ask(photo) {
  let found = [];
  for (;;) {
    const answer = (await input.question(`${photo}: `)).trim();
    if (answer === 'q') return undefined;
    if (!answer) return null;
    if (answer === NOT_A_CARD) return NOT_A_CARD;
    const picked = found[Number(answer) - 1] || briefOf(en, answer) || briefOf(ja, answer);
    if (picked) {
      console.log(`  ${show(picked)}`);
      return picked.id;
    }
    const [index, query] = /^ja /i.test(answer) ? [ja, answer.slice(3)] : [en, answer];
    found = search(index, query, { limit: 9 }).results;
    console.log(found.map((c, i) => `  ${i + 1}  ${show(c)}`).join('\n') || '  Nothing found.');
  }
}

for (const photo of todo) {
  const cardId = await ask(photo);
  if (cardId === undefined) break;
  if (cardId === null) continue;
  const variant = cardId === NOT_A_CARD ? '' : (await input.question('  Printing key (Enter if you don’t mind): ')).trim();
  labels.push({ file: photo, cardId, variant, notes: '' });
  writeFileSync(file, formatLabels(labels));
}
input.close();
