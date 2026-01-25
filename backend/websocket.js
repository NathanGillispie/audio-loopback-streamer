import { WebSocketServer } from "ws"

let wss;

function heartbeat() {
  this.isAlive = true;
}

export function setupWebSocket(server) {
  wss = new WebSocketServer({ server });

  wss.on("connection", (socket, request) => {
    socket.isAlive = true;

    socket.on("close", () => {
      console.log("ws close");
    });

    socket.on("error", console.error)
    socket.on("pong", heartbeat)

		socket.on("message", (data) => {
			console.log("Message from client:", data.toString());
		});
  });

  const interval = setInterval(function ping() {
    wss.clients.forEach(function each(ws) {
      // Close connections that failed to "pong" the previous ping
      if (ws.isAlive === false) return ws.terminate();

      ws.isAlive = false;
      ws.ping();
    });
  }, 10000);

  wss.on("close", () => { clearInterval(interval) });
}

export function broadcast(message) {
  if (!wss) return;

  for (const client of wss.clients) {
    if (client.readyState === client.OPEN) {
      client.send(message);
    }
  }
}

export function broadcastStatus(type, content) {
  if (!wss) return;

	const payload = JSON.stringify({ type, content });

  for (const client of wss.clients) {
    if (client.readyState === client.OPEN) {
      client.send(payload);
    }
  }
}


