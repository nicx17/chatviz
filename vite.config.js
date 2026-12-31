import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import fs from 'node:fs'
import path from 'node:path'
import { defineConfig } from 'vite'

// Strict Content-Security-Policy for production builds. Allows same-origin
// split chunks/media, root PROMPT.md, GitHub Release bundle downloads for
// first-load auto import, and keyless free AI router endpoints for Mathi AI.
// Only applied on build: the dev server needs a websocket for HMR.
const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "worker-src 'self' blob:",
  // Inline style attributes are used by the virtualized list
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' blob: data:",
  "media-src 'self' blob:",
  "font-src 'self' data:",
  "connect-src 'self' https://huggingface.co https://*.huggingface.co https://*.hf.co https://github.com https://objects.githubusercontent.com https://*.githubusercontent.com https://corsproxy.io https://proxy.corsfix.com https://api.allorigins.win https://api.codetabs.com https://api.llm7.io https://g4f.space https://ai-gateway.kilo.ai https://api.kilo.ai",
  "object-src 'none'",
  "form-action 'none'",
  "base-uri 'none'",
].join('; ')

// HTTP response headers for Cloudflare (Workers static assets read
// dist/_headers). The header CSP repeats the meta one and adds
// frame-ancestors, which browsers ignore in a <meta> tag.
const HEADERS = `/*
  Content-Security-Policy: ${CSP}; frame-ancestors 'self' https://aistudio.google.com https://*.google.com https://*.run.app
  X-Content-Type-Options: nosniff
  Referrer-Policy: no-referrer
  Cross-Origin-Opener-Policy: same-origin
  Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=(), usb=(), browsing-topics=()

# Hashed filenames, safe to cache forever
/assets/*
  Cache-Control: public, max-age=31536000, immutable
`

const MIME_MAP = {
  '.json': 'application/json; charset=utf-8',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.mp4': 'video/mp4',
  '.mov': 'video/quicktime',
  '.webm': 'video/webm',
  '.m4v': 'video/mp4',
  '.mp3': 'audio/mpeg',
  '.m4a': 'audio/mp4',
  '.aac': 'audio/aac',
  '.ogg': 'audio/ogg',
  '.wav': 'audio/wav',
}

function serveAndCopyFilesDir() {
  const filesRoot = path.resolve(process.cwd(), 'FILES')
  const outRoot = path.resolve(process.cwd(), 'dist', 'FILES')

  return {
    name: 'rishikesh-files-static',
    configureServer(server) {
      server.middlewares.use('/FILES', (req, res, next) => {
        const cleanUrl = decodeURIComponent((req.url || '/').split('?')[0])
        const target = path.resolve(filesRoot, `.${cleanUrl}`)
        if (!target.startsWith(`${filesRoot}${path.sep}`)) {
          res.statusCode = 403
          res.end('Forbidden')
          return
        }
        if (!fs.existsSync(target) || fs.statSync(target).isDirectory()) {
          next()
          return
        }
        const stat = fs.statSync(target)
        const ext = path.extname(target).toLowerCase()
        res.setHeader('Content-Type', MIME_MAP[ext] || 'application/octet-stream')
        res.setHeader('Accept-Ranges', 'bytes')

        const range = req.headers.range
        if (range) {
          const match = /bytes=(\d*)-(\d*)/.exec(range)
          if (match) {
            const start = match[1] ? Number.parseInt(match[1], 10) : 0
            const end = match[2] ? Number.parseInt(match[2], 10) : stat.size - 1
            if (start >= stat.size || end >= stat.size || start > end) {
              res.statusCode = 416
              res.setHeader('Content-Range', `bytes */${stat.size}`)
              res.end()
              return
            }
            res.statusCode = 206
            res.setHeader('Content-Range', `bytes ${start}-${end}/${stat.size}`)
            res.setHeader('Content-Length', end - start + 1)
            fs.createReadStream(target, { start, end }).pipe(res)
            return
          }
        }

        res.setHeader('Content-Length', stat.size)
        fs.createReadStream(target).pipe(res)
      })
    },
    writeBundle() {
      if (!fs.existsSync(filesRoot)) return
      fs.cpSync(filesRoot, outRoot, { recursive: true })
    },
  }
}

function contentSecurityPolicy() {
  return {
    name: 'chatviz-csp',
    apply: 'build',
    transformIndexHtml() {
      return [
        {
          tag: 'meta',
          attrs: { 'http-equiv': 'Content-Security-Policy', content: CSP },
          injectTo: 'head-prepend',
        },
      ]
    },
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: '_headers', source: HEADERS })
    },
  }
}

function serveAndCopyPromptMd() {
  const promptPath = path.resolve(process.cwd(), 'PROMPT.md')
  const outPath = path.resolve(process.cwd(), 'dist', 'PROMPT.md')

  return {
    name: 'mathi-ai-prompt-md',
    configureServer(server) {
      server.middlewares.use('/PROMPT.md', (req, res, next) => {
        if (!fs.existsSync(promptPath)) {
          next()
          return
        }
        res.setHeader('Content-Type', 'text/markdown; charset=utf-8')
        res.setHeader('Cache-Control', 'no-store')
        fs.createReadStream(promptPath).pipe(res)
      })
    },
    writeBundle() {
      if (!fs.existsSync(promptPath)) return
      fs.mkdirSync(path.dirname(outPath), { recursive: true })
      fs.copyFileSync(promptPath, outPath)
    },
  }
}

export default defineConfig({
  base: './',
  server: {
    port: 3000,
    host: true,
  },
  preview: {
    port: 3000,
    host: true,
  },
  plugins: [react(), tailwindcss(), serveAndCopyFilesDir(), serveAndCopyPromptMd(), contentSecurityPolicy()],
})
