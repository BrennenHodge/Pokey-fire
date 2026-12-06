// A card that behaves like a real foil card in the browser: it tilts toward the pointer
// and a band of light slides across it. The native apps use HoloCard.js instead.
import React, { useRef, useState } from 'react';

const CSS = `
.pf-holo{position:relative;perspective:700px;touch-action:pan-y;-webkit-tap-highlight-color:transparent;user-select:none}
.pf-holo-inner{position:relative;width:100%;height:100%;border-radius:var(--pf-r);overflow:hidden;background:#1d1d21;box-shadow:0 10px 26px rgb(0 0 0 / .45),0 0 0 1px rgb(255 255 255 / .08);transition:transform .35s ease-out}
.pf-holo.is-flat .pf-holo-inner{box-shadow:0 2px 8px rgb(0 0 0 / .22)}
/* Browsers draw a tilted (3D) layer at low resolution on sharp screens, which blurs the card's
   small print. Tilting cards are therefore laid out at twice the size and scaled down by half. */
.pf-holo.is-3d .pf-holo-inner{position:absolute;left:0;top:0;width:200%;height:200%;border-radius:calc(var(--pf-r) * 2);transform:translate(-25%,-25%) scale(.5);box-shadow:0 20px 52px rgb(0 0 0 / .45),0 0 0 2px rgb(255 255 255 / .08)}
.pf-holo.is-3d .pf-holo-blank{font-size:24px}
.pf-holo-inner{background-size:cover;background-position:center}
.pf-holo img{display:block;width:100%;height:100%;object-fit:cover}
.pf-holo-blank{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px;width:100%;height:100%;padding:8%;box-sizing:border-box;text-align:center;color:#f5f5f5;font:800 12px/1.25 system-ui,sans-serif;background:linear-gradient(160deg,#3a2217,#17171a)}
.pf-holo-blank small{font-weight:600;font-size:.9em;color:#b9b9b9}
.pf-holo-shine,.pf-holo-glare{position:absolute;inset:0;opacity:0;pointer-events:none;transition:opacity .3s ease-out}
.pf-holo-shine{mix-blend-mode:color-dodge;background-image:linear-gradient(115deg,transparent 22%,rgb(255 70 130 / .38) 36%,rgb(255 220 90 / .32) 44%,rgb(80 255 200 / .32) 52%,rgb(90 140 255 / .38) 60%,transparent 76%);background-size:260% 260%;background-position:var(--pf-x,50%) var(--pf-y,50%)}
.pf-holo-glare{mix-blend-mode:soft-light;background-image:radial-gradient(circle at var(--pf-x,50%) var(--pf-y,50%),rgb(255 255 255 / .55),transparent 58%)}
.pf-holo.is-live .pf-holo-shine{opacity:.85}
.pf-holo.is-live .pf-holo-glare{opacity:1}
@media (prefers-reduced-motion: no-preference){
  .pf-holo.is-3d.is-live .pf-holo-inner{transform:translate(-25%,-25%) rotateX(var(--pf-rx,0deg)) rotateY(var(--pf-ry,0deg)) scale(.5);transition:transform .08s linear}
  .pf-holo.is-sweep .pf-holo-shine{animation:pf-sweep 1.5s ease-out var(--pf-delay,.6s) 1 both}
}
@keyframes pf-sweep{0%{opacity:0;background-position:0% 0%}35%{opacity:.85}100%{opacity:0;background-position:100% 100%}}
`;

function ensureStyles() {
  if (typeof document === 'undefined' || document.getElementById('pf-holo-css')) return;
  const el = document.createElement('style');
  el.id = 'pf-holo-css';
  el.textContent = CSS;
  document.head.appendChild(el);
}

/**
 * `interactive` turns on the tilt and shine; `sweep` plays one pass of light when the card
 * first appears (so phones, which have no hover, still see the foil). `eager` loads the
 * picture straight away, for cards at the top of the page. `preview` is a small version
 * of the picture to show while the full-size one loads.
 */
export default function HoloCard({ uri, preview, width, name, caption, interactive = false, sweep = false, sweepDelay = 0.6, eager = false, style }) {
  ensureStyles();
  const ref = useRef(null);
  const [failed, setFailed] = useState(false);
  const height = Math.round(width * (88 / 63));

  const track = (e) => {
    const el = ref.current;
    if (!el) return;
    const box = el.getBoundingClientRect();
    const x = Math.min(1, Math.max(0, (e.clientX - box.left) / box.width));
    const y = Math.min(1, Math.max(0, (e.clientY - box.top) / box.height));
    el.style.setProperty('--pf-x', `${(x * 100).toFixed(1)}%`);
    el.style.setProperty('--pf-y', `${(y * 100).toFixed(1)}%`);
    el.style.setProperty('--pf-ry', `${((x - 0.5) * 22).toFixed(2)}deg`);
    el.style.setProperty('--pf-rx', `${((0.5 - y) * 18).toFixed(2)}deg`);
    el.classList.add('is-live');
  };
  const rest = () => ref.current?.classList.remove('is-live');
  const handlers = interactive ? { onPointerMove: track, onPointerDown: track, onPointerLeave: rest, onPointerCancel: rest, onPointerUp: (e) => e.pointerType !== 'mouse' && rest() } : null;

  return (
    <div
      ref={ref}
      className={`pf-holo${interactive ? ' is-3d' : ' is-flat'}${sweep ? ' is-sweep' : ''}`}
      style={{ width, height, '--pf-r': `${Math.max(4, Math.round(width * 0.045))}px`, '--pf-delay': `${sweepDelay}s`, ...style }}
      {...handlers}
    >
      <div className="pf-holo-inner" style={preview && preview !== uri && !failed ? { backgroundImage: `url("${preview}")` } : undefined}>
        {uri && !failed ? (
          <img src={uri} alt={name || ''} width={width} height={height} loading={eager ? 'eager' : 'lazy'} decoding="async" draggable={false} onError={() => setFailed(true)} />
        ) : (
          <div className="pf-holo-blank">
            <span>{name}</span>
            {caption && width >= 90 ? <small>{caption}</small> : null}
          </div>
        )}
        {interactive || sweep ? (
          <>
            <div className="pf-holo-shine" />
            <div className="pf-holo-glare" />
          </>
        ) : null}
      </div>
    </div>
  );
}
