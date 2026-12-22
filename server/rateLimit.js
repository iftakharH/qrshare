import rateLimit from 'express-rate-limit';

const skipInTests = () => process.env.NODE_ENV === 'test';

// Rate limit: max 10 room creations per IP per hour (override with ROOM_CREATE_LIMIT)
export const roomCreationLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: Number(process.env.ROOM_CREATE_LIMIT || 10),
  standardHeaders: true,
  legacyHeaders: false,
  skip: skipInTests,
  message: {
    error: 'Too many rooms created from this IP. Please try again in an hour.'
  }
});

// Rate limit: TURN credentials are fetched per session; 60/hour/IP is generous for
// real users and stops credential-minting abuse.
export const turnCredentialLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: Number(process.env.TURN_CREDENTIAL_LIMIT || 60),
  standardHeaders: true,
  legacyHeaders: false,
  skip: skipInTests,
  message: {
    error: 'Too many TURN credential requests. Please try again later.'
  }
});
