import { error, isHttpError } from '@sveltejs/kit';
import type { PocketError } from 'onebusaway-pocket-wasm';

/**
 * Told by name: a development server keeps its `Pocket` when it loads these
 * modules again, whose classes are then not the ones that `Pocket` throws.
 */
export function isPocketError(cause: unknown): cause is PocketError {
	return cause instanceof Error && cause.name === 'PocketError';
}

/** Answers 404, as a OneBusAway server does for an ID it doesn't have. */
export function notFound(): never {
	error(404, 'Not found.');
}

/**
 * Refuses a request for a reason a rider can act on. The code tells the
 * browser that the message is in words for riders, to show as it is.
 */
export function refuse(message: string): never {
	error(400, { message, code: 'REQUEST_REFUSED' });
}

/** Throws `cause` as the HTTP error a rider's browser should get. */
export function throwHttpError(cause: unknown): never {
	if (isHttpError(cause)) throw cause;
	if (isPocketError(cause)) {
		switch (cause.kind) {
			case 'UnknownStop':
			case 'UnknownRegion':
				notFound();
				break;
			case 'BadRequest':
				error(400, cause.message);
				break;
			case 'OutsideService':
				// The message is for riders, but only the phone apps can update a region.
				refuse(cause.message.replace(', or update the region', ''));
		}
	}
	console.error('[pocket]', cause);
	if (cause instanceof Error && cause.name === 'PocketUnavailable') {
		error(503, "Transit data isn't available right now. Try again in a minute.");
	}
	error(500, 'Something went wrong reading transit data.');
}

/** `run`, throwing what goes wrong as the HTTP error to answer with. */
export function answering<Args extends unknown[], T>(run: (...args: Args) => Promise<T>) {
	return async (...args: Args): Promise<T> => {
		try {
			return await run(...args);
		} catch (cause) {
			throwHttpError(cause);
		}
	};
}
