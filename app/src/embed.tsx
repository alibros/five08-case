/*
 * A view-only Five08 Case: the default case in the 3D viewer, for the Five08
 * front page to show in an iframe. Same origin as the page that shows it, so it
 * follows the shared theme and reports when it is ready to replace the still.
 */
import { lazy, StrictMode, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import './five08/tokens.css';
import './index.css';
import './App.css';
import { DEFAULT_CONFIG } from './model/config';
import { followReducedMotion } from './ui/spring';
import { useDesign } from './useDesign';
import { useSharedTheme } from './useTheme';

const Viewer3D = lazy(() => import('./ui/Viewer3D'));
const noop = () => {};

function Embed() {
  useSharedTheme();
  const { design } = useDesign(DEFAULT_CONFIG);
  if (!design) return null;
  return (
    <Suspense fallback={null}>
      <Viewer3D design={design} cfg={DEFAULT_CONFIG} brush={null} onPaint={noop} onDonePainting={noop} embed />
    </Suspense>
  );
}

followReducedMotion();
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Embed />
  </StrictMode>,
);
