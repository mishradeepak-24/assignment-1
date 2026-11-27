// src/app.js
// Express application factory. Separated from index.js so tests can import
// the app without binding to a port.

import express from 'express';
import { correlationIdMiddleware } from './middleware/correlationId.js';
import { requestLogger } from './middleware/requestLogger.js';
import { errorHandler } from './middleware/errorHandler.js';
import messageRoutes from './routes/messages.js';
import conversationRoutes from './routes/conversations.js';
import webhookRoutes from './routes/webhooks.js';
import healthRoutes from './routes/health.js';

export function createApp() {
  const app = express();

  // Parse JSON bodies (limit prevents payload flooding)
  app.use(express.json({ limit: '64kb' }));

  // Cross-cutting middleware
  app.use(correlationIdMiddleware);
  app.use(requestLogger);

  // Routes
  app.use('/health', healthRoutes);

  // POST /api/v1/messages  +  GET /api/v1/messages/:messageId
  app.use('/api/v1/messages', messageRoutes);

  // GET /api/v1/conversations/:conversationId/messages
  app.use('/api/v1/conversations', conversationRoutes);

  // POST /api/v1/webhooks/provider
  app.use('/api/v1/webhooks', webhookRoutes);

  // 404 handler for unmatched routes
  app.use((req, res) => {
    res.status(404).json({
      success: false,
      error: {
        code: 'NOT_FOUND',
        message: `Route ${req.method} ${req.path} not found`,
      },
    });
  });

  // Centralised error handler (must be last)
  app.use(errorHandler);

  return app;
}
