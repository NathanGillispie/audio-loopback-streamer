import http from 'http';
import app from './app.js';
import { setupWebSocket } from './websocket.js';
import { selectLoopbackDevice } from './devices.js';
import portAudio from 'naudiodon';
import { broadcast } from './websocket.js';

const port = process.env.PORT || 3000;
const server = http.createServer(app);
server.keepAliveTimeout = 120 * 1000;
server.headersTimeout = 120 * 1000;

// attach websocket
setupWebSocket(server);

const selectedLoopbackDevice = await selectLoopbackDevice();
console.log('Selected loopback device:\n',selectedLoopbackDevice);

let audioInput = null;
let lastFrameTime = Date.now();

// We need to lazily evlauate the actual loopback device because the id changes
// on dropouts, so we need to search for the device again upon stream restart.
const loopbackDevice = () => {
  const devices = portAudio.getDevices();

  return devices.find(d =>
    d.name === selectedLoopbackDevice.name
  );
}

function inputOptions(device) {
	return {
		inOptions: {
			channelCount: device.maxInputChannels,
			sampleFormat: portAudio.SampleFormat16Bit, // Assume 16bit
			sampleRate: device.defaultSampleRate,
			deviceId: device.id,
			closeOnError: true
		}
	};
}

const init = () => {
  console.log('----Init called----');
	const device = loopbackDevice();

	if (!device) {
		throw new Error("Could not find device with same name!")
	}

	audioInput = new portAudio.AudioIO(inputOptions(device));

	audioInput.on('data', (buffer) => {
		// Buffer is a Uint8Array containing raw PCM data
		broadcast(buffer);
		lastFrameTime = Date.now();
	});

	audioInput.on('error', (err) => console.error('Audio error:', err));

  startStream();
};


const startStream = () => {
  if (!audioInput) {
    throw new Error('Enable "audioInput" before starting input stream');
  }
  try {
    audioInput.start();
    console.log('----Stream started----');
  } catch (e) {
    console.error('Error while starting input stream', e.message);
  }
};

/* To restart stream */
const restartStream = async () => {
  if (audioInput) {
    return new Promise((resolve) => {
      console.log('----Stream Quit called----');
      audioInput.quit(() => {
			  console.log('----Input stopped----')
				audioInput = null;
				init();
				resolve();
			});
    });
  } else {
    init();
  }
};

// Cleanup on exit
process.on('SIGINT', () => {
  audioInput.quit();
  console.log('Stopped capturing.');
  process.exit(0);
});

server.listen(port, () => {
  console.log(`App listening on port ${port}!`);
  console.log('Capturing audio... (Press Ctrl+C to stop)');
	init();
	setInterval(async () => {
		if (Date.now() - lastFrameTime > 500) {
			console.log('\nrestarting...\n');
			await restartStream();
		}
	}, 250);
});

