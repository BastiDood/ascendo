import './hooks.ts';
import { buildAssets } from './assets.ts';

/** Load JSX only after Node has registered the development hook. */
export const [bundle, { createRenderer }] = await Promise.all([
	buildAssets(),
	import('#render/document.tsx'),
]);
