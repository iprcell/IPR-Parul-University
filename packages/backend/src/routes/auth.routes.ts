import express, { Router } from 'express';
import type { Pool } from 'pg';
import { EmailService } from '../services/email.service.js';
import { AuthService } from '../services/auth.service.js';
import {
  registerStudentHandler,
  verifyEmailHandler,
  resendVerificationHandler,
  loginHandler,
  sessionHandler,
  logoutHandler,
  changePasswordHandler,
  forgotPasswordHandler,
  resetPasswordHandler
} from '../controllers/auth.controller.js';
import { createCsrfBootstrapHandler } from '../controllers/csrf.controller.js';
import { createRateLimiter } from '../middleware/rate-limiter.middleware.js';
import { createOriginValidator } from '../middleware/origin-validator.middleware.js';
import { createPreAuthCsrfMiddleware } from '../middleware/pre-auth-csrf.middleware.js';
import { createLoginDeviceMiddleware, type LoginThrottleStore } from '../services/login-protection.service.js';

export interface AuthRouterOptions {
  readonly dbPool?: Pool;
  readonly emailService?: EmailService;
  readonly corsOrigin: string;
  /** Public portal address used in the reset email. */
  readonly appBaseUrl: string;
  readonly authService?: AuthService;
  readonly registerRateLimitMax?: number;
  readonly verifyRateLimitMax?: number;
  readonly resendRateLimitMax?: number;
  readonly forgotRateLimitMax?: number;
  readonly resetRateLimitMax?: number;
  readonly loginRateLimitMax?: number;
  readonly csrfRateLimitMax?: number;
  readonly csrfSecret: string;
  readonly isProduction?: boolean;
  readonly loginThrottle?: LoginThrottleStore;
}

export function createAuthRouter(options: AuthRouterOptions): Router {
  const router = express.Router();

  const originValidator = createOriginValidator(options.corsOrigin);
  const preAuthCsrfMiddleware = createPreAuthCsrfMiddleware({ csrfSecret: options.csrfSecret });

  // Rate limiters:
  // CSRF Bootstrap: max requests per minute per IP (defaults to 30 in production)
  const csrfRateLimiter = createRateLimiter({
    windowMs: 60 * 1000,
    maxRequests: options.csrfRateLimitMax ?? 30,
    message: 'Too many CSRF bootstrap requests. Please try again later.',
    code: 'CSRF_RATE_LIMIT_EXCEEDED'
  });

  // Registration: max requests per 15 minutes per IP (defaults to 5 in production)
  const registerRateLimiter = createRateLimiter({
    windowMs: 15 * 60 * 1000,
    maxRequests: options.registerRateLimitMax ?? 5,
    message: 'Too many registration requests from this IP. Please try again after 15 minutes.',
    code: 'REGISTRATION_RATE_LIMIT_EXCEEDED'
  });

  // Verification: max requests per 15 minutes per IP (defaults to 10 in production)
  const verifyRateLimiter = createRateLimiter({
    windowMs: 15 * 60 * 1000,
    maxRequests: options.verifyRateLimitMax ?? 10,
    message: 'Too many verification attempts from this IP. Please try again after 15 minutes.',
    code: 'VERIFICATION_RATE_LIMIT_EXCEEDED'
  });

  // Resend Verification: max requests per 15 minutes per IP (defaults to 5 in production)
  const resendRateLimiter = createRateLimiter({
    windowMs: 15 * 60 * 1000,
    maxRequests: options.resendRateLimitMax ?? 5,
    message: 'Too many verification resend requests from this IP. Please try again after 15 minutes.',
    code: 'RESEND_RATE_LIMIT_EXCEEDED'
  });

  // Password reset: per IP here; the database also allows one email per account every 2 minutes.
  const forgotRateLimiter = createRateLimiter({
    windowMs: 15 * 60 * 1000,
    maxRequests: options.forgotRateLimitMax ?? 10,
    message: 'Too many password reset requests. Please try again after 15 minutes.',
    code: 'PASSWORD_RESET_RATE_LIMIT_EXCEEDED'
  });
  const resetRateLimiter = createRateLimiter({
    windowMs: 15 * 60 * 1000,
    maxRequests: options.resetRateLimitMax ?? 20,
    message: 'Too many password reset attempts. Please try again after 15 minutes.',
    code: 'PASSWORD_RESET_RATE_LIMIT_EXCEEDED'
  });

  // Login: failed attempts per IP per minute. Successful sign-ins do not count, so a shared campus address is not
  // used up by people signing in. Each account also has its own growing delay (see login-protection.service).
  // There is no 15-minute block and no account lock. Change-password needs a session and is not limited here.
  const loginRateLimiter = createRateLimiter({
    windowMs: 60 * 1000,
    maxRequests: options.loginRateLimitMax ?? 30,
    message: 'Too many failed sign-in attempts from this network. Please wait a minute and try again.',
    code: 'LOGIN_RATE_LIMIT_EXCEEDED',
    countOnlyFailures: true,
    // A browser that signed in to this account before is not held up by others on the same (campus) address.
    // It still has its own growing delay, and the cookie cannot be used for any other account.
    skip: (_req, res) => typeof res.locals.loginDevice === 'string'
  });

  // Bootstrap pre-auth CSRF token & cookie
  router.get(
    '/csrf',
    csrfRateLimiter,
    createCsrfBootstrapHandler({
      csrfSecret: options.csrfSecret,
      isProduction: options.isProduction ?? false
    })
  );

  router.post(
    '/register',
    originValidator,
    preAuthCsrfMiddleware,
    registerRateLimiter,
    registerStudentHandler(options.dbPool, options.emailService, options.corsOrigin, options.authService)
  );

  router.post(
    '/verify-email',
    originValidator,
    preAuthCsrfMiddleware,
    verifyRateLimiter,
    verifyEmailHandler(options.dbPool, options.authService)
  );

  router.post(
    '/resend-verification',
    originValidator,
    preAuthCsrfMiddleware,
    resendRateLimiter,
    resendVerificationHandler(options.dbPool, options.emailService, options.corsOrigin, options.authService)
  );

  router.post(
    '/forgot-password',
    originValidator,
    preAuthCsrfMiddleware,
    forgotRateLimiter,
    forgotPasswordHandler(options.dbPool, options.emailService, options.appBaseUrl, options.authService)
  );

  router.post(
    '/reset-password',
    originValidator,
    preAuthCsrfMiddleware,
    resetRateLimiter,
    resetPasswordHandler(options.dbPool, options.authService, options.loginThrottle)
  );

  router.post(
    '/login',
    originValidator,
    preAuthCsrfMiddleware,
    createLoginDeviceMiddleware(options.loginThrottle, options.csrfSecret),
    loginRateLimiter,
    loginHandler(options.dbPool, options.authService, options.csrfSecret, options.isProduction ?? false, {
      store: options.loginThrottle,
      emailService: options.emailService,
      appBaseUrl: options.appBaseUrl
    })
  );

  router.get(
    '/session',
    sessionHandler(options.dbPool, options.authService, options.csrfSecret, options.isProduction ?? false)
  );

  router.post(
    '/logout',
    originValidator,
    preAuthCsrfMiddleware,
    logoutHandler(options.dbPool, options.authService, options.isProduction ?? false)
  );

  router.post(
    '/change-password',
    originValidator,
    changePasswordHandler(options.dbPool, options.authService, options.csrfSecret, options.isProduction ?? false)
  );

  return router;
}
