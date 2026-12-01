'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { createDatabase } = require('./src/db');
const { seedIfEmpty } = require('./src/seed');
const { createApiHandler } = require('./src/api');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.json': 'application/json; charset=utf-8',
  '.ico': 'image/x-icon',
};

function createServer(options = {}) {
  const dbPath =
    options.dbPath ||
    process.env.DB_PATH ||
    path.join(__dirname, 'data', 'okul.db');
  const publicDir = path.resolve(__dirname, 'public');

  const db = createDatabase(dbPath);
  seedIfEmpty(db);
  const apiHandler = createApiHandler(db, dbPath);

  const server = http.createServer(async (req, res) => {
    try {
      const urlObj = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
      const pathname = decodeURIComponent(urlObj.pathname);

      if (pathname.startsWith('/api/')) {
        await apiHandler(req, res, urlObj);
        return;
      }

      const relPath = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
      const fullPath = path.resolve(publicDir, relPath);
      if (!fullPath.startsWith(publicDir + path.sep) && fullPath !== publicDir) {
        res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Erişim reddedildi');
        return;
      }

      let target = fullPath;
      if (!fs.existsSync(target) || fs.statSync(target).isDirectory()) {
        // SPA fallback yalnızca HTML navigasyon istekleri için
        if (!path.extname(relPath)) {
          target = path.join(publicDir, 'index.html');
        } else {
          res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
          res.end('Dosya bulunamadı');
          return;
        }
      }

      const ext = path.extname(target).toLowerCase();
      const contentType = MIME_TYPES[ext] || 'application/octet-stream';
      const content = fs.readFileSync(target);
      res.writeHead(200, { 'Content-Type': contentType });
      res.end(content);
    } catch (err) {
      console.error('[HTTP Hata]', err);
      if (!res.headersSent) {
        res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
      }
      res.end('Sunucu hatası');
    }
  });

  server.db = db;
  server.dbPath = dbPath;

  const originalClose = server.close.bind(server);
  server.close = (cb) => {
    originalClose((err) => {
      try {
        db.close();
      } catch {
        // ignore close error
      }
      if (cb) cb(err);
    });
  };

  return server;
}

if (require.main === module) {
  const port = Number(process.env.PORT || 3456);
  const server = createServer();
  server.listen(port, () => {
    console.log(`OkulYönetim sunucusu hazır: http://localhost:${port}`);
    console.log(`Veritabanı dosyası: ${server.dbPath}`);
  });
}

module.exports = {
  createServer,
};
