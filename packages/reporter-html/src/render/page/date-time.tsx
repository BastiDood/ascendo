interface DateTimeProps {
	readonly value: string;
}

export function DateTime({ value }: DateTimeProps) {
	const instant = Temporal.Instant.from(value);
	const utc = instant.toLocaleString([], {
		dateStyle: 'medium',
		timeStyle: 'short',
		timeZone: 'UTC',
	});
	return <time datetime={instant.toString({ smallestUnit: 'second' })}>{utc} UTC</time>;
}
