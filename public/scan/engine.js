// Finding and recognising cards, given the models: the same code in the browser (worker.js, with ONNX Runtime Web) and in
// the phone apps (src/scan/recognizer.js, with ONNX Runtime for React Native). It imports nothing, so each side hands it
// its own runtime (`ort`) and pipeline.js (`P`).
//
// A frame is a picture as the camera gives it:
//   { data: Uint8Array of 4 bytes a pixel, filling its buffer; width, height; stride: bytes in a row, if there are extra;
//     turn: degrees clockwise to the right way up; order: which byte is red, green and blue }
// Every place that goes in or comes out is in the picture's pixels once it's the right way up.

export const FORMAT = 1;
/** The files it needs, as version.json calls them. */
export const FILES = ['find', 'read', 'cards'];
const AT_ONCE = 4; // cards read in one go: more is quicker for each, but the camera waits longer

/** files: { find, read } as bytes (Uint8Array), cards: cards.json parsed, info: version.json parsed. options: for ort.InferenceSession.create. */
export async function createEngine({ ort, P, info, files, cards, options = {} }) {
  if (info.format !== FORMAT || !info.live) throw new Error('The scanner files are from a different version.');
  const start = (bytes) => ort.InferenceSession.create(bytes, { graphOptimizationLevel: 'all', ...options });
  const find = await start(files.find);
  const read = await start(files.read);
  const engine = { ort, P, info, find, read, index: P.buildIndex(cards) };
  // The first run of each model is slow; get it out of the way.
  const blank = { data: new Uint8Array(120 * 168 * 4).fill(90), width: 120, height: 168 };
  await findCards(engine, blank);
  await readCards(engine, blank, [framed({ w: 120, h: 168 })]);
  return engine;
}

function pictureOf({ ort }, { data, width, height, stride = width * 4, order = [0, 1, 2] }) {
  // The last row of a camera's picture may stop short, without the padding the others have.
  const rows = Math.min(height, Math.floor(data.byteLength / stride));
  // The phones' runtime reads from the start of the buffer, wherever in it the array begins.
  const buffer = data.byteOffset ? data.buffer.slice(data.byteOffset, data.byteOffset + rows * stride) : data.buffer;
  return {
    frame: new ort.Tensor('uint8', new Uint8Array(buffer, 0, rows * stride), [rows, stride / 4, 4]),
    order: new ort.Tensor('int64', BigInt64Array.from(order, BigInt), [3]),
  };
}

/** Where the cards are in a frame, surest first, and how light it is (0..255): { cards: [{ quad, sure }], light }. view: { x, y, w, h }, the part of the picture to look at. */
export async function findCards(engine, frame, view) {
  const { ort, P, info } = engine;
  const size = P.uprightSize(frame);
  const look = P.finderView(view ?? { x: 0, y: 0, ...size });
  const [a, b, c, d, e, f] = P.toCamera(frame);
  const m = Float32Array.of(a * look.k, b * look.k, a * look.x + b * look.y + c, d * look.k, e * look.k, d * look.x + e * look.y + f, 0, 0, 1);
  const { heat, corners, light } = await engine.find.run({
    ...pictureOf(engine, frame),
    m: new ort.Tensor('float32', m, [3, 3]),
    size: new ort.Tensor('int64', BigInt64Array.from([look.h, look.w], BigInt), [2]),
  });
  return { cards: P.cardsIn(heat.data, corners.data, heat.dims[0], heat.dims[1], info.live, look), light: light.data[0] };
}

/** Which cards those are, in the same order: [{ ...verdict (see pipeline.js), quad (more exact), score, sharp, vector }]. */
export async function readCards(engine, frame, quads) {
  const { ort, P, info, index } = engine;
  const there = P.toCamera(frame);
  const back = P.fromCamera(frame);
  const out = [];
  for (let from = 0; from < quads.length; from += AT_ONCE) {
    const some = quads.slice(from, from + AT_ONCE);
    const places = Float32Array.from(some.flatMap((quad) => quad.flatMap((p) => P.place(there, p))));
    const { quad, score, card, same, english, sharp, vector } = await engine.read.run({ ...pictureOf(engine, frame), quads: new ort.Tensor('float32', places, [some.length, 4, 2]) });
    const top = info.live.top;
    some.forEach((_, i) => {
      const read = { cards: Array.from(card.data.subarray(i * top, (i + 1) * top)), scores: score.data.subarray(i * top, (i + 1) * top), same: same.data[i], english: english.data[i] };
      const exact = [0, 1, 2, 3].map((n) => P.place(back, [quad.data[i * 8 + n * 2], quad.data[i * 8 + n * 2 + 1]]));
      out.push({ ...P.verdict(index, read, info.thresholds), score: read.scores[0], quad: exact, sharp: sharp.data[i], vector: vector.data.slice(i * info.dim, (i + 1) * info.dim) });
    });
  }
  return out;
}

/** Every card in a photo: [{ ...as readCards gives them }], the ones on the left and at the top first. */
export async function readPhoto(engine, frame) {
  const { P, info } = engine;
  const { cards } = await findCards(engine, frame);
  const quads = cards.map((c) => c.quad);
  const reads = await readCards(engine, frame, quads);
  const doubtful = reads.flatMap((read, i) => (read.score < info.thresholds.retry ? [i] : []));
  const turned = await readCards(engine, frame, doubtful.map((i) => P.flip(quads[i])));
  doubtful.forEach((i, n) => {
    if (turned[n].score > reads[i].score) reads[i] = turned[n];
  });
  return reads.sort((a, b) => {
    const [ax, ay] = P.quadCentre(a.quad);
    const [bx, by] = P.quadCentre(b.quad);
    return Math.abs(ay - by) > P.quadHeight(a.quad) / 2 ? ay - by : ax - bx;
  });
}

/** The card in the app's own pictures of one card: a tenth is added all round. */
const framed = ({ w, h }) => [[w / 12, h / 12], [(w * 11) / 12, h / 12], [(w * 11) / 12, (h * 11) / 12], [w / 12, (h * 11) / 12]];

/** Recognises the card in a photo of one card: a verdict, and `ms`. */
export async function identify(engine, frame) {
  const t0 = Date.now();
  const { P, info } = engine;
  const retry = info.thresholds.retry;
  const size = P.uprightSize(frame);
  let [best] = await readCards(engine, frame, [framed(size)]);
  const consider = async (quads) => {
    for (const read of await readCards(engine, frame, quads)) if (read.score > best.score) best = read;
  };
  if (best.score < retry) {
    const [found] = (await findCards(engine, frame)).cards;
    if (found) await consider([found.quad]);
    if (best.score < retry) await consider([P.flip(framed(size)), ...(found ? [P.flip(found.quad)] : [])]);
  }
  const { quad: _quad, sharp: _sharp, score: _score, vector: _vector, ...said } = best;
  return { ...said, ms: Date.now() - t0 };
}
