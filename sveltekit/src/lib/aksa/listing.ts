// Only first-party listing controls, never a generic form or page-supplied selector.
const listingRoute = /^\/(blog(?:\/dir\/.+)?|thoughts|gallery|portfolio|tags|categories)\/?$/;
const sorts: Record<string, string[]> = {
	latest: ['latest', 'newest', 'recent', 'newest first', 'most recent', 'terbaru', 'más recientes', 'récent', 'neueste'],
	oldest: ['oldest', 'oldest first', 'earliest', 'terlama', 'más antiguos', 'ancien', 'älteste'],
	az: ['az', 'a z', 'a to z', 'a sampai z', 'alphabetically', 'ascending', 'abjad', 'alfabético'],
	za: ['za', 'z a', 'z to a', 'z sampai a', 'reverse alphabetical', 'descending'],
	popular: ['popular', 'most popular', 'most used', 'terpopuler', 'paling banyak'],
	least: ['least', 'least used', 'least popular', 'paling sedikit']
};

function sortValue(label: string) {
	const normalized = label.toLowerCase().replace(/[\s→–-]+/g, ' ').trim();
	return Object.keys(sorts).find(value => sorts[value].includes(normalized));
}

export function listingCommand(query: string) {
	if (/^(?:show |list |open |tampilkan )?(?:filters?|sort options|dropdown|pilihan filter)$/i.test(query)) return { type: 'filters' } as const;
	if (/^(?:(?:clear|reset|remove) (?:the )?(?:search filter|filters?|page search)|hapus filter|bersihkan filter|borrar filtro|effacer le filtre|filter löschen)$/i.test(query)) {
		return { type: 'filter', value: '' } as const;
	}
	const sort = query.match(/^(?:sort|order|sortir|urutkan|ordenar|ordena|trier|sortiere|(?:change|set|select|choose)(?: the)? (?:sort|dropdown)(?: filter)?)\s+(?:(?:by|to|dari|berdasarkan|por|par|nach)\s+)?(.+)$/i);
	if (sort) return { type: 'sort', value: sort[1] } as const;
	const filter = query.match(/^(?:filter(?: search| listing| results| this page| posts| tags| categories| gallery| components)?|search (?:this page|this listing|here|current listing)|cari di halaman ini|saring|filtrar|filtra|filtrer|filtern)\s+(?:(?:for|by|to|with|untuk|berdasarkan|por|par|nach)\s+)?(.+)$/i);
	if (!filter) return;
	const value = filter[1].replace(/^["“]|["”]$/g, '').trim();
	if (/^filter by /i.test(query) && sortValue(value)) return { type: 'sort', value } as const;
	return { type: 'filter', value } as const;
}

function visible(node: HTMLElement) {
	return node.getClientRects().length && !node.closest('form, dialog, [hidden], [inert], [aria-hidden=true], [contenteditable]');
}

function searchField() {
	let selector = '#content .component-list-search-wrap input.component-list-search[type=search]:enabled';
	if (listingRoute.test(location.pathname)) selector = '#content .dir-controls input.dir-search-input[type=search]:enabled';
	else if (!/^\/(doc|documentation)\/?$/.test(location.pathname)) return;
	const fields = Array.from(document.querySelectorAll<HTMLInputElement>(selector)).filter(visible);
	if (fields.length === 1 && !fields[0].readOnly) return fields[0];
}

function sortField() {
	if (!listingRoute.test(location.pathname)) return;
	const fields = document.querySelectorAll<HTMLSelectElement>('#content .dir-controls select.dir-sort-select:enabled');
	if (fields.length === 1 && visible(fields[0])) return fields[0];
}

export function sortChoices() {
	const select = sortField();
	if (!select) return [];
	return Array.from(select.options).filter(option => !option.disabled && !option.hidden && Object.hasOwn(sorts, option.value))
		.map(option => ({ value: option.value, label: option.label }));
}

export function applyListing(action: NonNullable<ReturnType<typeof listingCommand>>) {
	if (action.type === 'filter') {
		const field = searchField();
		if (!field) return { message: 'There’s no search filter on this page. Try “search for” followed by a topic.', found: false };
		field.value = action.value;
		field.dispatchEvent(new Event('input', { bubbles: true }));
		if (!action.value) return { message: 'Search filter cleared.', found: true };
		return { message: `Filtered this page by “${action.value}”.`, found: true };
	}
	const select = sortField();
	const choices = sortChoices();
	if (action.type === 'filters') {
		if (!searchField() && !choices.length) return { message: 'There are no listing filters on this page.', found: false };
		return { message: 'Try “filter by Java” or “clear filter”.', found: true, choices };
	}
	if (!select || !choices.length) return { message: 'This page has no sorting dropdown.', found: false };
	const choice = choices.find(option => option.value === sortValue(action.value));
	if (!choice) return { message: 'Choose one of the available sort orders.', found: false, choices };
	select.value = choice.value;
	select.dispatchEvent(new Event('change', { bubbles: true }));
	return { message: `Sorted by ${choice.label}.`, found: true };
}
