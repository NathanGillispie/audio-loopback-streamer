import './style.css'

const socketUrl = `ws://${window.location.hostname}:3000/stream`;

// Audio configuration
const AUDIO_CONFIG = {
	sampleRate: 48000,
	channels: 2
};

const MAX_LOG_ENTRIES = 100;

// Application state
let connection = null;
let audioContext = null;
let audioBufferQueue = [];
let isPlaying = false;
let logs = [];
let reconnectAttempts = 0;
const MAX_RECONNECT_ATTEMPTS = 10;

// UI Elements
let statusIndicators = {};
let logContainer = null;

// Initialize app when DOM is ready
function initializeApp() {
	addLog('info', 'Initializing application...');
	startConnection();
	startAudioContextMonitor();
}

// Fetch session cookie
async function fetchSessionCookie() {
	try {
		addLog('info', 'Fetching session cookie...');
		const response = await fetch('/stream');
		if (!response.ok) throw new Error("Failed to fetch session");
		addLog('success', 'Session cookie obtained');
		return true;
	} catch (error) {
		addLog('error', `Failed to fetch cookie: ${error.message}`);
		return false;
	}
}

// Connect to WebSocket with auto-reconnect
async function startConnection() {
	const hasCookie = await fetchSessionCookie();
	if (!hasCookie) {
		updateStatus('websocket', 'error', 'No Session');
		setTimeout(startConnection, 5000);
		return;
	}

	connectWebSocket();
}

function connectWebSocket() {
	try {
		addLog('info', 'Connecting to WebSocket...');
		updateStatus('websocket', 'warning', 'Connecting');
		
		connection = new WebSocket(socketUrl);

		connection.addEventListener('open', () => {
			addLog('success', 'WebSocket connected');
			updateStatus('websocket', 'success', 'Connected');
			reconnectAttempts = 0;
		});

		connection.addEventListener('message', async (event) => {
			const data = event.data;
			
			// Check if it's a text message (status/error) or binary (audio)
			if (typeof data === 'string') {
				try {
					const message = JSON.parse(data);
					const logType = message.type === 'error' ? 'error' : 
					               message.type === 'status' ? 'success' : 'info';
					addLog(logType, message.content);
				} catch (err) {
					addLog('info', data);
				}
			} else if (data instanceof Blob) {
				// Binary audio data
				if (audioContext && audioContext.state === 'running') {
					try {
						const buffer = await data.arrayBuffer();
						const pcmData = new Uint8Array(buffer);
						audioBufferQueue.push(pcmData);
						updateBufferStatus();
					} catch (err) {
						console.error('Error processing audio data:', err);
					}
				}
			}
		});

		connection.addEventListener('close', () => {
			addLog('warning', 'WebSocket disconnected');
			updateStatus('websocket', 'error', 'Disconnected');
			attemptReconnect();
		});

		connection.addEventListener('error', (err) => {
			console.error('WebSocket error:', err);
			addLog('error', 'WebSocket error occurred');
		});

	} catch (error) {
		addLog('error', `Failed to connect: ${error.message}`);
		updateStatus('websocket', 'error', 'Error');
		attemptReconnect();
	}
}

function attemptReconnect() {
	if (reconnectAttempts >= MAX_RECONNECT_ATTEMPTS) {
		addLog('error', 'Max reconnection attempts reached');
		updateStatus('websocket', 'error', 'Failed');
		return;
	}

	reconnectAttempts++;
	const delay = Math.min(1000 * Math.pow(2, reconnectAttempts - 1), 30000);
	
	addLog('warning', `Reconnecting in ${delay/1000}s... (attempt ${reconnectAttempts}/${MAX_RECONNECT_ATTEMPTS})`);
	
	setTimeout(() => {
		connectWebSocket();
	}, delay);
}

// Initialize audio context (requires user gesture for iOS)
function initializeAudioContext() {
	try {
		if (audioContext) {
			addLog('warning', 'Audio already initialized');
			return;
		}

		addLog('info', 'Initializing audio context...');
		
		audioContext = new (window.AudioContext || window.webkitAudioContext)({
			sampleRate: AUDIO_CONFIG.sampleRate
		});

		updateStatus('audioContext', 'success', audioContext.state);
		addLog('success', `Audio context created (${audioContext.state})`);

		// Start playback loop
		startPlayback();

	} catch (err) {
		addLog('error', `Failed to initialize audio: ${err.message}`);
		updateStatus('audioContext', 'error', 'Failed');
	}
}

// Monitor audio context state and auto-resume if suspended
function startAudioContextMonitor() {
	setInterval(() => {
		if (!audioContext) {
			updateStatus('audioContext', 'info', 'Not Started');
			return;
		}

		const state = audioContext.state;
		const statusClass = state === 'running' ? 'success' : 
		                   state === 'suspended' ? 'warning' : 'error';
		
		updateStatus('audioContext', statusClass, state);

		// Auto-resume if suspended (common on iOS)
		if (state === 'suspended') {
			addLog('warning', 'Audio context suspended, attempting to resume...');
			audioContext.resume().then(() => {
				addLog('success', 'Audio context resumed');
			}).catch(err => {
				addLog('error', `Failed to resume audio: ${err.message}`);
			});
		}
	}, 1000);
}

// Start audio playback loop
function startPlayback() {
	if (isPlaying) {
		addLog('warning', 'Playback already active');
		return;
	}

	isPlaying = true;
	updateStatus('playback', 'success', 'Active');
	addLog('success', 'Playback started');

	function playNextBuffer() {
		if (!isPlaying) return;

		if (!audioContext || audioContext.state !== 'running') {
			requestAnimationFrame(playNextBuffer);
			return;
		}

		if (audioBufferQueue.length === 0) {
			requestAnimationFrame(playNextBuffer);
			return;
		}

		try {
			const pcmData = audioBufferQueue.shift();
			updateBufferStatus();
			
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
		} catch (err) {
			console.error('Playback error:', err);
			addLog('error', `Playback error: ${err.message}`);
			requestAnimationFrame(playNextBuffer);
		}
	}

	playNextBuffer();
}

// Stop playback and clear buffer
function stopPlayback() {
	isPlaying = false;
	audioBufferQueue = [];
	updateStatus('playback', 'info', 'Stopped');
	updateBufferStatus();
	addLog('info', 'Playback stopped, buffer cleared');
}

// Convert 16-bit PCM to Float32Array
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

// Logging functions
function addLog(type, message) {
	const timestamp = new Date().toLocaleTimeString();
	logs.push({ type, message, timestamp });
	
	// Keep only last MAX_LOG_ENTRIES
	if (logs.length > MAX_LOG_ENTRIES) {
		logs = logs.slice(-MAX_LOG_ENTRIES);
	}
	
	renderLogs();
}

function clearLogs() {
	logs = [];
	renderLogs();
}

function renderLogs() {
	if (!logContainer) return;
	
	if (logs.length === 0) {
		logContainer.innerHTML = '<div class="log-empty">No logs yet</div>';
		return;
	}
	
	const logsHtml = logs.map(log => `
		<li class="log-entry log-${log.type}">
			<span class="log-timestamp">${log.timestamp}</span>
			<span class="log-message">${escapeHtml(log.message)}</span>
		</li>
	`).join('');
	
	logContainer.innerHTML = `<ul class="logs-list">${logsHtml}</ul>`;
	
	// Auto-scroll to bottom
	logContainer.scrollTop = logContainer.scrollHeight;
}

// Update status indicators
function updateStatus(indicator, statusClass, text) {
	if (statusIndicators[indicator]) {
		const element = statusIndicators[indicator];
		element.className = `status-value status-${statusClass}`;
		element.textContent = text;
	}
}

function updateBufferStatus() {
	updateStatus('buffer', 'info', `${audioBufferQueue.length} chunks`);
}

// Utility: Escape HTML
function escapeHtml(text) {
	const div = document.createElement('div');
	div.textContent = text;
	return div.innerHTML;
}

// UI Setup
function setupUI() {
	const app = document.getElementById('app');
	
	app.innerHTML = `
		<h1>Audio Loopback Streamer</h1>
		
		<div class="card">
			<!-- Status Panel -->
			<div class="status-panel">
				<div class="status-grid">
					<div class="status-item">
						<span class="status-label">WebSocket:</span>
						<span id="status-websocket" class="status-value status-info">Not Connected</span>
					</div>
					<div class="status-item">
						<span class="status-label">Audio Context:</span>
						<span id="status-audioContext" class="status-value status-info">Not Started</span>
					</div>
					<div class="status-item">
						<span class="status-label">Playback:</span>
						<span id="status-playback" class="status-value status-info">Stopped</span>
					</div>
					<div class="status-item">
						<span class="status-label">Buffer Queue:</span>
						<span id="status-buffer" class="status-value status-info">0 chunks</span>
					</div>
				</div>
			</div>

			<!-- Controls -->
			<div class="controls">
				<button id="btn-start-audio" class="btn-primary">🎵 Start Audio</button>
				<button id="btn-stop-audio" class="btn-warning" style="display: none;">⏸️ Stop Playback</button>
			</div>

			<!-- Logs -->
			<div class="logs-section">
				<div class="logs-header">
					<h3>System Logs</h3>
					<button id="btn-clear-logs" class="btn-clear">Clear</button>
				</div>
				<div id="logs-container" class="logs-container"></div>
			</div>
		</div>
	`;

	// Store references to status indicators
	statusIndicators = {
		websocket: document.getElementById('status-websocket'),
		audioContext: document.getElementById('status-audioContext'),
		playback: document.getElementById('status-playback'),
		buffer: document.getElementById('status-buffer')
	};

	logContainer = document.getElementById('logs-container');

	// Setup button handlers
	const btnStartAudio = document.getElementById('btn-start-audio');
	const btnStopAudio = document.getElementById('btn-stop-audio');
	const btnClearLogs = document.getElementById('btn-clear-logs');

	btnStartAudio.addEventListener('click', () => {
		initializeAudioContext();
		btnStartAudio.style.display = 'none';
		btnStopAudio.style.display = 'inline-block';
	});

	btnStopAudio.addEventListener('click', () => {
		stopPlayback();
	});

	btnClearLogs.addEventListener('click', clearLogs);
}

// Initialize everything when DOM is ready
setupUI();
initializeApp();


