import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
	build: {
		outDir: "./dist"
	},
	server: {
		port: 8080,
		proxy: {
			"/stream": "http://localhost:3000"
		}
	}
})
