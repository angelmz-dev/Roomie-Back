// src/infrastructure/http/middlewares/rate-limit.middleware.ts
import type { Request, Response } from 'express';
import { rateLimit, ipKeyGenerator } from 'express-rate-limit';

function buildRateLimitResponse(errorMessage: string) {
    return (_req: Request, res: Response): void => {
        res.status(429).json({
            success: false,
            error: errorMessage,
        });
    };
}

function getAuthenticatedUserKey(req: Request): string {
    if (req.user?.id) {
        return `user:${req.user.id}`;
    }

    return ipKeyGenerator(req.ip ?? '0.0.0.0');
}

// Login: 10 failed attempts per 15 minutes per IP
export const loginRateLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 10,
    skipSuccessfulRequests: true,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: buildRateLimitResponse(
        'Demasiados intentos fallidos de inicio de sesión. Intenta nuevamente en unos minutos.'
    ),
});

// Register: 5 requests per hour per IP
export const registerRateLimiter = rateLimit({
    windowMs: 60 * 60 * 1000,
    limit: 5,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: buildRateLimitResponse(
        'Demasiados registros desde esta dirección IP. Intenta nuevamente más tarde.'
    ),
});

// Avatar upload: 10 requests per hour per authenticated user (must be mounted after jwtAuthMiddleware)
export const avatarUploadRateLimiter = rateLimit({
    windowMs: 60 * 60 * 1000,
    limit: 10,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    keyGenerator: getAuthenticatedUserKey,
    handler: buildRateLimitResponse(
        'Has alcanzado el límite de subidas de fotografía por hora. Intenta nuevamente más tarde.'
    ),
});

// Interactions: 60 requests per minute per authenticated user (must be mounted after jwtAuthMiddleware)
export const interactionRateLimiter = rateLimit({
    windowMs: 60 * 1000,
    limit: 60,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    keyGenerator: getAuthenticatedUserKey,
    handler: buildRateLimitResponse(
        'Demasiadas interacciones en poco tiempo. Espera un momento e intenta nuevamente.'
    ),
});

// General API limiter: 300 requests per minute per IP
export const apiGeneralRateLimiter = rateLimit({
    windowMs: 60 * 1000,
    limit: 300,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: buildRateLimitResponse(
        'Has superado el límite temporal de solicitudes. Intenta nuevamente en un momento.'
    ),
});

