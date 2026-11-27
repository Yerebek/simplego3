import 'dotenv/config';
import express, { type NextFunction, type Request, type Response } from 'express';
import path from 'path';
import healthHandler from './api/health.ts';
import busArrivalHandler from './api/busarrival.ts';
import trafficIncidentsHandler from './api/trafficincidents.ts';
import trainServiceAlertsHandler from './api/trainservicealerts.ts';
import weatherHandler from './api/weather.ts';
import onemapHandler from './api/onemap.ts';
import type { ApiRequest, ApiResponse } from './api/_lta.js';

function wrapHandler(
  handler: (req: ApiRequest, res: ApiResponse) => unknown | Promise<unknown>
) {
  return (req: Request, res: Response, next: NextFunction) => {
    Promise.resolve(handler(req, res)).catch(next);
  };
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');

  app.all('/api/health', wrapHandler(healthHandler));
  app.all('/api/busarrival', wrapHandler(busArrivalHandler));
  app.all('/api/trafficincidents', wrapHandler(trafficIncidentsHandler));
  app.all('/api/traffic-incidents', wrapHandler(trafficIncidentsHandler));
  app.all('/api/trainservicealerts', wrapHandler(trainServiceAlertsHandler));
  app.all('/api/train-service-alerts', wrapHandler(trainServiceAlertsHandler));
  app.all('/api/weather', wrapHandler(weatherHandler));
  app.all('/api/onemap', wrapHandler(onemapHandler));

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(import.meta.dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    const message = err instanceof Error ? err.message : 'Internal server error';
    if (!res.headersSent) {
      res.status(500).json({ error: message });
    }
  });

  const port = Number(process.env.PORT) || 3000;
  app.listen(port, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${port}`);
  });
}

startServer();
