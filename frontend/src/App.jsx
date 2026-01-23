import { useState, useRef, useEffect, useCallback } from 'react'
import './App.css'
import useWebSocket, { ReadyState } from 'react-use-websocket';

function WebSocket() {
	const [socketURL, setSocketURL] = useState(null);
	const [wsLog, setWsLog] = useState([]);
	const { sendMessage, lastMessage, readyState } = useWebSocket(socketURL);

	useEffect(() => {
		const getCookies = async () => {
			try {
				const response = await fetch('/stream');
				if (!response.ok) throw new Error("status not ok");
				console.log('Cookie fetched successfully, connecting to WebSocket...');
				setSocketURL(`ws://${window.location.hostname}:3000/stream`);
				return response;
			} catch (error) {
				console.error('Failed to fetch cookie:', error);
				return null;
			}
		}

		getCookies();
	}, []);

	useEffect(() => {
    if (lastMessage !== null) {
			console.log('Received WebSocket message:', lastMessage.data);
      setWsLog((prev) => [...prev, lastMessage]);
    }
  }, [lastMessage]);

  const handleClickSendMessage = useCallback(() => sendMessage('Hello'), []);

  const connectionStatus = {
    [ReadyState.CONNECTING]: 'Connecting',
    [ReadyState.OPEN]: 'Open',
    [ReadyState.CLOSING]: 'Closing',
    [ReadyState.CLOSED]: 'Closed',
    [ReadyState.UNINSTANTIATED]: 'Uninstantiated',
  }[readyState];

	if (!socketURL) {
		return <div>Fetching session cookie...</div>;
	}

  return (
    <div>
      <button
        onClick={handleClickSendMessage}
        disabled={readyState !== ReadyState.OPEN}
      >
        Click Me to send 'Hello'
      </button>
      <span>The WebSocket is currently {connectionStatus}</span>
			<div className="logs">
				<ul>
					{wsLog.map((message, idx) => (
						<li key={idx}>{message ? message.data : null}</li>
					))}
				</ul>
			</div>
    </div>
  );
}

function App() {
	const [isPlaying, setIsPlaying] = useState(false);

	//// Audio configuration (match server)
	//const AUDIO_CONFIG = {
	//	sampleRate: 48000,
	//	channels: 2
	//};

	//// Web Audio API setup
	//let audioContext;
	//let audioBufferQueue = [];
	//
	//// Initialize AudioContext on user interaction (browsers block autoplay)  
	//document.body.addEventListener('click', async () => {
	//	if (!audioContext) {
	//		audioContext = new AudioContext({ sampleRate: AUDIO_CONFIG.sampleRate });
	//		console.log('AudioContext initialized');
	//		startPlayback();
	//	}
	//});
 
	// Handle incoming WebSocket messages (audio data)
	//ws.onmessage = (event) => {
	//	console.log(event);
	//	if (!audioContext) return;
	//
	//	// Convert raw PCM buffer to AudioBuffer
	//	const pcmData = new Uint8Array(event.data);
	//	audioBufferQueue.push(pcmData);
	//};
 
    //// Play audio from the queue  
    //function startPlayback() {  
    //  if (isPlaying) return;  
    //  isPlaying = true;  
    //
    //  function playNextBuffer() {  
    //    if (audioBufferQueue.length === 0) {  
    //      requestAnimationFrame(playNextBuffer);  
    //      return;  
    //    }  
    //
    //    const pcmData = audioBufferQueue.shift();  
    //    const float32Data = convertPCMToFloat32(pcmData);  
    //
    //    // Create AudioBuffer  
    //    const audioBuffer = audioContext.createBuffer(  
    //      AUDIO_CONFIG.channels,  
    //      float32Data.length / AUDIO_CONFIG.channels,  
    //      AUDIO_CONFIG.sampleRate  
    //    );  
    //
    //    // Copy data to channels  
    //    for (let channel = 0; channel < AUDIO_CONFIG.channels; channel++) {  
    //      const channelData = audioBuffer.getChannelData(channel);  
    //      for (let i = 0; i < float32Data.length; i += AUDIO_CONFIG.channels) {  
    //        channelData[i / AUDIO_CONFIG.channels] = float32Data[i + channel];  
    //      }  
    //    }  
    //
    //    // Play the buffer  
    //    const source = audioContext.createBufferSource();  
    //    source.buffer = audioBuffer;  
    //    source.connect(audioContext.destination);  
    //    source.start(0);  
    //
    //    // Schedule next buffer  
    //    source.onended = playNextBuffer;  
    //  }  
    //
    //  playNextBuffer();  
    //}  
    //
    //// Convert 16-bit PCM (Uint8Array) to Float32Array (-1.0 to 1.0)  
    //function convertPCMToFloat32(pcmData) {  
    //  const float32Data = new Float32Array(pcmData.length / 2);  
    //  for (let i = 0; i < pcmData.length; i += 2) {  
    //    // 16-bit PCM is little-endian  
    //    const value = (pcmData[i + 1] << 8) | pcmData[i];  
    //    float32Data[i / 2] = value / 32768; // Normalize to [-1, 1]  
    //  }  
    //  return float32Data;  
    //}  

  return (
    <>
      <h1>Stream audio from your computer</h1>
      <div className="card">
				<h2>Logs</h2>
				<WebSocket />
      </div>
    </>
  )
}

export default App
