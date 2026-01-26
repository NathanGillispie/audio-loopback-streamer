import { WebSocketServer } from "ws"

let wss;
let connectedClients = new Set();

function heartbeat() {
  this.isAlive = true;
}

export function setupWebSocket(server) {
  wss = new WebSocketServer({ noServer: true });

   //Handle upgrade manually for better debugging
  server.on('upgrade', (request, socket, head) => {
    const clientIp = request.socket.remoteAddress;
    console.log((new Date()).toISOString(), '[wss] upgrade request from:', clientIp);

    wss.handleUpgrade(request, socket, head, (ws) => {
      console.log((new Date()).toISOString(), '[wss] upgrade complete for:', clientIp);
      wss.emit('connection', ws, request);
    });
  });

  wss.on("connection", (socket, req) => {
    const clientIp = req.socket.remoteAddress;
    connectedClients.add(clientIp);
    console.log((new Date()).toISOString(), "[wss] connected:", clientIp, "total:", connectedClients.size);
    socket.isAlive = true;

    socket.on("close", () => {
      connectedClients.delete(clientIp);
      console.log((new Date()).toISOString(), "[wss] closed:", clientIp, "total:", connectedClients.size);
    });

    socket.on("error", (err) => {
      console.error((new Date()).toISOString(), "[wss] error:", clientIp, err);
    });
    socket.on("pong", heartbeat);

    socket.on("message", (data) => {
      console.log("Message from client:", data.toString());
    });

    // Send immediate ping to help iOS Safari recognize connection is open
    //socket.send(JSON.stringify({ type: 'ping' }));
  });

  const interval = setInterval(function ping() {
    wss.clients.forEach(function each(ws) {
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


