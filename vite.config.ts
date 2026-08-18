import { defineConfig } from 'vite'
import react, { reactCompilerPreset } from '@vitejs/plugin-react'
import babel from '@rolldown/plugin-babel'
import path from 'path'

export default defineConfig({
  plugins: [
    react(),
    babel({ presets: [reactCompilerPreset()] })
  ],
  base: '/newmis/',
  server: {
    proxy: {
      // CI3 backend lama — HARUS didefinisikan sebelum /api agar tidak tertangkap proxy /api
      '/api-backend': {
        target: 'http://localhost/new_mis2026_backend',
        changeOrigin: true,
        secure: false,
        rewrite: (path) => path.replace(/^\/api-backend/, ''),
      },
      // CI4 backend baru — semua /api/* diteruskan ke spark serve
      '/api': {
        target: 'http://localhost:8080',
        //target: 'http://192.168.1.209:8080', // Arahkan langsung ke IP & Port Laragon Anda
        changeOrigin: true,
        secure: false,
      },
      '/new-misbackend': {
        target: 'http://localhost:8080',
        //target: 'http://192.168.1.209:8080', // Arahkan langsung ke IP & Port Laragon Anda
        changeOrigin: true,
        secure: false,
        // Baris 'rewrite' DIHAPUS. 
        // Karena path di frontend (/new-misbackend) sudah sama persis dengan nama folder di Laragon.
      },
    },
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
})
