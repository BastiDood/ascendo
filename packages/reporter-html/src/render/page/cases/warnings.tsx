import {
	disclosureText,
	disclosureWarnings,
	pessimizationText,
	pessimizationWarnings,
	type AnsweredMessage,
	type Cause,
	type Warning,
} from '@ascendo/reporter';
import { Icon } from '@ascendo/ui/icon.tsx';

/** The session observed a plugin whole. It lost its reuse by excerpt. */
const PESSIMIZED = 'icon-[lucide--unlink]';

/**
 * Each plugin that a session of the run observed whole. Its label gives one warning for each plugin and reason.
 * Each call and each line of an output that caused the warning follows it on a line of its own.
 */
export function PessimizedIcon({
	sessions,
}: {
	sessions: readonly Pick<AnsweredMessage, 'pessimized'>[];
}) {
	const pessimized = sessions.flatMap(({ pessimized }) => pessimized);
	if (pessimized.length === 0) return null;

	const label = pessimizationWarnings(pessimized)
		.map(warning => warningLabel(pessimizationText(warning), warning))
		.toArray();
	return (
		<span class="flex text-caution">
			<Icon class={PESSIMIZED} label={label.join('\n\n')} />
		</span>
	);
}

/** The reuse trusts what `dangerouslyDeclaredReads` declares for scripts or hooks. */
const DISCLOSED = 'icon-[lucide--file-key]';

/**
 * The declarations that the reuse of a run trusts. Its label gives one warning for each plugin and
 * set of scripts with its causes. It gives another for each plugin with declared hooks.
 */
export function DisclosedIcon({
	sessions,
}: {
	sessions: readonly Pick<AnsweredMessage, 'disclosed'>[];
}) {
	const disclosed = sessions.flatMap(({ disclosed }) => disclosed);
	if (disclosed.length === 0) return null;

	const label = disclosureWarnings(disclosed)
		.map(warning => warningLabel(disclosureText(warning), warning))
		.toArray();
	return (
		<span class="flex text-muted-foreground">
			<Icon class={DISCLOSED} label={label.join('\n\n')} />
		</span>
	);
}

/** The text of a warning, then each call and each line of an output that caused it. */
function warningLabel(text: string, { causes }: Pick<Warning, 'causes'>) {
	const lines = [text];
	for (const { kind, text } of causes) {
		lines.push(`${causeLabel(kind)}: ${text.trimEnd()}`);
	}
	return lines.join('\n');
}

function causeLabel(kind: Cause['kind']) {
	switch (kind) {
		case 'call':
			return 'Prompt or tool call';
		case 'output':
			return 'Output line';
	}
}
