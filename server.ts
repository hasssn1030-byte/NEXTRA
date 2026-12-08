import 'dotenv/config';
import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import express from 'express';
import { initDatabase } from './server/db.ts';
import { publicAuthRouter } from './server/routes/publicAuth.ts';
import { appsRouter } from './server/routes/apps.ts';
import { adminFinanceRouter } from './server/routes/adminFinance.ts';
import { attachClassroomWebSocket } from './server/ws.ts';

async function startServer() {
  initDatabase();

  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '10mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'nexora' });
  });

  app.use(publicAuthRouter);
  app.use(appsRouter);
  app.use(adminFinanceRouter);

  const server = http.createServer(app);
  attachClassroomWebSocket(server);

  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexHtml = path.join(distDir, 'index.html');
      if (fs.existsSync(indexHtml)) {
        res.sendFile(indexHtml);
      } else {
        res.status(404).send('Build output not found.');
      }
    });
  }

  const args = process.argv.slice(2);
  const portArgIdx = args.indexOf('--port');
  const cliPort = portArgIdx !== -1 ? Number(args[portArgIdx + 1]) : undefined;
  const port = cliPort || 3000;
  server.listen(port, '0.0.0.0', () => {
    console.log(`NEXORA server running on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start NEXORA server:', err);
  process.exit(1);
});
