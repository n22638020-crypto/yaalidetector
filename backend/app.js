import express from 'express';
import {
  buildSecurityHeadersMiddleware,
  strictCorsMiddleware,
} from './middleware/securityHeaders.js';
import adminRoutes from './routes/admin.routes.js';
import analysisRoutes from './routes/analysis.routes.js';
import authRoutes from './routes/auth.routes.js';
import historyRoutes from './routes/history.routes.js';
import searchRoutes from './routes/search.routes.js';
import usersRoutes from './routes/users.routes.js';

export function createApiApp() {
  const app = express();
  app.set('trust proxy', 1);

  app.use(buildSecurityHeadersMiddleware());
  app.use(strictCorsMiddleware);
  app.use(express.json({ limit: '25mb' }));

  app.get('/api/v1/health', (_req, res) => {
    res.json({ status: 'ok', service: 'yali-detector-gateway' });
  });

  app.use('/api/v1/auth', authRoutes);
  app.use('/api/v1/users', usersRoutes);
  app.use('/api/v1/analysis', analysisRoutes);
  app.use('/api/v1/search', searchRoutes);
  app.use('/api/v1', historyRoutes);
  app.use('/api/v1/admin', adminRoutes);

  return app;
}
