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
let silentAudioElement = null;
let mediaStreamDestination = null;
let audioElement = null;
let masterGainNode = null;

// UI Elements
let statusIndicators = {};
let logContainer = null;

// Register Service Worker for PWA support
async function registerServiceWorker() {
	if ('serviceWorker' in navigator) {
		try {
			const registration = await navigator.serviceWorker.register('/sw.js');
			addLog('success', 'Service Worker registered (PWA enabled)');
			
			// Check for updates
			registration.addEventListener('updatefound', () => {
				const newWorker = registration.installing;
				newWorker.addEventListener('statechange', () => {
					if (newWorker.state === 'installed' && navigator.serviceWorker.controller) {
						addLog('info', 'New version available! Refresh to update.');
					}
				});
			});
		} catch (err) {
			addLog('warning', `Service Worker registration failed: ${err.message}`);
		}
	} else {
		addLog('warning', 'Service Worker not supported (limited PWA features)');
	}
}

// Initialize app when DOM is ready
function initializeApp() {
	addLog('info', 'Initializing application...');
	registerServiceWorker();
	startConnection();
	startAudioContextMonitor();
	setupMediaSession();
	showPWAInstallPrompt();
	// Note: setupVisibilityHandling() is called after audio initialization
}

// Fetch session cookie
async function fetchSessionCookie() {
	try {
		addLog('info', 'Fetching session cookie from /stream...');
		const response = await fetch('/stream', {
			method: 'GET',
			credentials: 'include', // Ensure cookies are included
			cache: 'no-cache'
		});
		
		if (!response.ok) {
			throw new Error(`Server returned ${response.status}: ${response.statusText}`);
		}
		
		// NOTE: Cookie is httpOnly, so JavaScript cannot read it via document.cookie
		// But the browser WILL send it with WebSocket connection
		// We just trust that if the fetch succeeded, the cookie was set
		addLog('success', '✓ Session established (cookie set by server)');
		console.log('[Cookie Debug] Session cookie is httpOnly (hidden from JS but sent with requests)');
		
		return true;
	} catch (error) {
		addLog('error', `Failed to fetch session: ${error.message}`);
		console.error('[Cookie Debug] Fetch failed:', error);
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
		// NOTE: Cookie is httpOnly, so we can't check it via document.cookie
		// But the browser will automatically send it with the WebSocket connection
		console.log('[WebSocket Debug] Connecting to WebSocket (cookie is httpOnly, sent automatically by browser)');
		
		addLog('info', `Connecting to WebSocket (${socketUrl})...`);
		updateStatus('websocket', 'warning', 'Connecting');
		
		connection = new WebSocket(socketUrl);

		connection.addEventListener('open', () => {
			addLog('success', '✓ WebSocket connected successfully');
			updateStatus('websocket', 'success', 'Connected');
			reconnectAttempts = 0;
			console.log('[WebSocket Debug] Connection opened, ready state:', connection.readyState);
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
						
						// Log first audio data received
						if (audioBufferQueue.length === 1) {
							addLog('success', `✓ Receiving audio data (${pcmData.length} bytes)`);
						}
					} catch (err) {
						console.error('Error processing audio data:', err);
						addLog('error', `Audio processing error: ${err.message}`);
					}
				} else {
					if (!audioContext) {
						addLog('warning', 'Received audio but context not initialized');
					} else if (audioContext.state !== 'running') {
						addLog('warning', `Received audio but context is ${audioContext.state}`);
					}
				}
			}
		});

		connection.addEventListener('close', (event) => {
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
			const wasClean = event.wasClean ? 'clean' : 'unclean';
			
			addLog('error', `WebSocket closed: ${meaning} (code ${event.code}, ${wasClean})`);
			console.error(`[WebSocket Debug] Close event:`, {
				code: event.code,
				reason: event.reason || 'No reason provided',
				wasClean: event.wasClean,
				meaning: meaning,
				cookies: document.cookie
			});
			
			// Special handling for invalid session
			if (event.code === 1008) {
				addLog('error', '🔒 Session invalid! Cookie may have expired.');
				addLog('info', 'Will fetch new cookie on reconnect...');
				reconnectAttempts = 0; // Reset to fetch new cookie immediately
			}
			
			updateStatus('websocket', 'error', `Closed (${event.code})`);
			attemptReconnect();
		});

		connection.addEventListener('error', (err) => {
			console.error('[WebSocket Debug] Error event:', err);
			addLog('error', 'WebSocket error occurred (check console for details)');
		});

	} catch (error) {
		addLog('error', `Failed to connect: ${error.message}`);
		updateStatus('websocket', 'error', 'Error');
		attemptReconnect();
	}
}

function attemptReconnect() {
	if (reconnectAttempts >= MAX_RECONNECT_ATTEMPTS) {
		addLog('error', `Max reconnection attempts (${MAX_RECONNECT_ATTEMPTS}) reached`);
		addLog('info', 'Please refresh the page to try again');
		updateStatus('websocket', 'error', 'Failed');
		return;
	}

	reconnectAttempts++;
	const delay = Math.min(1000 * Math.pow(2, reconnectAttempts - 1), 30000);
	
	addLog('warning', `Reconnecting in ${delay/1000}s... (attempt ${reconnectAttempts}/${MAX_RECONNECT_ATTEMPTS})`);
	
	setTimeout(async () => {
		// Fetch fresh cookie before reconnecting
		addLog('info', 'Fetching fresh cookie before reconnect...');
		const hasCookie = await fetchSessionCookie();
		
		if (hasCookie) {
			connectWebSocket();
		} else {
			addLog('error', 'Failed to get cookie, will retry...');
			attemptReconnect();
		}
	}, delay);
}

// Create MediaStream destination for iOS lock screen support
function createMediaStreamDestination() {
	try {
		addLog('info', 'Creating MediaStream for iOS lock screen support...');
		
		// Create a master gain node for routing
		masterGainNode = audioContext.createGain();
		masterGainNode.gain.value = 1.0;
		
		// Connect master gain to speakers
		masterGainNode.connect(audioContext.destination);
		
		// Create a destination that outputs to a MediaStream
		mediaStreamDestination = audioContext.createMediaStreamDestination();
		
		// Connect master gain to MediaStream (for iOS lock screen)
		masterGainNode.connect(mediaStreamDestination);
		
		addLog('info', '✓ Audio routing created (optimized for performance)');
		
		// Verify the stream has audio tracks
		if (mediaStreamDestination.stream.getAudioTracks().length === 0) {
			addLog('warning', 'MediaStream has no audio tracks, lock screen may not work');
		} else {
			addLog('info', `✓ MediaStream has ${mediaStreamDestination.stream.getAudioTracks().length} audio track(s)`);
		}
		
		// Create an audio element to play the stream
		audioElement = document.createElement('audio');
		audioElement.srcObject = mediaStreamDestination.stream;
		audioElement.autoplay = false; // Don't autoplay, we'll start it explicitly
		audioElement.volume = 0.01; // Very quiet - just for iOS session, not for listening
		audioElement.muted = false; // Not muted (iOS ignores muted audio for session)
		audioElement.loop = false; // Don't loop old audio when stream stops
		audioElement.setAttribute('playsinline', '');
		audioElement.setAttribute('webkit-playsinline', '');
		
		// Prevent buffering issues
		audioElement.preload = 'none';
		
		// Handle audio element events
		audioElement.addEventListener('play', () => {
			addLog('success', '🔊 MediaStream playing (lock screen support active)');
		});
		
		audioElement.addEventListener('pause', () => {
			if (isPlaying) {
				addLog('warning', 'MediaStream paused, attempting resume...');
				setTimeout(() => {
					if (audioElement && audioElement.paused && isPlaying) {
						audioElement.play().catch(err => {
							addLog('error', `Resume failed: ${err.message}`);
						});
					}
				}, 100);
			}
		});

		audioElement.addEventListener('error', (err) => {
			addLog('error', `MediaStream error: ${err.message || err}`);
		});

		audioElement.addEventListener('canplay', () => {
			addLog('info', '✓ MediaStream ready to play');
		});
		
		addLog('success', '✓ MediaStream setup complete');
		
		// Setup interruption handlers now that audio element exists
		setupAudioInterruptionHandlers();
	} catch (err) {
		addLog('error', `MediaStream setup failed: ${err.message}`);
		addLog('warning', 'Audio will work but lock screen support may be limited');
		// Don't throw - allow audio to continue without MediaStream
	}
}

// Create and play silent audio to maintain iOS audio session
function createSilentAudioKeepAlive() {
	// Create a silent audio data URL (1 second of silence)
	const tempContext = new (window.AudioContext || window.webkitAudioContext)();
	const buffer = tempContext.createBuffer(1, tempContext.sampleRate, tempContext.sampleRate);
	
	// Create a temporary offline context to render to WAV
	const offlineContext = new OfflineAudioContext(1, tempContext.sampleRate, tempContext.sampleRate);
	const source = offlineContext.createBufferSource();
	source.buffer = buffer;
	source.connect(offlineContext.destination);
	source.start(0);
	
	offlineContext.startRendering().then(renderedBuffer => {
		// Convert to WAV blob
		const wavBlob = bufferToWave(renderedBuffer, renderedBuffer.length);
		const url = URL.createObjectURL(wavBlob);
		
		// Create audio element that loops
		silentAudioElement = document.createElement('audio');
		silentAudioElement.src = url;
		silentAudioElement.loop = true;
		silentAudioElement.volume = 0.01; // Nearly silent but not 0 (iOS needs some volume)
		silentAudioElement.setAttribute('playsinline', '');
		silentAudioElement.setAttribute('webkit-playsinline', '');
		
		// Add event listeners
		silentAudioElement.addEventListener('ended', () => {
			addLog('warning', 'Silent audio ended unexpectedly, restarting...');
			silentAudioElement.play();
		});

		silentAudioElement.addEventListener('pause', () => {
			if (isPlaying) {
				addLog('warning', 'Silent audio paused, attempting to resume...');
				setTimeout(() => {
					if (silentAudioElement && silentAudioElement.paused && isPlaying) {
						silentAudioElement.play().catch(err => {
							console.error('Failed to resume silent audio:', err);
						});
					}
				}, 100);
			}
		});

		silentAudioElement.addEventListener('play', () => {
			console.log('[iOS Audio] Silent audio playing');
		});

		silentAudioElement.addEventListener('canplaythrough', () => {
			console.log('[iOS Audio] Silent audio ready to play');
		});
		
		// Play the silent audio
		silentAudioElement.play().then(() => {
			addLog('success', 'iOS audio session keepalive active');
			// Setup visibility handling after silent audio is ready
			setupVisibilityHandling();
		}).catch(err => {
			addLog('error', `Keepalive audio failed: ${err.message}`);
			addLog('warning', 'Background audio may not work properly on iOS');
			// Setup visibility handling anyway
			setupVisibilityHandling();
		});
	});
}

// Convert AudioBuffer to WAV Blob
function bufferToWave(abuffer, len) {
	const numOfChan = abuffer.numberOfChannels;
	const length = len * numOfChan * 2 + 44;
	const buffer = new ArrayBuffer(length);
	const view = new DataView(buffer);
	const channels = [];
	let i, sample, offset = 0, pos = 0;

	// Write WAV header
	setUint32(0x46464952); // "RIFF"
	setUint32(length - 8); // file length - 8
	setUint32(0x45564157); // "WAVE"
	setUint32(0x20746d66); // "fmt " chunk
	setUint32(16); // length = 16
	setUint16(1); // PCM (uncompressed)
	setUint16(numOfChan);
	setUint32(abuffer.sampleRate);
	setUint32(abuffer.sampleRate * 2 * numOfChan); // avg. bytes/sec
	setUint16(numOfChan * 2); // block-align
	setUint16(16); // 16-bit
	setUint32(0x61746164); // "data" - chunk
	setUint32(length - pos - 4); // chunk length

	// Write interleaved data
	for (i = 0; i < abuffer.numberOfChannels; i++)
		channels.push(abuffer.getChannelData(i));

	while (pos < length) {
		for (i = 0; i < numOfChan; i++) {
			sample = Math.max(-1, Math.min(1, channels[i][offset]));
			sample = (0.5 + sample < 0 ? sample * 32768 : sample * 32767) | 0;
			view.setInt16(pos, sample, true);
			pos += 2;
		}
		offset++;
	}

	function setUint16(data) {
		view.setUint16(pos, data, true);
		pos += 2;
	}

	function setUint32(data) {
		view.setUint32(pos, data, true);
		pos += 4;
	}

	return new Blob([buffer], { type: 'audio/wav' });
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
			sampleRate: AUDIO_CONFIG.sampleRate,
			latencyHint: 'playback'
		});

		updateStatus('audioContext', 'success', audioContext.state);
		addLog('success', `Audio context created (${audioContext.state})`);

		// Create MediaStream destination for iOS lock screen support
		createMediaStreamDestination();

		// Create silent audio keepalive as fallback
		createSilentAudioKeepAlive();

		// Start playback loop
		startPlayback();

	} catch (err) {
		addLog('error', `Failed to initialize audio: ${err.message}`);
		updateStatus('audioContext', 'error', 'Failed');
	}
}

// Update debug info display
function updateDebugInfo() {
	const debugElement = document.getElementById('debug-info');
	if (!debugElement) return;
	
	const info = [];
	
	// Note: Cookie is httpOnly so we can't check it here
	// If WebSocket is connected, cookie is working
	info.push(`Session Cookie: httpOnly (hidden from JS, auto-sent by browser)`);
	
	// WebSocket status with ready state
	if (connection) {
		const readyStates = {
			[WebSocket.CONNECTING]: 'connecting...',
			[WebSocket.OPEN]: 'connected ✓',
			[WebSocket.CLOSING]: 'closing...',
			[WebSocket.CLOSED]: 'closed ✗'
		};
		info.push(`WebSocket: ${readyStates[connection.readyState] || 'unknown'}`);
	} else {
		info.push(`WebSocket: not initialized`);
	}
	
	info.push(`AudioContext: ${audioContext ? audioContext.state : 'not created'}`);
	info.push(`Master Gain: ${masterGainNode ? '✓ created' : '✗ not available'}`);
	info.push(`MediaStream: ${mediaStreamDestination ? '✓ created' : '✗ not available'}`);
	info.push(`Audio Element: ${audioElement ? (audioElement.paused ? 'paused' : `playing (vol: ${audioElement.volume})`) : '✗ not available'}`);
	info.push(`Silent Audio: ${silentAudioElement ? (silentAudioElement.paused ? 'paused' : 'playing') : '✗ not available'}`);
	info.push(`Playing: ${isPlaying ? 'yes ▶️' : 'no ⏸️'}`);
	info.push(`Buffer Queue: ${audioBufferQueue.length} chunks`);
	info.push(`Reconnect Attempts: ${reconnectAttempts}/${MAX_RECONNECT_ATTEMPTS}`);
	
	if (mediaStreamDestination && mediaStreamDestination.stream) {
		const tracks = mediaStreamDestination.stream.getAudioTracks();
		info.push(`MediaStream Tracks: ${tracks.length} (${tracks.map(t => t.enabled ? 'enabled' : 'disabled').join(', ')})`);
	}
	
	debugElement.innerHTML = info.map(line => `<div>• ${line}</div>`).join('');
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
		
		// Update debug info
		updateDebugInfo();

		// Auto-resume if suspended (common on iOS)
		if (state === 'suspended' && isPlaying) {
			console.log('[iOS Audio] Context suspended, attempting resume...');
			audioContext.resume().then(() => {
				addLog('success', 'Audio context resumed');
				updateMediaSessionState('playing');
				
				// Also ensure MediaStream audio is playing
				if (audioElement && audioElement.paused) {
					audioElement.play();
				}
			}).catch(err => {
				addLog('error', `Failed to resume audio: ${err.message}`);
			});
		}
	}, 1000);
}

// Handle audio interruptions (phone calls, other apps, etc.) on iOS
function setupAudioInterruptionHandlers() {
	// Handle audio session interruptions
	document.addEventListener('visibilitychange', () => {
		if (!document.hidden && isPlaying) {
			// Page became visible again, ensure audio is running
			setTimeout(() => {
				if (audioContext && audioContext.state === 'suspended') {
					audioContext.resume();
				}
				if (audioElement && audioElement.paused) {
					audioElement.play();
				}
				if (silentAudioElement && silentAudioElement.paused) {
					silentAudioElement.play();
				}
			}, 100);
		}
	});

	// iOS-specific: handle when audio session is interrupted (phone calls, etc.)
	if (audioElement) {
		// These events fire when iOS interrupts the audio session
		audioElement.addEventListener('webkitbeginfullscreen', () => {
			console.log('[iOS Audio] Fullscreen begin');
		});

		audioElement.addEventListener('webkitendfullscreen', () => {
			console.log('[iOS Audio] Fullscreen end, resuming...');
			if (isPlaying && audioElement.paused) {
				audioElement.play();
			}
		});
	}
}

// Setup MediaSession API for iOS background audio support
function setupMediaSession() {
	if ('mediaSession' in navigator) {
		navigator.mediaSession.metadata = new MediaMetadata({
			title: 'Audio Loopback Stream',
			artist: 'Live Audio',
			album: 'System Audio Capture',
			artwork: [
				{ src: '/audio.svg', sizes: '512x512', type: 'image/svg+xml' },
			]
		});

		// Define action handlers for iOS lock screen controls
		navigator.mediaSession.setActionHandler('play', () => {
			addLog('info', '▶️ Play requested via lock screen');
			console.log('[iOS Audio] Play action triggered from lock screen');
			
			if (audioContext) {
				audioContext.resume().then(() => {
					addLog('success', 'Audio resumed via media controls');
					
					if (!isPlaying) {
						startPlayback();
					}
					
					// Ensure all audio elements are playing
					if (audioElement && audioElement.paused) {
						audioElement.play().then(() => {
							console.log('[iOS Audio] MediaStream resumed via play action');
						});
					}
					if (silentAudioElement && silentAudioElement.paused) {
						silentAudioElement.play();
					}
					
					updateMediaSessionState('playing');
				});
			}
		});

		navigator.mediaSession.setActionHandler('pause', () => {
			addLog('info', '⏸️ Pause requested via lock screen');
			console.log('[iOS Audio] Pause action triggered from lock screen');
			
			// Note: We don't actually pause on iOS to maintain session
			// Just acknowledge the action
			updateMediaSessionState('paused');
		});

		// Set initial state
		navigator.mediaSession.playbackState = 'none';

		addLog('success', 'MediaSession API configured for background audio');
	} else {
		addLog('warning', 'MediaSession API not available (background audio may not work)');
	}
}

// Update MediaSession playback state
function updateMediaSessionState(state) {
	if ('mediaSession' in navigator) {
		navigator.mediaSession.playbackState = state; // 'playing', 'paused', or 'none'
	}
}

// Handle page visibility changes to keep audio running
function setupVisibilityHandling() {
	document.addEventListener('visibilitychange', () => {
		if (document.hidden) {
			addLog('info', 'Page backgrounded, maintaining audio stream...');
			// Keep audio context alive when page is hidden
			if (audioContext && audioContext.state === 'suspended') {
				audioContext.resume().catch(err => {
					console.error('Failed to resume on background:', err);
				});
			}
			// Ensure MediaStream audio keeps playing
			if (audioElement && audioElement.paused) {
				audioElement.play().catch(err => {
					console.error('Failed to resume MediaStream audio:', err);
				});
			}
			// Ensure silent audio keeps playing
			if (silentAudioElement && silentAudioElement.paused) {
				silentAudioElement.play().catch(err => {
					console.error('Failed to resume silent audio:', err);
				});
			}
		} else {
			addLog('info', 'Page visible again');
			// Ensure audio context is running when page becomes visible
			if (audioContext && audioContext.state === 'suspended') {
				audioContext.resume().then(() => {
					addLog('success', 'Audio context resumed on page focus');
				});
			}
			// Resume MediaStream audio if paused
			if (audioElement && audioElement.paused) {
				audioElement.play();
			}
			// Resume silent audio if paused
			if (silentAudioElement && silentAudioElement.paused) {
				silentAudioElement.play();
			}
		}
	});

	// Handle page focus/blur events
	window.addEventListener('focus', () => {
		addLog('info', 'Window focused');
		if (audioContext && audioContext.state === 'suspended' && isPlaying) {
			audioContext.resume();
		}
		if (audioElement && audioElement.paused) {
			audioElement.play();
		}
		if (silentAudioElement && silentAudioElement.paused) {
			silentAudioElement.play();
		}
	});

	window.addEventListener('blur', () => {
		addLog('info', 'Window blurred, keeping audio alive...');
		// Ensure MediaStream audio continues
		if (audioElement && audioElement.paused) {
			audioElement.play();
		}
		// Ensure silent audio continues
		if (silentAudioElement && silentAudioElement.paused) {
			silentAudioElement.play();
		}
	});

	// Prevent page unload if audio is playing (warn user)
	window.addEventListener('beforeunload', (e) => {
		if (isPlaying && audioContext && audioContext.state === 'running') {
			e.preventDefault();
			e.returnValue = 'Audio is currently streaming. Are you sure you want to leave?';
			return e.returnValue;
		}
	});
}

// Start audio playback loop
function startPlayback() {
	if (isPlaying) {
		addLog('warning', 'Playback already active');
		return;
	}

	addLog('info', '▶️ Starting playback...');
	isPlaying = true;
	updateStatus('playback', 'success', 'Active');
	updateMediaSessionState('playing');
	
	// Start MediaStream audio for iOS lock screen (non-critical)
	if (audioElement) {
		// Reset to ensure we start fresh, not looping old audio
		if (audioElement.paused) {
			audioElement.currentTime = 0;
		}
		
		audioElement.play().then(() => {
			addLog('success', '✓ MediaStream started (lock screen support enabled)');
		}).catch(err => {
			// Not critical - audio will still work
			addLog('info', `MediaStream not started: ${err.message}`);
			addLog('info', '(Audio will play normally, lock screen support may be limited)');
		});
	} else {
		addLog('info', 'MediaStream not available (lock screen support may be limited)');
	}
	
	// Ensure silent audio is playing for iOS (non-critical)
	if (silentAudioElement && silentAudioElement.paused) {
		silentAudioElement.play().catch(err => {
			// Not critical
			console.warn('Silent audio not started:', err);
		});
	}
	
	addLog('success', '✅ Playback active - listening for audio data...');

	let bufferCount = 0;
	let lastLogTime = 0;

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
			
			// Connect to master gain node (which routes to both speakers and MediaStream)
			if (masterGainNode) {
				source.connect(masterGainNode);
			} else {
				// Fallback: connect directly to speakers if master gain not available
				source.connect(audioContext.destination);
			}
			
			source.start(0);
			
			// Log every 100 buffers
			bufferCount++;
			const now = Date.now();
			if (bufferCount % 100 === 0 || now - lastLogTime > 5000) {
				addLog('info', `✓ Playing audio (${bufferCount} buffers processed)`);
				lastLogTime = now;
			}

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
	updateMediaSessionState('paused');
	updateBufferStatus();
	
	// Pause the MediaStream audio to prevent looping
	if (audioElement) {
		audioElement.pause();
		audioElement.currentTime = 0;
	}
	
	// Keep WebSocket connection open - don't close it
	// Just stop processing audio buffers
	
	addLog('info', 'Playback paused (WebSocket connection maintained)');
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

// Show PWA install prompt for better background audio support
function showPWAInstallPrompt() {
	// Check if already installed
	if (window.matchMedia('(display-mode: standalone)').matches) {
		addLog('success', 'Running as installed PWA (enhanced background support)');
		return;
	}

	// Detect iOS
	const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) && !window.MSStream;
	
	if (isIOS) {
		// iOS users need manual instructions
		setTimeout(() => {
			const installMsg = document.createElement('div');
			installMsg.className = 'pwa-install-prompt';
			installMsg.innerHTML = `
				<div class="pwa-prompt-content">
					<strong>💡 For better background audio on iOS:</strong>
					<ol>
						<li>Tap the Share button <span style="font-size: 1.2em;">⎋</span></li>
						<li>Select "Add to Home Screen"</li>
						<li>Launch from your home screen</li>
					</ol>
					<button id="dismiss-pwa-prompt" class="btn-clear">Got it</button>
				</div>
			`;
			document.body.appendChild(installMsg);
			
			document.getElementById('dismiss-pwa-prompt').addEventListener('click', () => {
				installMsg.remove();
			});
		}, 5000);
	}

	// Handle desktop/Android install prompt
	let deferredPrompt;
	window.addEventListener('beforeinstallprompt', (e) => {
		e.preventDefault();
		deferredPrompt = e;
		
		addLog('info', 'App can be installed for better performance');
		
		const installBtn = document.createElement('button');
		installBtn.className = 'btn-primary pwa-install-btn';
		installBtn.textContent = '📱 Install App';
		installBtn.onclick = async () => {
			deferredPrompt.prompt();
			const { outcome } = await deferredPrompt.userChoice;
			if (outcome === 'accepted') {
				addLog('success', 'App installed successfully');
			}
			installBtn.remove();
			deferredPrompt = null;
		};
		
		document.querySelector('.controls').appendChild(installBtn);
	});
}

// UI Setup
function setupUI() {
	const app = document.getElementById('app');
	const isPWA = window.matchMedia('(display-mode: standalone)').matches;
	const pwaIndicator = isPWA ? '<span class="pwa-badge">📱 PWA Mode</span>' : '';
	
	app.innerHTML = `
		<h1>Audio Loopback Streamer ${pwaIndicator}</h1>
		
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

			<!-- Debug Info -->
			<div class="debug-panel" style="margin-top: 1rem; padding: 0.75rem; background: rgba(0,0,0,0.3); border-radius: 6px; font-size: 0.8rem; text-align: left;">
				<div style="font-weight: 600; margin-bottom: 0.5rem;">🔍 Debug Info (for troubleshooting)</div>
				<div id="debug-info" style="font-family: monospace; line-height: 1.6;"></div>
			</div>

			<!-- Controls -->
			<div class="controls">
				<button id="btn-start-audio" class="btn-primary">🎵 Start Audio</button>
				<button id="btn-stop-audio" class="btn-warning" style="display: none;">⏸️ Pause Playback</button>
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

	function togglePlayback() {
		if (isPlaying) {
			stopPlayback();
			btnStopAudio.textContent = '▶️ Resume Playback';
		} else {
			startPlayback();
			btnStopAudio.textContent = '⏸️ Pause Playback';
		}
	}

	btnStartAudio.addEventListener('click', () => {
		initializeAudioContext();
		btnStartAudio.style.display = 'none';
		btnStopAudio.style.display = 'inline-block';
	});

	btnStopAudio.addEventListener('click', togglePlayback);

	btnClearLogs.addEventListener('click', clearLogs);
	
	// Add test tone button for debugging
	const testToneBtn = document.createElement('button');
	testToneBtn.className = 'btn-clear';
	testToneBtn.textContent = '🔊 Test Tone';
	testToneBtn.style.marginLeft = 'auto';
	testToneBtn.onclick = () => {
		if (!audioContext) {
			addLog('error', 'Audio context not initialized - click "Start Audio" first');
			return;
		}
		
		addLog('info', 'Playing test tone...');
		const oscillator = audioContext.createOscillator();
		const gainNode = audioContext.createGain();
		oscillator.connect(gainNode);
		
		// Connect through master gain (routes to both speakers and MediaStream)
		if (masterGainNode) {
			gainNode.connect(masterGainNode);
		} else {
			gainNode.connect(audioContext.destination);
		}
		
		oscillator.frequency.value = 440; // A4 note
		gainNode.gain.value = 0.3;
		oscillator.start();
		
		setTimeout(() => {
			oscillator.stop();
			addLog('success', 'Test tone complete - if you heard it, audio works!');
		}, 500);
	};
	
	document.querySelector('.controls').appendChild(testToneBtn);
}

// Initialize everything when DOM is ready
setupUI();
initializeApp();


