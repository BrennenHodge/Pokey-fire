// Recognising a card, given the models: the same code in the browser (worker.js, with ONNX Runtime Web) and in the
// phone apps (src/scan/recognizer.js, with ONNX Runtime for React Native). It imports nothing, so each side hands it
// its own runtime (`ort`) and pipeline.js (`P`).

export const FORMAT = 1;

/**
 * Starts the models and builds the card index. files: { corners, embed, text, vectors, wording } as bytes
 * (Uint8Array), cards: cards.json parsed, info: version.json parsed. options: for ort.InferenceSession.create.
 */
export async function createEngine({ ort, P, info, files, cards, options = {} }) {
  if (info.format !== FORMAT) throw new Error('The scanner files are from a different version.');
  const start = (bytes) => ort.InferenceSession.create(bytes, { graphOptimizationLevel: 'all', ...options });
  const corners = await start(files.corners);
  const embed = await start(files.embed);
  const text = await start(files.text);
  const index = P.buildIndex(files.vectors.buffer.slice(files.vectors.byteOffset, files.vectors.byteOffset + files.vectors.byteLength), info.dim, cards);
  const wording = new Int8Array(files.wording.buffer, files.wording.byteOffset, files.wording.byteLength);
  if (wording.length !== index.ids.length * info.textDim) throw new Error('The card index is damaged.');
  const engine = { ort, P, info, corners, embed, text, index, wording };
  // The first run of each model is slow; get it out of the way.
  const blank = { data: new Uint8ClampedArray(120 * 168 * 4).fill(90), width: 120, height: 168 };
  await identify(engine, blank, true);
  return engine;
}

const run = (engine, session, input, w, h) => session.run({ image: new engine.ort.Tensor('float32', input, [1, 3, h, w]) });

/**
 * Recognises the card in a photo. image: { data: RGBA bytes, width, height }. Resolves with
 * { status: 'sure' | 'check' | 'none', reason, english, best, candidates, ms }; src/scan/recognizer.web.js says what they mean.
 */
export async function identify(engine, image, warmUp = false) {
  const t0 = Date.now();
  const { P, info, index } = engine;
  const { corner, card, text, margin, thresholds } = info;
  const levels = P.pyramid(image);

  const m = P.wholeMatrix(levels[0], corner.w, corner.h);
  const found = await run(engine, engine.corners, P.wholeInput(levels, m, corner.w, corner.h), corner.w, corner.h);
  const quad = P.quadInPicture(found.corners.data, m, corner.w, corner.h);
  const w = levels[0].w;
  const h = levels[0].h;
  // No card outline? Assume the app's own framing: the card with a tenth added all round.
  const framed = [[w / 12, h / 12], [(w * 11) / 12, h / 12], [(w * 11) / 12, (h * 11) / 12], [w / 12, (h * 11) / 12]];

  const look = async (q) => {
    const { vector } = await run(engine, engine.embed, P.sample(levels, P.cardMatrix(q, card.w, card.h, margin), card.w, card.h), card.w, card.h);
    return { quad: q, ...P.rank(index, P.scores(index, vector.data)) };
  };
  const first = P.isCardShaped(quad) ? quad : framed;
  let best = await look(first);
  if (best.score < thresholds.retry && !warmUp) {
    for (const q of [P.flip(first), ...(first === quad ? [framed] : [])]) {
      const again = await look(q);
      if (again.score > best.score) best = again;
      if (best.score >= thresholds.retry) break;
    }
  }

  let status = best.score < thresholds.none ? 'none' : 'check';
  let reason = status === 'none' ? 'unknown' : best.alone ? 'unclear' : 'reprint';
  let english = false;
  if (status === 'check' || warmUp) {
    const rows = text.rows.reduce((n, [a, b]) => n + b - a, 0);
    const read = await run(engine, engine.text, P.textStrips(levels, best.quad, text, margin), text.w, rows);
    english = read.english.data[0] >= thresholds.english;
    if (P.isClear(best, thresholds)) {
      english &&= P.similarity(engine.wording, best.best, read.wording.data) >= thresholds.wording;
      status = english ? 'sure' : 'check';
      reason = english ? null : 'language';
    }
  }
  return {
    status,
    reason,
    english,
    best: status === 'none' ? null : best.candidates[0],
    candidates: status === 'none' ? [] : best.candidates,
    ms: Date.now() - t0,
  };
}
