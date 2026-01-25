import express from "express";
import cookieParser from "cookie-parser"

const app = express();
export default app;

app.use(express.json());
app.use(cookieParser());

// Middleware goes here
import { sessionMiddleware } from "./middleware.js"
app.use(sessionMiddleware);

// IMPORTANT: routes go after middleware
app.get('/stream', (req, res) => {
	console.log('\n=== /stream endpoint hit ===');
	console.log('Session ID:', req.sessionId);
	console.log('Cookie in request:', req.cookies.sid ? '✓ present' : '✗ missing');
	console.log('Client IP:', req.ip);
	
	// Send response
	res.status(200).json({
		message: 'Session established',
		sessionId: req.sessionId.substring(0, 8) + '...'
	});
	
	console.log('✓ Response sent with cookie\n');
});

