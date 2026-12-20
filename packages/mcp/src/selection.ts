import { z } from 'zod';

export const paths = {
	suite: z.string().default('evals').describe('Suite directory relative to the project root.'),
	marketplace: z
		.string()
		.default('.')
		.describe('Marketplace or single Plugin directory relative to the project root.'),
};

export const selection = {
	...paths,
	globs: z
		.array(z.string().min(1))
		.default([])
		.describe('Match Case IDs or Groups. An empty list selects every Case.'),
};
