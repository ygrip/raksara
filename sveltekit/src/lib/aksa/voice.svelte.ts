// Recognition is not in every browser's DOM types; Safari and Chrome also
// expose the prefixed constructor. Never open the microphone at mount time.
interface Recognition {
	lang: string;
	onresult: (event: SpeechRecognitionEvent) => void;
	onerror: (event: SpeechRecognitionErrorEvent) => void;
	onend: () => void;
	start(): void;
	abort(): void;
}
type RecognitionConstructor = new () => Recognition;

export function createVoice(dictate: (text: string) => void) {
	const browser = window as Window & {
		SpeechRecognition?: RecognitionConstructor;
		webkitSpeechRecognition?: RecognitionConstructor;
	};
	const Recognizer = browser.SpeechRecognition ?? browser.webkitSpeechRecognition;
	const synth = window.speechSynthesis;
	let microphone: Recognition | undefined;
	let utterance: SpeechSynthesisUtterance | undefined;
	let approved = false;
	const state = $state({
		canDictate: window.isSecureContext && typeof Recognizer === 'function',
		canRead: !!synth?.speak && typeof SpeechSynthesisUtterance === 'function',
		confirm: false, listening: false, speaking: false, notice: ''
	});

	function stop() {
		const previous = microphone;
		microphone = undefined;
		state.listening = false;
		state.confirm = false;
		state.notice = '';
		if (utterance) {
			utterance = undefined;
			state.speaking = false;
			synth.cancel();
		}
		previous?.abort();
	}

	function listen() {
		if (!Recognizer) return;
		if (state.listening || state.confirm) return stop();
		stop();
		if (!approved) {
			state.confirm = true;
			return;
		}
		try {
			const session = new Recognizer();
			microphone = session;
			session.lang = navigator.language;
			session.onresult = event => {
				if (microphone !== session) return;
				const words = event.results[event.resultIndex]?.[0]?.transcript.trim();
				if (!words) return;
				stop();
				dictate(words);
			};
			session.onerror = event => {
				if (microphone !== session) return;
				stop();
				if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
					state.notice = 'Microphone access denied. Check browser permissions or type instead.';
				} else if (event.error === 'no-speech') state.notice = 'No speech detected. Try again or type instead.';
				else state.notice = 'Voice input unavailable. Try typing your question.';
			};
			session.onend = () => {
				if (microphone !== session) return;
				microphone = undefined;
				state.listening = false;
			};
			state.listening = true;
			session.start();
		} catch (error) {
			microphone = undefined;
			state.listening = false;
			state.notice = 'Could not start voice input. You can still type.';
			console.warn('[Aksa] Speech recognition unavailable', error);
		}
	}

	function approve() {
		approved = true;
		state.confirm = false;
		listen();
	}

	function read(text: string) {
		if (state.speaking) return stop();
		stop();
		if (!state.canRead || !text) return;
		if (synth.speaking || synth.pending) {
			state.notice = 'Other speech is playing. Try again when it finishes.';
			return;
		}
		try {
			const speech = new SpeechSynthesisUtterance(text);
			speech.lang = document.documentElement.lang || navigator.language;
			utterance = speech;
			state.speaking = true;
			speech.onend = () => {
				if (utterance !== speech) return;
				utterance = undefined;
				state.speaking = false;
			};
			speech.onerror = () => {
				if (utterance !== speech) return;
				utterance = undefined;
				state.speaking = false;
				state.notice = 'Read aloud is unavailable. Check your device’s speech settings.';
			};
			synth.speak(speech);
		} catch (error) {
			utterance = undefined;
			state.speaking = false;
			state.notice = 'Could not read this answer aloud.';
			console.warn('[Aksa] Speech synthesis unavailable', error);
		}
	}
	return { state, stop, listen, approve, read };
}
