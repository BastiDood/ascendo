interface DateTimeProps {
	readonly value: string;
}

export function DateTime({ value }: DateTimeProps) {
	const utc = Temporal.Instant.from(value).toLocaleString([], {
		dateStyle: 'medium',
		timeStyle: 'short',
		timeZone: 'UTC',
	});
	return <time datetime={value}>{utc} UTC</time>;
}
