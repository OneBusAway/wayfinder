const GAP_MS = 300;
/** How long one without an answer can hold up the rest. */
const MAX_TURN_MS = 10_000;

const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

let last: Promise<unknown> = Promise.resolve();

/**
 * Fetches one thing at a time, with a pause after each. For lists that look something
 * up for every row: OneBusAway servers turn away an app that asks for much at once,
 * and what the rider is waiting for would then fail along with it.
 */
export function fetchInTurn(url: string, signal: AbortSignal): Promise<Response> {
	const start = last.then(() => signal.throwIfAborted());
	const answer = start.then(() => fetch(url, { signal }));
	last = start.then(
		async () => {
			const isCalledOff = await Promise.race([
				answer.then(
					() => false,
					() => signal.aborted
				),
				pause(MAX_TURN_MS).then(() => false)
			]);
			if (!isCalledOff) await pause(GAP_MS);
		},
		// One that was called off before its turn takes none of the time.
		() => undefined
	);
	return answer;
}
