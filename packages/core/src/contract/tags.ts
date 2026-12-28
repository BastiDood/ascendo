// Symbols, so that a plain object that a handler returns can never pass as a tool result.
export type ContentTag = typeof CONTENT_TAG;
export const CONTENT_TAG = Symbol('ascendo.content');

export const STRUCTURED_TAG = Symbol('ascendo.structured');

export const ERROR_TAG = Symbol('ascendo.error');
