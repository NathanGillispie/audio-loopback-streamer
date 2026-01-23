import sessions from "./sessions.js"
import { parse } from "cookie"
import { WebSocketServer } from "ws"

let wss;

function heartbeat() {
  this.isAlive = true;
}

export function setupWebSocket(server) {
  wss = new WebSocketServer({ server });

  wss.on("connection", (socket, request) => {
    const cookies = parse(request.headers.cookie || "");
    const sid = cookies.sid;

    if (!sid || !sessions.has(sid)) {
			console.log("Closed session due to invalid sid")
      socket.close(1008, "Invalid session.");
      return;
    }

    const session = sessions.get(sid);

    socket.isAlive = true;

    socket.on("close", () => {
      console.log("ws close");
    });

    socket.on("error", console.error)
    socket.on("pong", heartbeat)

    socket.send("Welcome to WebSocketServer!");

		socket.on("message", (data) => {
			console.log("Message from client:", data.toString());
		});
		//setInterval(() => {
		//	socket.send("Do you love me?");
		//	console.log("Do you love me?");
		//}, 1000);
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

  const payload = JSON.stringify(message);

  for (const client of wss.clients) {
    if (client.readyState === client.OPEN) {
      client.send(payload);
    }
  }
}

