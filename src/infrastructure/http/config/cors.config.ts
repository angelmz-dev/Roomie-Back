// src/infrastructure/http/config/cors.config.ts

export function normalizeOrigin(origin: string): string {
    return origin.trim().replace(/\/+$/, '');
}

export function resolveAllowedOrigins(): string[] {
    const rawEnv = process.env.FRONTEND_URL?.trim();
    const isProduction = process.env.NODE_ENV === 'production';

    if (rawEnv && rawEnv.length > 0) {
        const entries = rawEnv
            .split(',')
            .map(normalizeOrigin)
            .filter((entry) => entry.length > 0);

        if (entries.includes('*') && isProduction) {
            throw new Error(
                'FRONTEND_URL no puede utilizar wildcard (*) en producción.'
            );
        }

        const validOrigins = entries.filter((entry) => {
            if (entry === '*') {
                return false;
            }
            try {
                const parsed = new URL(entry);
                return parsed.protocol === 'http:' || parsed.protocol === 'https:';
            } catch {
                return false;
            }
        });

        if (validOrigins.length > 0) {
            return validOrigins;
        }

        if (isProduction) {
            throw new Error(
                'FRONTEND_URL no contiene orígenes HTTP/HTTPS válidos en producción.'
            );
        }
    }

    if (isProduction) {
        throw new Error(
            'La variable de entorno FRONTEND_URL es obligatoria en producción.'
        );
    }

    return ['http://localhost:5173'];
}

export function isOriginAllowed(
    origin: string,
    allowedOrigins: readonly string[]
): boolean {
    return allowedOrigins.includes(normalizeOrigin(origin));
}

