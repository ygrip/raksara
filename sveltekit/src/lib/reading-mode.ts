// Only mounted readers opt in. The page owns its layout and persistence.
let activeReader: ((enabled: boolean) => void) | undefined;

export function registerReader(setMode: (enabled: boolean) => void) {
	activeReader = setMode;
	return () => {
		if (activeReader === setMode) activeReader = undefined;
	};
}

export function requestReadingMode(enabled: boolean) {
	if (!activeReader) return false;
	activeReader(enabled);
	return true;
}
