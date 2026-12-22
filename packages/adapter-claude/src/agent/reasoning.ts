/** The fields of an assistant message that tell what the API did to the request. */
export interface Reply {
	/** Absent for the main thread. */
	readonly parent_tool_use_id: string | null;
	readonly message: {
		readonly input_transformations?: readonly { readonly type: string }[] | null | undefined;
	};
}

/**
 * The first request of the main thread sends the recorded history. The API reports each thinking
 * block that it dropped from it, such as after a change of the account.
 */
export function lostReasoning(replies: Iterable<Reply>) {
	for (const { parent_tool_use_id: parent, message } of replies) {
		if (parent !== null) continue;

		const { input_transformations: transformations } = message;
		return transformations?.some(({ type }) => type === 'thinking_dropped') ?? false;
	}
	return false;
}
