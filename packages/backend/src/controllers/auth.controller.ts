import { Request, Response, NextFunction } from 'express';
import type { Pool } from 'pg';
import {
  RegisterStudentSchema,
  VerifyEmailSchema,
  ResendVerificationEmailSchema,
  LoginSchema,
  ChangePasswordSchema,
  ForgotPasswordSchema,
  ResetPasswordSchema,
  parseCookies,
  verifyCsrfToken
} from '@ipr/shared';
import { AppError } from '../middleware/error-handler.middleware.js';
import { AuthService } from '../services/auth.service.js';
import { EmailService } from '../services/email.service.js';
import {
  setSessionCookie,
  clearSessionCookie,
  appendCookieHeader,
  SESSION_COOKIE_NAME
} from '../utils/cookie.util.js';
import {
  LOGIN_ALERT_AFTER_FAILURES,
  LOGIN_DEVICE_COOKIE_NAME,
  LOGIN_DEVICE_MAX_AGE_SECONDS,
  LoginThrottleStore,
  issueLoginDevice,
  loginAccountHash,
  loginBucket,
  sendLoginAlert
} from '../services/login-protection.service.js';
import { logger } from '../config/logger.config.js';
import { recordAuthEvent } from './audit.controller.js';

export function registerStudentHandler(
  dbPool?: Pool,
  emailService?: EmailService,
  corsOrigin: string = 'http://localhost:3000',
  authService: AuthService = new AuthService()
) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (!dbPool) {
        throw new AppError({
          statusCode: 503,
          code: 'DATABASE_UNAVAILABLE',
          title: 'Database Unavailable',
          detail: 'Database connection pool is not configured.'
        });
      }

      const parseResult = RegisterStudentSchema.safeParse(req.body);
      if (!parseResult.success) {
        throw parseResult.error;
      }

      const result = await authService.registerStudent(
        dbPool,
        emailService,
        corsOrigin,
        parseResult.data
      );

      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  };
}

export function verifyEmailHandler(
  dbPool?: Pool,
  authService: AuthService = new AuthService()
) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (!dbPool) {
        throw new AppError({
          statusCode: 503,
          code: 'DATABASE_UNAVAILABLE',
          title: 'Database Unavailable',
          detail: 'Database connection pool is not configured.'
        });
      }

      const parseResult = VerifyEmailSchema.safeParse(req.body);
      if (!parseResult.success) {
        throw parseResult.error;
      }

      const result = await authService.verifyStudentEmail(
        dbPool,
        parseResult.data
      );

      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  };
}

export function resendVerificationHandler(
  dbPool?: Pool,
  emailService?: EmailService,
  corsOrigin: string = 'http://localhost:3000',
  authService: AuthService = new AuthService()
) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (!dbPool) {
        throw new AppError({
          statusCode: 503,
          code: 'DATABASE_UNAVAILABLE',
          title: 'Database Unavailable',
          detail: 'Database connection pool is not configured.'
        });
      }

      if (!emailService) {
        throw new AppError({
          statusCode: 503,
          code: 'EMAIL_SERVICE_UNAVAILABLE',
          title: 'Email Service Unavailable',
          detail: 'Email service is not configured.'
        });
      }

      const parseResult = ResendVerificationEmailSchema.safeParse(req.body);
      if (!parseResult.success) {
        throw parseResult.error;
      }

      const result = await authService.resendVerificationEmail(
        dbPool,
        emailService,
        corsOrigin,
        parseResult.data
      );

      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  };
}

export function forgotPasswordHandler(
  dbPool?: Pool,
  emailService?: EmailService,
  appBaseUrl: string = 'http://localhost:3000',
  authService: AuthService = new AuthService()
) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (!dbPool) {
        throw new AppError({ statusCode: 503, code: 'DATABASE_UNAVAILABLE', title: 'Database Unavailable', detail: 'Database connection pool is not configured.' });
      }
      if (!emailService) {
        throw new AppError({ statusCode: 503, code: 'EMAIL_SERVICE_UNAVAILABLE', title: 'Email Service Unavailable', detail: 'Email service is not configured.' });
      }
      const parsed = ForgotPasswordSchema.safeParse(req.body);
      if (!parsed.success) throw parsed.error;
      res.status(200).json(await authService.requestPasswordReset(dbPool, emailService, appBaseUrl, parsed.data));
    } catch (err) {
      next(err);
    }
  };
}

export interface LoginProtection {
  readonly store?: LoginThrottleStore;
  readonly emailService?: EmailService;
  readonly appBaseUrl: string;
}

export function resetPasswordHandler(dbPool?: Pool, authService: AuthService = new AuthService(), loginThrottle?: LoginThrottleStore) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (!dbPool) {
        throw new AppError({ statusCode: 503, code: 'DATABASE_UNAVAILABLE', title: 'Database Unavailable', detail: 'Database connection pool is not configured.' });
      }
      const parsed = ResetPasswordSchema.safeParse(req.body);
      if (!parsed.success) throw parsed.error;
      const { response, userId, email } = await authService.resetPassword(dbPool, parsed.data);
      await recordAuthEvent(dbPool, 'AUTH_PASSWORD_CHANGED', email, userId, req.ip);
      // The new password can be used at once, however many wrong guesses came before.
      await loginThrottle?.clear(null, loginAccountHash(email))
        .catch((err: unknown) => logger.error({ err }, 'Failed to clear sign-in delays after a password reset'));
      res.status(200).json(response);
    } catch (err) {
      next(err);
    }
  };
}

export function loginHandler(
  dbPool?: Pool,
  authService: AuthService = new AuthService(),
  csrfSecret?: string,
  isProduction: boolean = false,
  protection?: LoginProtection
) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    let attemptedEmail = '';
    let failures = 0;
    try {
      if (!dbPool) {
        throw new AppError({
          statusCode: 503,
          code: 'DATABASE_UNAVAILABLE',
          title: 'Database Unavailable',
          detail: 'Database connection pool is not configured.'
        });
      }

      if (!csrfSecret) {
        throw new AppError({
          statusCode: 500,
          code: 'INTERNAL_SERVER_ERROR',
          title: 'Security Configuration Error',
          detail: 'CSRF secret is not configured.'
        });
      }

      const parseResult = LoginSchema.safeParse(req.body);
      if (!parseResult.success) {
        throw parseResult.error;
      }
      attemptedEmail = parseResult.data.email.trim().toLowerCase();

      const throttle = protection?.store;
      const account = loginAccountHash(attemptedEmail);
      const device = (res.locals.loginDevice as string | null | undefined) ?? null;
      const bucket = loginBucket(account, device);
      if (throttle) {
        const claim = await throttle.claim(bucket, account);
        if (claim.waitSeconds > 0) {
          res.setHeader('Retry-After', String(claim.waitSeconds));
          throw new AppError({
            statusCode: 429,
            code: 'LOGIN_DELAYED',
            title: 'Please Wait Before Trying Again',
            detail: `Too many unsuccessful sign-in attempts. Please wait ${claim.waitSeconds} second${claim.waitSeconds === 1 ? '' : 's'} and try again.`
          });
        }
        failures = claim.failures;
      }

      const result = await authService.login(
        dbPool,
        parseResult.data,
        csrfSecret
      );

      if (throttle) {
        await throttle.clear(bucket, account)
          .catch((err: unknown) => logger.error({ err }, 'Failed to reset the sign-in delay'));
        const cookie = [
          `${LOGIN_DEVICE_COOKIE_NAME}=${issueLoginDevice(account, csrfSecret, device ?? undefined)}`,
          'Path=/api/v1/auth', 'HttpOnly', 'SameSite=Lax', `Max-Age=${LOGIN_DEVICE_MAX_AGE_SECONDS}`,
          ...(isProduction ? ['Secure'] : [])
        ].join('; ');
        appendCookieHeader(res, cookie);
      }

      await recordAuthEvent(dbPool, 'AUTH_LOGIN_SUCCESS', attemptedEmail, result.user.id, req.ip);

      // Issue raw session token strictly via Secure, HttpOnly cookie
      setSessionCookie(res, result.rawSessionToken, isProduction, result.sessionExpiresAt);

      res.status(200).json({
        success: true,
        user: result.user,
        csrfToken: result.csrfToken
      });
    } catch (err) {
      if (attemptedEmail && err instanceof AppError && err.code === 'INVALID_CREDENTIALS') {
        await recordAuthEvent(dbPool, 'AUTH_LOGIN_FAILED', attemptedEmail, null, req.ip);
        if (protection?.store && failures >= LOGIN_ALERT_AFTER_FAILURES) {
          // Not awaited: the reply must take the same time whether or not the account exists.
          void sendLoginAlert(protection.store, protection.emailService, protection.appBaseUrl, attemptedEmail, loginAccountHash(attemptedEmail));
        }
      }
      next(err);
    }
  };
}

export function sessionHandler(
  dbPool?: Pool,
  authService: AuthService = new AuthService(),
  csrfSecret?: string,
  isProduction: boolean = false
) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (!dbPool) {
        throw new AppError({
          statusCode: 503,
          code: 'DATABASE_UNAVAILABLE',
          title: 'Database Unavailable',
          detail: 'Database connection pool is not configured.'
        });
      }

      if (!csrfSecret) {
        throw new AppError({
          statusCode: 500,
          code: 'INTERNAL_SERVER_ERROR',
          title: 'Security Configuration Error',
          detail: 'CSRF secret is not configured.'
        });
      }

      const cookies = parseCookies(req.headers.cookie);
      const sessionToken = cookies[SESSION_COOKIE_NAME];

      if (!sessionToken) {
        res.status(401).json({
          authenticated: false,
          error: 'UNAUTHENTICATED',
          message: 'No active session found.'
        });
        return;
      }

      const session = await authService.validateSession(dbPool, sessionToken, csrfSecret);
      if (!session) {
        clearSessionCookie(res, isProduction);
        res.status(401).json({
          authenticated: false,
          error: 'UNAUTHENTICATED',
          message: 'Session is invalid or has expired.'
        });
        return;
      }

      res.status(200).json(session);
    } catch (err) {
      next(err);
    }
  };
}

export function logoutHandler(
  dbPool?: Pool,
  authService: AuthService = new AuthService(),
  isProduction: boolean = false
) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const cookies = parseCookies(req.headers.cookie);
      const sessionToken = cookies[SESSION_COOKIE_NAME];

      if (dbPool && sessionToken) {
        await authService.logout(dbPool, sessionToken);
      }

      clearSessionCookie(res, isProduction);

      res.status(200).json({
        success: true,
        message: 'Logged out successfully.'
      });
    } catch (err) {
      next(err);
    }
  };
}

export function changePasswordHandler(
  dbPool?: Pool,
  authService: AuthService = new AuthService(),
  csrfSecret?: string,
  isProduction: boolean = false
) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (!dbPool) {
        throw new AppError({
          statusCode: 503,
          code: 'DATABASE_UNAVAILABLE',
          title: 'Database Unavailable',
          detail: 'Database connection pool is not configured.'
        });
      }

      if (!csrfSecret) {
        throw new AppError({
          statusCode: 500,
          code: 'INTERNAL_SERVER_ERROR',
          title: 'Security Configuration Error',
          detail: 'CSRF secret is not configured.'
        });
      }

      const cookies = parseCookies(req.headers.cookie);
      const sessionToken = cookies[SESSION_COOKIE_NAME];
      if (!sessionToken) {
        throw new AppError({
          statusCode: 401,
          code: 'UNAUTHENTICATED',
          title: 'Authentication Required',
          detail: 'Active session cookie is required to change password.'
        });
      }

      const session = await authService.validateSession(dbPool, sessionToken, csrfSecret);
      if (!session) {
        clearSessionCookie(res, isProduction);
        throw new AppError({
          statusCode: 401,
          code: 'UNAUTHENTICATED',
          title: 'Session Invalid',
          detail: 'Session is invalid or has expired.'
        });
      }

      const csrfHeader = req.headers['x-csrf-token'];
      const csrfTokenValue = typeof csrfHeader === 'string' ? csrfHeader.trim() : '';
      if (!csrfTokenValue || !verifyCsrfToken(csrfTokenValue, session.sessionId, csrfSecret)) {
        throw new AppError({
          statusCode: 403,
          code: 'CSRF_TOKEN_INVALID',
          title: 'Invalid CSRF Token',
          detail: 'A valid session-bound X-CSRF-Token header is required.'
        });
      }

      const parseResult = ChangePasswordSchema.safeParse(req.body);
      if (!parseResult.success) {
        throw parseResult.error;
      }

      const result = await authService.changePassword(
        dbPool,
        session.user.id,
        session.user.email,
        parseResult.data,
        csrfSecret
      );

      await recordAuthEvent(dbPool, 'AUTH_PASSWORD_CHANGED', session.user.email, session.user.id, req.ip);

      setSessionCookie(res, result.rawSessionToken, isProduction, result.sessionExpiresAt);

      res.status(200).json({
        success: true,
        message: 'Password updated successfully.',
        user: result.user,
        csrfToken: result.csrfToken
      });
    } catch (err) {
      next(err);
    }
  };
}
