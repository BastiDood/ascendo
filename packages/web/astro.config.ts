import { satteri } from '@astrojs/markdown-satteri';
import mdx from '@astrojs/mdx';
import sitemap from '@astrojs/sitemap';
import solid from '@astrojs/solid-js';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'astro/config';
import { LatexToMathML } from 'math-core';
import { defineHastPlugin, defineMdastPlugin } from 'satteri';
import satteriCallouts from 'satteri-callouts';

const SITE = new URL('https://ascendo.run/');

// A malformed formula fails the build instead of shipping its error text.
const LATEX = new LatexToMathML({ throwOnError: true });

export default defineConfig({
	site: SITE.href,
	trailingSlash: 'always',
	compressHTML: true,
	prefetch: { prefetchAll: true },
	integrations: [
		solid(),
		mdx({
			processor: satteri({
				features: { math: true },
				mdastPlugins: [
					defineMdastPlugin({
						name: 'mathml',
						/**
						 * Renders `$$` display math as native MathML. MDX parses the markup as JSX. A wide
						 * formula scrolls instead of the page.
						 */
						math(node, context) {
							context.replaceNode(node, {
								raw: `<div class="overflow-x-auto">${LATEX.convert_with_local_state(node.value, true)}</div>`,
								mdxExpressions: false,
							});
						},
						/** Renders `$` inline math as native MathML. MDX parses the markup as JSX. */
						inlineMath(node, context) {
							context.replaceNode(node, {
								raw: LATEX.convert_with_local_state(node.value, false),
								mdxExpressions: false,
							});
						},
					}),
				],
				hastPlugins: [
					satteriCallouts({ theme: 'docusaurus' }),
					defineHastPlugin({
						name: 'scrollable-tables',
						element: {
							filter: ['table'],
							/** Wraps each Markdown table so that a wide one scrolls instead of the page. */
							visit(node, context) {
								context.wrapNode(node, {
									type: 'element',
									tagName: 'div',
									properties: { className: ['overflow-x-auto'] },
									children: [],
								});
							},
						},
					}),
					defineHastPlugin({
						name: 'lazy-images',
						element: {
							filter: ['img'],
							/** Sets Markdown images to be lazy-loaded by default. */
							visit(node, context) {
								context.setProperty(node, 'loading', 'lazy');
								context.setProperty(node, 'decoding', 'async');
							},
						},
					}),
					defineHastPlugin({
						name: 'external-links',
						element: {
							filter: ['a'],
							/** Sets external Markdown links to open in a new tab by default. */
							visit(node, context) {
								if (typeof node.properties.href !== 'undefined') {
									const { protocol, origin } = new URL(
										node.properties.href,
										SITE,
									);
									switch (protocol) {
										case 'http:':
										case 'https:':
											if (origin === SITE.origin) return;
											context.setProperty(node, 'target', '_blank');
											context.setProperty(node, 'rel', 'noopener noreferrer');
											break;
										default:
											break;
									}
								}
							},
						},
					}),
					defineHastPlugin({
						name: 'footnotes-separator',
						element: {
							filter: ['section'],
							/** Inserts a horizontal rule before footnotes sections. */
							visit(node, context) {
								if (node.properties.dataFootnotes === true) {
									// oxlint-disable-next-line unicorn/prefer-modern-dom-apis -- a method of the Satteri context, not of the DOM
									context.insertBefore(node, {
										type: 'element',
										tagName: 'hr',
										properties: {},
										children: [],
									});
								}
							},
						},
					}),
				],
			}),
			shikiConfig: { theme: 'one-dark-pro' },
		}),
		sitemap(),
	],
	vite: { plugins: [tailwindcss()] },
});
