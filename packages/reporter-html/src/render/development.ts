import './hooks.ts';
import { buildAssets } from './assets.ts';

/** Load JSX only after Node has registered the development hook. */
export const [bundle, { renderDocument }] = await Promise.all([
	buildAssets(),
	import('#html/index.tsx'),
]);
