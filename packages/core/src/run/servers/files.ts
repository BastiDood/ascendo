import { readFile } from 'node:fs/promises';
import { extname } from 'node:path';
import { fileURLToPath } from 'node:url';

import { CONTENT_TAG, ERROR_TAG, STRUCTURED_TAG } from '#contract/tags.ts';
import type { FileBlock } from '#contract/tool.ts';

import type { ContentBlock, ToolResult } from './parse.ts';

export type ReadBlock = Exclude<ContentBlock, FileBlock>;

export type ReadResult = Exclude<ToolResult, ContentBlock | ContentBlock[]> | readonly ReadBlock[];

interface TextFile {
	readonly type: 'text';
}

interface BinaryFile {
	readonly type: 'image' | 'audio' | 'resource';
	readonly mimeType: string;
}

export async function readFiles(result: ToolResult): Promise<ReadResult> {
	if (typeof result === 'string' || ERROR_TAG in result || STRUCTURED_TAG in result) {
		return result;
	}

	const blocks = CONTENT_TAG in result ? [result] : result;
	return await Promise.all(blocks.map(async block => await readBlock(block)));
}

async function readBlock(block: ContentBlock) {
	return block.type === 'file' ? await readFileBlock(block.url) : block;
}

async function readFileBlock(url: string): Promise<ReadBlock> {
	const path = fileURLToPath(url);
	const file = classifyFile(extname(path).toLowerCase());
	switch (file.type) {
		case 'text':
			return { [CONTENT_TAG]: true, type: 'text', text: await readFile(path, 'utf8') };
		case 'image':
			return {
				[CONTENT_TAG]: true,
				type: 'image',
				data: await readBase64(path),
				mimeType: file.mimeType,
			};
		case 'audio':
			return {
				[CONTENT_TAG]: true,
				type: 'audio',
				data: await readBase64(path),
				mimeType: file.mimeType,
			};
		case 'resource':
			return {
				[CONTENT_TAG]: true,
				type: 'resource',
				resource: { uri: url, mimeType: file.mimeType, blob: await readBase64(path) },
			};
	}
}

function classifyFile(extension: string): TextFile | BinaryFile {
	switch (extension) {
		case '.csv':
		case '.html':
		case '.json':
		case '.md':
		case '.txt':
		case '.xml':
		case '.yaml':
			return { type: 'text' };
		case '.gif':
			return { type: 'image', mimeType: 'image/gif' };
		case '.jpeg':
		case '.jpg':
			return { type: 'image', mimeType: 'image/jpeg' };
		case '.png':
			return { type: 'image', mimeType: 'image/png' };
		case '.svg':
			return { type: 'image', mimeType: 'image/svg+xml' };
		case '.webp':
			return { type: 'image', mimeType: 'image/webp' };
		case '.mp3':
			return { type: 'audio', mimeType: 'audio/mpeg' };
		case '.ogg':
			return { type: 'audio', mimeType: 'audio/ogg' };
		case '.wav':
			return { type: 'audio', mimeType: 'audio/wav' };
		default:
			return { type: 'resource', mimeType: 'application/octet-stream' };
	}
}

async function readBase64(path: string) {
	const bytes = await readFile(path);
	return bytes.toString('base64');
}
