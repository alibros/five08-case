import Module from 'manifold-3d';
import wasmUrl from 'manifold-3d/manifold.wasm?url';
import { setManifold } from './manifold';

let loading: Promise<void> | null = null;

export function loadManifold(): Promise<void> {
  loading ??= Module({ locateFile: () => wasmUrl }).then(setManifold);
  return loading;
}
