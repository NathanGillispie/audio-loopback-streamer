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

const loopbackDevice = await selectLoopbackDevice();
console.log(loopbackDevice);

const audioInput = new portAudio.AudioIO({
  inOptions: {
    channelCount: loopbackDevice.maxInputChannels,
    sampleFormat: portAudio.SampleFormat16Bit, // Assume 16bit
    sampleRate: loopbackDevice.defaultSampleRate,
    deviceId: loopbackDevice.id,
    closeOnError: false
  }
});

console.log('Capturing audio... (Press Ctrl+C to stop)');
audioInput.start();

audioInput.on('data', (buffer) => {
  // Buffer is a Uint8Array containing raw PCM data
	broadcast(buffer);
});

audioInput.on('error', (err) => console.error('Audio error:', err));

// Cleanup on exit
process.on('SIGINT', () => {
  audioInput.quit();
  console.log('Stopped capturing.');
  process.exit(0);
});

