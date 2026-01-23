import portAudio from 'naudiodon';
import { select } from '@inquirer/prompts';

function deviceToString(device) {
	let s = device.name;
	s += ` ${device.defaultSampleRate}Hz`;
	s += ` [ ${device.maxInputChannels}in, ${device.maxOutputChannels}out]`
	s += ` id: ${device.id}`;
	return s;
}

export async function selectLoopbackDevice() {
	const loopbackDevices = portAudio.getDevices().filter(d => {
		if (d.maxInputChannels == 0) return false;
		if (d.name.toLowerCase().includes("microphone")) return false;
	  if (d.defaultSampleRate < 10000) return false;
		return true;
	})

	if (loopbackDevices.length === 0) {
		console.error("No loopback devices found!");
		return null;
	}

	return await select({
		message: 'Select a loopback audio device',
		choices: loopbackDevices.map(device => {
			return {
				value: device,
				name: deviceToString(device)
			};
		})
	});
}



