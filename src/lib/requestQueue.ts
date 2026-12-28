const GAP_MS = 300;

let last: Promise<unknown> = Promise.resolve();

/**
 * Fetches one thing at a time, with a pause after each. For lists that look something
 * up for every row: OneBusAway servers turn away an app that asks for much at once,
 * and what the rider is waiting for would then fail along with it.
 */
export function fetchInTurn(url: string, signal: AbortSignal): Promise<Response> {
	const turn = last.then(() => {
		signal.throwIfAborted();
		return fetch(url, { signal });
	});
	last = turn.then(
		() => new Promise((resolve) => setTimeout(resolve, GAP_MS)),
		// One that was called off before its turn takes none of the time.
		() => (signal.aborted ? undefined : new Promise((resolve) => setTimeout(resolve, GAP_MS)))
	);
	return turn;
}
