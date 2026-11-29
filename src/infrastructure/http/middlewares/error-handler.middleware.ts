// src/infrastructure/http/middlewares/error-handler.middleware.ts
import type { NextFunction, Request, Response } from 'express';
import multer from 'multer';

interface HttpErrorLike {
    status?: unknown;
    statusCode?: unknown;
    type?: unknown;
}

export function globalErrorHandler(
    error: unknown,
    _req: Request,
    res: Response,
    next: NextFunction
): void {
    if (res.headersSent) {
        next(error);
        return;
    }

    if (error instanceof multer.MulterError) {
        if (error.code === 'LIMIT_FILE_SIZE') {
            res.status(413).json({
                success: false,
                error: 'La imagen supera el límite máximo permitido de 5 MB.',
            });
            return;
        }

        res.status(400).json({
            success: false,
            error: 'Error al procesar el archivo subido. Verifica el campo "avatar".',
        });
        return;
    }

    if (error instanceof SyntaxError) {
        const httpErr = error as unknown as HttpErrorLike;
        if (httpErr.status === 400 || httpErr.type === 'entity.parse.failed') {
            res.status(400).json({
                success: false,
                error: 'El cuerpo JSON de la petición es inválido.',
            });
            return;
        }
    }

    if (error instanceof Error) {
        if (error.message.includes('Formato de archivo no válido')) {
            res.status(400).json({
                success: false,
                error: error.message,
            });
            return;
        }

        if (error.message === 'Origen no permitido por CORS.') {
            res.status(403).json({
                success: false,
                error: error.message,
            });
            return;
        }
    }

    res.status(500).json({
        success: false,
        error: 'Error interno del servidor.',
    });
}

