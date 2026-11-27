// src/routes/webhooks.js
// Route: POST /api/v1/webhooks/provider
// Processes idempotent provider webhook events (status updates).

import { Router } from 'express';
import { body, validationResult } from 'express-validator';
import { WEBHOOK_STATUSES } from '../utils/statusMachine.js';
import { processWebhookEvent } from '../repositories/webhookRepository.js';
import logger from '../utils/logger.js';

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
// POST /api/v1/webhooks/provider
// ---------------------------------------------------------------------------

router.post(
  '/provider',
  [
    body('eventId')
      .isString().withMessage('eventId must be a string')
      .trim().notEmpty().withMessage('eventId is required')
      .isLength({ max: 256 }).withMessage('eventId exceeds maximum length'),

    body('messageId')
      .isString().withMessage('messageId must be a string')
      .trim().notEmpty().withMessage('messageId is required'),

    body('status')
      .isString().withMessage('status must be a string')
      .trim().notEmpty().withMessage('status is required')
      .custom((val) => {
        if (!WEBHOOK_STATUSES.has(val)) {
          throw new Error(
            `status must be one of: ${[...WEBHOOK_STATUSES].join(', ')}`
          );
        }
        return true;
      }),

    body('occurredAt')
      .isString().withMessage('occurredAt must be a string')
      .trim().notEmpty().withMessage('occurredAt is required')
      .isISO8601().withMessage('occurredAt must be a valid ISO 8601 datetime'),
  ],
  validate,
  (req, res, next) => {
    try {
      const { eventId, messageId, status, occurredAt } = req.body;

      logger.info('Webhook event received', {
        correlationId: req.correlationId,
        eventId,
        messageId,
        status,
        occurredAt,
      });

      const { outcome, message } = processWebhookEvent({
        eventId,
        messageId,
        status,
        occurredAt,
      });

      switch (outcome) {
        case 'DUPLICATE':
          // Safe to return 200 — provider can retry without issue
          return res.status(200).json({
            success: true,
            data: {
              outcome: 'DUPLICATE',
              message: 'Event already processed — no action taken',
              eventId,
            },
          });

        case 'MESSAGE_NOT_FOUND':
          // Return 404 to alert provider of a bad messageId
          return res.status(404).json({
            success: false,
            error: {
              code: 'MESSAGE_NOT_FOUND',
              message: `Message ${messageId} not found. Event ${eventId} has been recorded for audit.`,
            },
          });

        case 'IGNORED_OUT_OF_ORDER':
          // Acknowledge receipt but indicate it wasn't applied
          return res.status(200).json({
            success: true,
            data: {
              outcome: 'IGNORED_OUT_OF_ORDER',
              message: 'Event received but not applied — message is at a more advanced status',
              eventId,
              currentStatus: message.status,
            },
          });

        case 'APPLIED':
          return res.status(200).json({
            success: true,
            data: {
              outcome: 'APPLIED',
              eventId,
              messageId,
              status,
              message: 'Event applied successfully',
            },
          });

        default:
          throw new Error(`Unknown webhook processing outcome: ${outcome}`);
      }
    } catch (err) {
      next(err);
    }
  }
);

export default router;
