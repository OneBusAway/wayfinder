/**
 * Wraps a value in Unicode isolates (FSI/PDI) before it goes into a translated
 * message. Without them, right-to-left text reorders "08:47 PM" or "1_6236" and
 * mixes it into the words around it. For whole elements, use <bdi> instead.
 */
export function isolate(value: string | number): string {
	return `\u2068${value}\u2069`;
}
