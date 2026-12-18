import { decodeFile, MAX_BYTES } from './importInfo';

// Phones name the type of a .csv file in many ways, and grey out files that aren't listed.
const ACCEPT = '.csv,.json,.txt,.tsv,text/*,application/json,application/csv,application/vnd.ms-excel,application/octet-stream';

function choose() {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = ACCEPT;
    input.hidden = true;
    const done = () => {
      input.remove();
      resolve(input.files[0] ?? null);
    };
    input.addEventListener('change', done);
    input.addEventListener('cancel', done);
    // Safari can lose a file input that isn't on the page.
    document.body.append(input);
    input.click();
  });
}

/** Asks for a file: { name, text }, or null if none was chosen. Throws a message fit to show. */
export async function pickFile() {
  const file = await choose();
  if (!file) return null;
  // A file that's too big is refused before it's read.
  const bytes = await (file.size > MAX_BYTES ? { arrayBuffer: () => new ArrayBuffer(MAX_BYTES + 1) } : file).arrayBuffer();
  return { name: file.name, text: decodeFile(new Uint8Array(bytes)) };
}
