declare module 'polyline-encoded' {
	const PolylineUtil: {
		decode(encoded: string): [lat: number, lon: number][];
	};
	export default PolylineUtil;
}
