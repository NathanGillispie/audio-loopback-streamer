// UI elements
let statusIndicators = {};

// Update status indicators
export function updateStatus(indicator, statusClass, text) {
	if (statusIndicators[indicator]) {
		const element = statusIndicators[indicator];
		element.className = `status-value status-${statusClass}`;
		element.textContent = text;
	}
}

// UI Setup
export function setupUI() {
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
				<button id="btn-stop-audio" class="btn-warning" style="display: none;">⏸️ Pause Playback</button>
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
}

