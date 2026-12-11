import type { APIRoute } from 'astro';

export const GET = (({ site }) => {
	if (typeof site === 'undefined') {
		throw new TypeError('Set site in `astro.config.ts` to generate `robots.txt`.');
	}

	const { href: sitemap } = new URL('/sitemap-index.xml', site);
	return new Response(`User-agent: *
Allow: /

Sitemap: ${sitemap}
`);
}) satisfies APIRoute;
