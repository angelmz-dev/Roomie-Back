// src/infrastructure/http/utils/prisma-error.util.ts

interface ErrorWithCode {
    code?: unknown;
    name?: unknown;
}

export function isPrismaUniqueConstraintError(error: unknown): boolean {
    if (typeof error !== 'object' || error === null) {
        return false;
    }

    return (error as ErrorWithCode).code === 'P2002';
}

export function isInternalDatabaseError(error: unknown): boolean {
    if (typeof error !== 'object' || error === null) {
        return false;
    }

    const candidate = error as ErrorWithCode;
    if (typeof candidate.name === 'string' && candidate.name.startsWith('PrismaClient')) {
        return true;
    }

    if (typeof candidate.code === 'string' && /^P\d{4}$/.test(candidate.code)) {
        return true;
    }

    if (error instanceof Error) {
        const msg = error.message;
        if (
            msg.includes('prisma.') ||
            msg.includes('Invalid `prisma.') ||
            msg.includes('Unique constraint failed')
        ) {
            return true;
        }
    }

    return false;
}

export function sanitizeHttpErrorMessage(
    error: unknown,
    fallbackMessage: string
): string {
    if (isInternalDatabaseError(error)) {
        return fallbackMessage;
    }

    if (error instanceof Error && error.message.trim().length > 0) {
        return error.message;
    }

    return fallbackMessage;
}

