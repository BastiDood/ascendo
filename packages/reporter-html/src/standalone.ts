import { Buffer } from 'node:buffer';

import { bundle } from '#render/development.ts';

export { renderDocument } from '#render/development.ts';

export const links = {
	script: dataUrl(bundle.script, 'text/javascript'),
	stylesheet: dataUrl(bundle.stylesheet, 'text/css'),
};

function dataUrl(name: string, mimeType: string) {
	const source = bundle.files[name];
	if (typeof source === 'undefined') throw new TypeError(`Missing report asset: ${name}.`);
	return `data:${mimeType};charset=utf-8;base64,${Buffer.from(source).toString('base64')}`;
}
