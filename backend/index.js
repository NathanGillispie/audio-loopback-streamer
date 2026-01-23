import http from 'http';
import app from './app.js';
import { setupWebSocket } from './websocket.js';

const port = process.env.PORT || 3000;
const server = http.createServer(app);
server.keepAliveTimeout = 120 * 1000;
server.headersTimeout = 120 * 1000;

// attach websocket
setupWebSocket(server);

server.listen(port, () => {
  console.log(`App listening on port ${port}!`);
})

import { selectLoopbackDevice } from './devices.js';
import portAudio from 'naudiodon';
import { broadcast, broadcastStatus } from './websocket.js';

// Audio capture state
let audioInput = null;
let currentDevice = null;
let reconnectAttempts = 0;
const MAX_RECONNECT_ATTEMPTS = 10;
const BASE_RETRY_DELAY = 1000; // 1 second
let isShuttingDown = false;
let deviceMonitorInterval = null;

async function initializeAudioCapture() {
  try {
    console.log('\n=== Initializing Audio Capture ===');
    
    // Select device if not already selected
    if (!currentDevice) {
      currentDevice = await selectLoopbackDevice();
      
      if (!currentDevice) {
        console.error('ERROR: No loopback device available');
        broadcastStatus('error', 'No audio device available');
        throw new Error('No loopback device found');
      }
      
      console.log('Selected device:', currentDevice.name);
      console.log(`  Sample Rate: ${currentDevice.defaultSampleRate}Hz`);
      console.log(`  Channels: ${currentDevice.maxInputChannels}`);
      console.log(`  Device ID: ${currentDevice.id}`);
    }

    // Create audio input stream
    audioInput = new portAudio.AudioIO({
      inOptions: {
        channelCount: currentDevice.maxInputChannels,
        sampleFormat: portAudio.SampleFormat16Bit,
        sampleRate: currentDevice.defaultSampleRate,
        deviceId: currentDevice.id,
        closeOnError: false // Keep stream alive to handle errors gracefully
      }
    });

    // Handle data events
    audioInput.on('data', (buffer) => {
      try {
        broadcast(buffer);
      } catch (err) {
        console.error('Error broadcasting audio data:', err);
      }
    });

    // Handle errors with recovery
    audioInput.on('error', async (err) => {
      console.error('AUDIO STREAM ERROR:', err.message);
      broadcastStatus('error', `Audio error: ${err.message}`);
      
      if (!isShuttingDown) {
        await restartAudioCapture();
      }
    });

    // Handle stream close
    audioInput.on('close', () => {
      console.log('Audio stream closed');
      if (!isShuttingDown && audioInput) {
        console.log('Unexpected stream close, attempting restart...');
        restartAudioCapture();
      }
    });

    // Start capturing
    console.log('Starting audio capture...');
    audioInput.start();
    console.log('✓ Audio capture started successfully');
    
    reconnectAttempts = 0; // Reset on successful start
    broadcastStatus('status', 'Audio stream started');
    
    return true;
  } catch (err) {
    console.error('Failed to initialize audio capture:', err);
    broadcastStatus('error', `Failed to start audio: ${err.message}`);
    
    if (!isShuttingDown) {
      await restartAudioCapture();
    }
    
    return false;
  }
}

async function restartAudioCapture() {
  if (isShuttingDown) return;
  
  reconnectAttempts++;
  
  if (reconnectAttempts > MAX_RECONNECT_ATTEMPTS) {
    console.error(`Max reconnection attempts (${MAX_RECONNECT_ATTEMPTS}) reached. Giving up.`);
    broadcastStatus('error', 'Audio stream failed after multiple attempts');
    return;
  }

  // Clean up existing stream
  if (audioInput) {
    try {
      audioInput.quit();
    } catch (err) {
      console.error('Error cleaning up audio stream:', err);
    }
    audioInput = null;
  }

  // Calculate exponential backoff delay
  const delay = Math.min(BASE_RETRY_DELAY * Math.pow(2, reconnectAttempts - 1), 30000);
  
  console.log(`\nReconnection attempt ${reconnectAttempts}/${MAX_RECONNECT_ATTEMPTS}`);
  console.log(`Waiting ${delay}ms before retry...`);
  broadcastStatus('status', `Reconnecting in ${delay/1000}s... (attempt ${reconnectAttempts}/${MAX_RECONNECT_ATTEMPTS})`);

  await new Promise(resolve => setTimeout(resolve, delay));

  console.log('Attempting to restart audio capture...');
  await initializeAudioCapture();
}

async function checkDeviceAvailability() {
  if (!currentDevice || isShuttingDown) return;

  try {
    const devices = portAudio.getDevices();
    const deviceStillExists = devices.some(d => d.id === currentDevice.id);

    if (!deviceStillExists) {
      console.warn('WARNING: Audio device no longer available!');
      broadcastStatus('error', 'Audio device disconnected');
      
      // Reset device and try to find a new one
      currentDevice = null;
      
      if (audioInput) {
        audioInput.quit();
        audioInput = null;
      }
      
      await restartAudioCapture();
    }
  } catch (err) {
    console.error('Error checking device availability:', err);
  }
}

// Start device monitoring
function startDeviceMonitoring() {
  deviceMonitorInterval = setInterval(checkDeviceAvailability, 30000); // Check every 30 seconds
  console.log('Device monitoring started (checking every 30s)');
}

// Cleanup on exit
process.on('SIGINT', () => {
  console.log('\n\nShutting down...');
  isShuttingDown = true;
  
  if (deviceMonitorInterval) {
    clearInterval(deviceMonitorInterval);
  }
  
  if (audioInput) {
    audioInput.quit();
  }
  
  broadcastStatus('status', 'Server shutting down');
  console.log('Audio capture stopped.');
  process.exit(0);
});

// Initialize audio capture after server starts
console.log('\n=== Audio Loopback Streamer ===');
await initializeAudioCapture();
startDeviceMonitoring();

