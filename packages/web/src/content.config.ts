import { glob } from 'astro/loaders';
import { z } from 'astro/zod';
import { defineCollection } from 'astro:content';

/** The sections of the docs in the order of the sidebar. */
export const SECTIONS = [
	'Getting Started',
	'Writing Suites',
	'Reading Results',
	'Plugins',
	'Reference',
] as const;

const docs = defineCollection({
	loader: glob({
		base: './src/content/docs',
		pattern: '*/index.mdx',
	}),
	// An unknown key fails the build instead of disappearing.
	schema: z.strictObject({
		title: z.string(),
		description: z.string(),
		section: z.enum(SECTIONS),
		/** The place of the page within its section. */
		order: z.int().positive(),
	}),
});

export const collections = { docs };
