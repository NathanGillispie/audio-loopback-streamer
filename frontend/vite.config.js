import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// https://vite.dev/config/
export default defineConfig({
	build: {
		outDir: "../dist"
	},
	server: {
		port: 8080,
		proxy: {
			"/stream": "http://localhost:3000"
		}
	},
  plugins: [react()]
})
