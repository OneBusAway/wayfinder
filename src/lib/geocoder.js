/* eslint-disable no-restricted-syntax */
export async function googleGeocode({ apiKey, query, bounds = null }) {
	let url = `https://maps.googleapis.com/maps/api/geocode/json?address=${encodeURIComponent(query)}&key=${apiKey}`;

	if (bounds) {
		url += `&bounds=${bounds.south},${bounds.west}|${bounds.north},${bounds.east}`;
	}
	const response = await fetch(url);
	const data = await response.json();

	if (data.status !== 'OK' || data.results.length === 0) {
		return null;
	}

	const result = data.results[0];

	if (bounds) {
		const loc = result.geometry.location;
		if (
			loc.lat < bounds.south ||
			loc.lat > bounds.north ||
			loc.lng < bounds.west ||
			loc.lng > bounds.east
		) {
			return null;
		}
	}

	return createGeocodingResult({
		geometry: result.geometry,
		formatted_address: result.formatted_address,
		name: result.formatted_address
	});
}

/**
 * @param {{ apiKey: string|undefined, input: string, bounds?: import('./types').GeoBounds|null }} options
 * @returns {Promise<import('./types').PlaceSuggestion[]>}
 */
export async function googlePlacesAutocomplete({ apiKey, input, bounds = null }) {
	const requestBody = { input };

	if (bounds) {
		requestBody.locationRestriction = {
			rectangle: {
				low: {
					latitude: bounds.south,
					longitude: bounds.west
				},
				high: {
					latitude: bounds.north,
					longitude: bounds.east
				}
			}
		};
	}

	const response = await fetch(`https://places.googleapis.com/v1/places:autocomplete`, {
		method: 'POST',
		headers: {
			'Content-Type': 'application/json',
			'X-Goog-Api-Key': apiKey
		},
		body: JSON.stringify(requestBody)
	});
	const data = await response.json();

	if (!data.suggestions) {
		return [];
	}

	const suggestions = [];
	for (const suggestion of data.suggestions) {
		const prediction = suggestion.placePrediction;

		const suggestionObject = createSuggestion(
			prediction.placeId,
			prediction.text.text,
			prediction.text.text
		);

		if (suggestionObject) {
			suggestions.push(suggestionObject);
		}
	}

	return suggestions;
}

export async function bingGeocode({ apiKey, query, bounds = null }) {
	let url = `https://dev.virtualearth.net/REST/v1/Locations?query=${encodeURIComponent(query)}&key=${apiKey}`;

	if (bounds) {
		const centerLat = (bounds.north + bounds.south) / 2;
		const centerLon = (bounds.east + bounds.west) / 2;
		url += `&userLocation=${centerLat},${centerLon}`;
	}

	const response = await fetch(url);
	const data = await response.json();

	if (
		data.statusCode !== 200 ||
		!data.resourceSets ||
		data.resourceSets.length === 0 ||
		!data.resourceSets[0].resources ||
		data.resourceSets[0].resources.length === 0
	) {
		return null;
	}

	const result = data.resourceSets[0].resources[0];
	const coordinates = result.point.coordinates;

	if (bounds) {
		const [lat, lng] = coordinates;
		if (lat < bounds.south || lat > bounds.north || lng < bounds.west || lng > bounds.east) {
			return null;
		}
	}

	return createGeocodingResult({
		geometry: {
			location: {
				lat: coordinates[0],
				lng: coordinates[1]
			}
		},
		name: result.name,
		formatted_address: result.name
	});
}

/**
 * @param {{ apiKey: string|undefined, query: string, bounds?: import('./types').GeoBounds|null }} options
 * @returns {Promise<import('./types').PlaceSuggestion[]>}
 */
export async function bingAutoSuggestPlaces({ apiKey, query, bounds = null }) {
	let url = `https://dev.virtualearth.net/REST/v1/Autosuggest?query=${encodeURIComponent(query)}&key=${apiKey}`;

	if (bounds) {
		const centerLat = (bounds.north + bounds.south) / 2;
		const centerLng = (bounds.east + bounds.west) / 2;
		url += `&userLocation=${centerLat},${centerLng}`;
	}

	const rawBingResult = await fetch(url, {
		method: 'GET',
		headers: { Accept: 'application/json' }
	});

	const data = await rawBingResult.json();

	const resourceSets = data.resourceSets;

	if (!resourceSets || resourceSets.length === 0 || resourceSets[0].estimatedTotal === 0) {
		return [];
	}

	const resources = resourceSets[0].resources;
	if (!resources || resources.length === 0) {
		return [];
	}

	const suggestions = [];
	for (const resource of resources) {
		if (resource.value && Array.isArray(resource.value)) {
			for (const item of resource.value) {
				const displayText = item.name
					? `${item.name} - ${item.address.formattedAddress}`
					: item.address.formattedAddress;

				const suggestion = createSuggestion(
					null,
					item.name || item.address.formattedAddress,
					displayText
				);

				if (suggestion) {
					suggestions.push(suggestion);
				}
			}
		} else {
			const suggestion = createSuggestion(
				null,
				resource.name || resource.address.formattedAddress,
				resource.address.formattedAddress
			);

			if (suggestion) {
				suggestions.push(suggestion);
			}
		}
	}

	return suggestions;
}

/**
 * @param {string|undefined} provider
 * @param {string} query
 * @param {string|undefined} apiKey
 * @param {import('./types').GeoBounds|null} [bounds]
 * @returns {Promise<import('./types').PlaceSuggestion[]>}
 */
export async function fetchAutocompleteResults(provider, query, apiKey, bounds = null) {
	switch (provider) {
		case 'google':
			return await googlePlacesAutocomplete({ apiKey, input: query, bounds });
		case 'bing':
			return await bingAutoSuggestPlaces({ apiKey, query, bounds });
		default:
			throw new Error('Invalid geocoding provider');
	}
}

/**
 *
 * @param {string|null} placeId Some providers return a placeId.
 * @param {string} name Used for geocoding the selected place.
 * @param {string} displayText Used for displaying the selected place.
 * @returns {import('./types').PlaceSuggestion|null}
 */
function createSuggestion(placeId, name, displayText) {
	if (!name || !displayText) return null;

	return {
		...(placeId && { placeId }),
		name,
		displayText
	};
}

/**
 * @param {{ geometry: { location: { lat: number, lng: number } }, formatted_address: string, name?: string }} place
 */
export function createGeocodingResult({ geometry, formatted_address, name }) {
	return {
		name: name || formatted_address,
		formatted_address: formatted_address,
		geometry: {
			location: {
				lat: geometry.location.lat,
				lng: geometry.location.lng
			}
		}
	};
}
