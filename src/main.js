import './style.css'

const socketUrl = `ws://${window.location.hostname}:3000/stream`;
let connection = null;
let isPlaying = false;

const AUDIO_CONFIG = {
	sampleRate: 48000,
	channels: 2
};

let audioContext;
let audioBufferQueue = [];

// Initialize AudioContext on user interaction (browsers block autoplay)
document.body.addEventListener('click', async () => {
	if (!audioContext) {
		audioContext = new AudioContext({ sampleRate: AUDIO_CONFIG.sampleRate });
		console.log('AudioContext initialized');
		startPlayback();
	}
});


function startPlayback() {
	if (isPlaying) return;
	isPlaying = true;

	function playNextBuffer() {
		if (audioBufferQueue.length === 0 || audioBufferQueue.at(-1).length === 0) {
			requestAnimationFrame(playNextBuffer);
			return;
		}

		const pcmData = audioBufferQueue.shift();
		const float32Data = convertPCMToFloat32(pcmData);

		// Create AudioBuffer
		const audioBuffer = audioContext.createBuffer(
			AUDIO_CONFIG.channels,
			float32Data.length / AUDIO_CONFIG.channels,
			AUDIO_CONFIG.sampleRate
		);

		// Copy data to channels
		for (let channel = 0; channel < AUDIO_CONFIG.channels; channel++) {
			const channelData = audioBuffer.getChannelData(channel);
			for (let i = 0; i < float32Data.length; i += AUDIO_CONFIG.channels) {
				channelData[i / AUDIO_CONFIG.channels] = float32Data[i + channel];
			}
		}

		// Play the buffer
		const source = audioContext.createBufferSource();
		source.buffer = audioBuffer;
		source.connect(audioContext.destination);
		source.start(0);

		// Schedule next buffer
		source.onended = playNextBuffer;
	}

	playNextBuffer();
}

function convertPCMToFloat32(pcmData) {
	const float32Data = new Float32Array(pcmData.length / 2);
	for (let i = 0; i < pcmData.length; i += 2) {
		// 16-bit PCM is little-endian
		let value = (pcmData[i + 1] << 8) | pcmData[i];
		if (value & 0x8000) {
			value -= 0x10000;
		}
		float32Data[i / 2] = value / 32768; // Normalize to [-1, 1]
	}
	return float32Data;
}

async function iCanHasWebSocket(url) {
	try {
		connection = new WebSocket(url);
		connection.addEventListener('message', async (event) => {
			if (!audioContext) return;

			const data = event.data;
			if (!(data instanceof Blob)) return;

			const buffer = await data.arrayBuffer();
			const pcmData = new Uint8Array(buffer);
			audioBufferQueue.push(pcmData);
		});

		return true;
	} catch (error) {
		console.error('haz no websocket connecshun :(', error);
		return false;
	}
}

function setStatusText(message) {
	document.querySelector('#status').innerHTML = message;
}

const hazSocket = await iCanHasWebSocket(socketUrl);

if (!hazSocket) {
	setStatusText("No haz web socket :(");
} else {
	setStatusText("Connected");
}

