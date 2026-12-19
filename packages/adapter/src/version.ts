import { z } from 'zod';

// An installed package has a version, or the installation is broken.
const PackageModule = z.object({ default: z.object({ version: z.string() }) });

/** The installed version of a package such as the SDK that pins a Harness. */
export async function packageVersion({ href }: URL) {
	const namespace: unknown = await import(href, { with: { type: 'json' } });
	const {
		default: { version },
	} = PackageModule.parse(namespace);
	return version;
}
