import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
	build: {
		outDir: "./dist"
	},
	server: {
		port: 8080,
		proxy: {
			"/ws": {
				target: "ws://localhost:3000",
				ws: true
			}
		}
	}
})
