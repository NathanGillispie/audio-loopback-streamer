import './style.css'
import { setupUI, updateStatus } from './ui.js';

// Use same-origin WebSocket via Vite proxy to avoid cross-origin issues on iOS Safari
const socketUrl = `ws://${window.location.host}/ws`;

const AUDIO_CONFIG = {
	sampleRate: 48000,
	channels: 2
};

// Application state
let isPlaying = false;
let audioContext;
let audioBufferQueue = [];

// UI Helper function
function updateBufferStatus() {
	updateStatus('buffer', 'info', `${audioBufferQueue.length} chunks`);
}

// Initialize AudioContext on user interaction (browsers block autoplay)
function initializeAudioContext() {
	try {
		if (audioContext) {
			console.log('Warning, audio already initialized');
			return;
		}

		audioContext = new AudioContext({
			sampleRate: AUDIO_CONFIG.sampleRate,
			latencyHint: 'playback'
		});

		audioContext.onstatechange = () => {
			const state = audioContext.state;
			switch(state) {
				case 'closed':
					updateStatus('audioContext', 'error', 'Closed');
					break;
				case 'running':
					updateStatus('audioContext', 'success', 'Running');
					break;
				case 'interrupted':
					updateStatus('audioContext', 'error', 'Interrupted');
					break;
				case 'suspended':
					updateStatus('audioContext', 'warning', 'Suspended');
					break;
			}
		}

		updateStatus('audioContext', 'success', audioContext.state);
		startPlayback();
	} catch (err) {
		console.error('[AudioContext] Initialization error:', err.message);
		updateStatus('audioContext', 'error', 'Failed');
	}
};


function startPlayback() {
	if (isPlaying) {
		console.log('Warning: playback already active')
		return;
	}

	isPlaying = true;
	console.info('Starting playback...');
	updateStatus('playback', 'success', 'Active');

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

function stopPlayback() {
	isPlaying = false;

	audioBufferQueue = [];
	updateStatus('playback', 'info', 'Stopped');
	updateBufferStatus();
	
	// Keep WebSocket connection open - don't close it
	// Just stop processing audio buffers
	
	console.info('Playback paused (WebSocket connection maintained)');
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
	return new Promise((resolve, reject) => {
		console.log('[WebSocket Debug] Connecting...');
		updateStatus('websocket', 'warning', 'Connecting');

		const ws = new WebSocket(url);
		let settled = false;

		function handleConnected() {
			clearTimeout(timeout);
			clearInterval(readyStatePoller);
			if (settled) return;
			settled = true;
			updateStatus('websocket', 'success', 'Connected');
			console.log('[WebSocket Debug] Connection opened, ready state:', ws.readyState);
			resolve(ws);
		}

		// Poll readyState for iOS Safari which sometimes doesn't fire onopen
		const readyStatePoller = setInterval(() => {
			console.log('[WebSocket Debug] Polling readyState:', ws.readyState);
			if (ws.readyState === WebSocket.OPEN) {
				console.log('[WebSocket Debug] Detected OPEN via polling (onopen never fired)');
				handleConnected();
			}
		}, 200);

		// Timeout for connections that get stuck in CONNECTING state
		const timeout = setTimeout(() => {
			clearInterval(readyStatePoller);
			if (settled) return;
			settled = true;
			console.error('[WebSocket Debug] Connection timeout - stuck in CONNECTING state');
			ws.close();
			updateStatus('websocket', 'error', 'Timeout');
			reject(new Error('WebSocket connection timeout'));
		}, 3000);

		ws.onopen = () => {
			handleConnected();
		};

		ws.onerror = (err) => {
			clearTimeout(timeout);
			clearInterval(readyStatePoller);
			console.error('[WebSocket Debug] Error event:', err);
			if (settled) return;
			settled = true;
			updateStatus('websocket', 'error', 'Failed');
			reject(err);
		};

		ws.onclose = (event) => {
			clearTimeout(timeout);
			clearInterval(readyStatePoller);
			const closeCodeMeanings = {
				1000: 'Normal closure',
				1001: 'Going away',
				1002: 'Protocol error',
				1003: 'Unsupported data',
				1006: 'Abnormal closure (no close frame)',
				1007: 'Invalid data',
				1008: 'Policy violation (likely invalid session/cookie)',
				1009: 'Message too big',
				1010: 'Extension required',
				1011: 'Unexpected condition',
				1015: 'TLS handshake failure'
			};
		
			const meaning = closeCodeMeanings[event.code] || 'Unknown reason';

			if (event.code === 1006) {
				console.error("[WebSocket Debug] Is the backend server running?")
			}

			console.error(`[WebSocket Debug] Close event:`, {
				code: event.code,
				reason: event.reason || 'No reason provided',
				wasClean: event.wasClean,
				meaning: meaning,
				cookies: document.cookie
			});
			
			updateStatus('websocket', 'error', `Closed (${event.code})`);
			
			if (!settled) {
				settled = true;
				reject(new Error(`WebSocket closed during connection: ${event.code}`));
			}
		};

		ws.onmessage = async (event) => {
			if (!audioContext) return;

			const data = event.data;
			if (!(data instanceof Blob)) return;

			const buffer = await data.arrayBuffer();
			const pcmData = new Uint8Array(buffer);
			if (isPlaying) {
				audioBufferQueue.push(pcmData);
				updateBufferStatus();
			}
		};
	});
}

// MAIN ENTRY POINT
setupUI();

// Setup button handlers
const btnStartAudio = document.getElementById('btn-start-audio');
const btnStopAudio = document.getElementById('btn-stop-audio');

btnStartAudio.addEventListener('click', () => {
	initializeAudioContext();
	btnStartAudio.style.display = 'none';
	btnStopAudio.style.display = 'inline-block';
});

btnStopAudio.addEventListener('click', togglePlayback);

function togglePlayback() {
	if (isPlaying) {
		stopPlayback();
		btnStopAudio.textContent = '▶️ Resume Playback';
		btnStopAudio.classList.remove('btn-clear');
		btnStopAudio.classList.add('btn-success');
	} else {
		startPlayback();
		btnStopAudio.textContent = '⏸️ Pause Playback';
		btnStopAudio.classList.remove('btn-success');
		btnStopAudio.classList.add('btn-clear');
	}
}

document.addEventListener("DOMContentLoaded", async () => {
	const maxRetries = 3;
	for (let attempt = 1; attempt <= maxRetries; attempt++) {
		try {
			await iCanHasWebSocket(socketUrl);
			updateStatus('websocket', 'success', 'Connected');
			return;
		} catch (err) {
			console.error(`[WebSocket] Attempt ${attempt}/${maxRetries} failed:`, err.message);
			await new Promise(r => setTimeout(r, 1000));
			if (attempt === maxRetries) {
				updateStatus('websocket', 'error', `Failed ${maxRetries} tries. Check server.`);
			} else {
				updateStatus('websocket', 'warning', `Retrying (${attempt}/${maxRetries})...`);
			}
			await new Promise(r => setTimeout(r, 1000));
		}
	}
});

