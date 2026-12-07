import { readFile } from 'node:fs/promises';

import { z } from 'zod';

// An installed package has a version, or the installation is broken.
const PackageManifest = z.object({ version: z.string() });

/** The `version` of the `package.json` at `manifest`, such as the SDK that pins a harness. */
export async function packageVersion(manifest: URL) {
	const text = await readFile(manifest, 'utf8');
	const { version } = PackageManifest.parse(JSON.parse(text));
	return version;
}
