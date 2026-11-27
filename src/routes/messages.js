// src/routes/messages.js
// Routes:
//   POST /api/v1/messages
//   GET  /api/v1/messages/:messageId

import { Router } from 'express';
import { body, param, validationResult } from 'express-validator';
import { generateMessageId } from '../utils/idGen.js';
import {
  createMessage,
  getMessageById,
  getMessageByIdAndTenant,
} from '../repositories/messageRepository.js';
import logger from '../utils/logger.js';

const router = Router();

const E164_RE = /^\+[1-9]\d{7,14}$/;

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
// POST /api/v1/messages
// ---------------------------------------------------------------------------
router.post(
  '/',
  [
    body('tenantId')
      .isString().withMessage('tenantId must be a string')
      .trim().notEmpty().withMessage('tenantId is required')
      .isLength({ max: 128 }).withMessage('tenantId exceeds maximum length of 128'),
    body('conversationId')
      .isString().withMessage('conversationId must be a string')
      .trim().notEmpty().withMessage('conversationId is required')
      .isLength({ max: 128 }).withMessage('conversationId exceeds maximum length of 128'),
    body('to')
      .isString().withMessage('to must be a string')
      .trim().notEmpty().withMessage('to (recipient phone number) is required')
      .matches(E164_RE).withMessage('to must be a valid E.164 phone number (e.g. +919876543210)'),
    body('text')
      .isString().withMessage('text must be a string')
      .trim().notEmpty().withMessage('text is required')
      .isLength({ min: 1, max: 4096 }).withMessage('text must be between 1 and 4096 characters'),
  ],
  validate,
  (req, res, next) => {
    try {
      const { tenantId, conversationId, to, text } = req.body;
      const id = generateMessageId();

      logger.info('Creating message', {
        correlationId: req.correlationId,
        messageId: id,
        tenantId,
        conversationId,
        // 'to' and 'text' intentionally NOT logged
      });

      const message = createMessage({ id, tenantId, conversationId, to, text });

      res.status(201).json({ success: true, data: message });
    } catch (err) {
      next(err);
    }
  }
);

// ---------------------------------------------------------------------------
// GET /api/v1/messages/:messageId
// ---------------------------------------------------------------------------
router.get(
  '/:messageId',
  [
    param('messageId')
      .isString().withMessage('messageId must be a string')
      .notEmpty().withMessage('messageId is required'),
  ],
  validate,
  (req, res, next) => {
    try {
      const tenantId = req.headers['x-tenant-id'];
      const { messageId } = req.params;

      const message = tenantId
        ? getMessageByIdAndTenant(messageId, tenantId)
        : getMessageById(messageId);

      if (!message) {
        return res.status(404).json({
          success: false,
          error: {
            code: 'MESSAGE_NOT_FOUND',
            message: `Message ${messageId} not found`,
          },
        });
      }

      res.json({ success: true, data: message });
    } catch (err) {
      next(err);
    }
  }
);

export default router;
