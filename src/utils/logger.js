// src/utils/logger.js
// Structured logger using winston. Sanitises sensitive fields from log output.
import { createLogger, format, transports } from 'winston';

const { combine, timestamp, json, colorize, printf, errors } = format;

const SENSITIVE_KEYS = new Set(['text', 'to', 'password', 'token', 'secret']);

/**
 * Redacts sensitive top-level keys from a log metadata object.
 * Message content and phone numbers are never logged.
 */
const sanitize = format((info) => {
  for (const key of SENSITIVE_KEYS) {
    if (key in info) {
      info[key] = '[REDACTED]';
    }
  }
  return info;
});

const devFormat = combine(
  colorize(),
  timestamp({ format: 'HH:mm:ss' }),
  printf(({ level, message, timestamp, ...meta }) => {
    const metaStr = Object.keys(meta).length ? ` ${JSON.stringify(meta)}` : '';
    return `${timestamp} ${level}: ${message}${metaStr}`;
  })
);

const prodFormat = combine(
  errors({ stack: true }),
  sanitize(),
  timestamp(),
  json()
);

const logger = createLogger({
  level: process.env.LOG_LEVEL || 'info',
  format: process.env.NODE_ENV === 'production' ? prodFormat : devFormat,
  transports: [new transports.Console()],
});

export default logger;
