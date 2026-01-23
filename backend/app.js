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
	console.log("Request from:", req.cookies.sid);
	res.sendStatus(200);
});

