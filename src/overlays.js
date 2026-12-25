// The pages that open on top of the tabs: useNav().open(name, params).
import { lazyPage } from './lazy';

export const OVERLAYS = {
  account: lazyPage(() => import('./account/AccountOverlay')),
  card: lazyPage(() => import('./card/CardOverlay')),
  spotlight: lazyPage(() => import('./portfolio/Spotlight')),
  share: lazyPage(() => import('./portfolio/ShareSheet')),
  set: lazyPage(() => import('./sets/SetOverlay')),
  sets: lazyPage(() => import('./sets/SetsOverlay')),
  removed: lazyPage(() => import('./settings/RemovedOverlay')),
  backup: lazyPage(() => import('./settings/BackupOverlay')),
  import: lazyPage(() => import('./settings/ImportOverlay')),
  intro: lazyPage(() => import('./intro/IntroOverlay')),
  triage: lazyPage(() => import('./tools/TriageOverlay')),
  show: lazyPage(() => import('./tools/ShowOverlay')),
  legal: lazyPage(() => import('./settings/LegalOverlay')),
  pro: lazyPage(() => import('./upgrade/ProOverlay')),
};
