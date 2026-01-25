import express from "express";

const app = express();
export default app;

app.use(express.json());

app.get('/stream', (req, res) => {
	res.sendStatus(200);
});

