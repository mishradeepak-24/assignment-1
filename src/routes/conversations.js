// src/routes/conversations.js
// Routes:
//   GET /api/v1/conversations/:conversationId/messages

import { Router } from 'express';
import { param, query, validationResult } from 'express-validator';
import { getConversationMessages } from '../repositories/messageRepository.js';

const router = Router();

function validate(req, res, next) {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(400).json({
      success: false,
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Request validation failed',
        details: errors.array().map((e) => ({ field: e.path, message: e.msg })),
      },
    });
  }
  next();
}

// ---------------------------------------------------------------------------
// GET /api/v1/conversations/:conversationId/messages
// ---------------------------------------------------------------------------
router.get(
  '/:conversationId/messages',
  [
    param('conversationId')
      .isString().notEmpty().withMessage('conversationId is required'),
    query('limit')
      .optional()
      .isInt({ min: 1, max: 100 }).withMessage('limit must be an integer between 1 and 100'),
    query('cursor')
      .optional()
      .isString(),
  ],
  validate,
  (req, res, next) => {
    try {
      // x-tenant-id is REQUIRED for conversation listing — tenant isolation enforced
      const tenantId = req.headers['x-tenant-id'];
      if (!tenantId) {
        return res.status(401).json({
          success: false,
          error: {
            code: 'MISSING_TENANT',
            message: 'x-tenant-id header is required to list conversation messages',
          },
        });
      }

      const { conversationId } = req.params;
      const { limit, cursor } = req.query;

      const result = getConversationMessages({
        tenantId,
        conversationId,
        limit: limit ? parseInt(limit) : 20,
        cursor: cursor || null,
      });

      res.json({
        success: true,
        data: {
          messages: result.messages,
          pagination: {
            limit: Math.min(parseInt(limit) || 20, 100),
            nextCursor: result.nextCursor,
            hasMore: result.nextCursor !== null,
          },
        },
      });
    } catch (err) {
      next(err);
    }
  }
);

export default router;
