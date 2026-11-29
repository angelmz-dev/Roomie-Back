// src/infrastructure/http/config/env.config.ts
import 'dotenv/config';
import type { StringValue } from 'ms';

const MIN_PRODUCTION_JWT_SECRET_LENGTH = 32;
const DURATION_PATTERN = /^(\d+)(ms|s|m|h|d|w|y)?$/i;

export interface JwtConfig {
    secretKey: string;
    expiresIn: StringValue;
}

export function getJwtConfig(): JwtConfig {
    const rawSecret = process.env.JWT_SECRET?.trim();
    const isProduction = process.env.NODE_ENV === 'production';

    if (!rawSecret || rawSecret.length === 0) {
        throw new Error(
            'La variable de entorno JWT_SECRET es obligatoria en todos los entornos.'
        );
    }

    if (isProduction && rawSecret.length < MIN_PRODUCTION_JWT_SECRET_LENGTH) {
        throw new Error(
            `En producción, JWT_SECRET debe tener al menos ${MIN_PRODUCTION_JWT_SECRET_LENGTH} caracteres.`
        );
    }

    const rawExpiresIn = process.env.JWT_EXPIRES_IN?.trim() || '1h';
    if (!DURATION_PATTERN.test(rawExpiresIn)) {
        throw new Error(
            'La variable de entorno JWT_EXPIRES_IN tiene un formato inválido (ej. 1h, 30m, 7d).'
        );
    }

    return {
        secretKey: rawSecret,
        expiresIn: rawExpiresIn as StringValue,
    };
}

export function getServerPort(): number {
    const rawPort = process.env.PORT?.trim();
    if (!rawPort) {
        return 3000;
    }

    const parsed = Number(rawPort);
    if (!Number.isInteger(parsed) || parsed < 1 || parsed > 65535) {
        throw new Error('La variable de entorno PORT debe ser un entero entre 1 y 65535.');
    }

    return parsed;
}

export function getTrustProxyHops(): number {
    const rawValue = process.env.TRUST_PROXY_HOPS?.trim();
    const isProduction = process.env.NODE_ENV === 'production';

    if (!rawValue) {
        // 0 in local development to prevent X-Forwarded-For spoofing; 1 behind a single cloud reverse proxy (e.g. Railway)
        return isProduction ? 1 : 0;
    }

    const parsed = Number(rawValue);
    if (!Number.isInteger(parsed) || parsed < 0 || parsed > 5) {
        throw new Error(
            'La variable de entorno TRUST_PROXY_HOPS debe ser un entero entre 0 y 5.'
        );
    }

    return parsed;
}

export function validateRuntimeEnv(): void {
    getJwtConfig();
    getServerPort();
    getTrustProxyHops();

    if (!process.env.DATABASE_URL?.trim()) {
        throw new Error('La variable de entorno DATABASE_URL es obligatoria.');
    }
}

