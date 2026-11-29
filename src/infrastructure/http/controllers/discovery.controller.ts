// src/infrastructure/http/controllers/discovery.controller.ts
import type { Request, Response } from 'express';
import { GetCompatibleProfilesUseCase } from '../../../application/use-cases/get-compatible-profiles.use-case.js';
import type { PaginationDTO } from '../../../application/dtos/pagination.dto.js';
import {
    isInternalDatabaseError,
    sanitizeHttpErrorMessage,
} from '../utils/prisma-error.util.js';

export class DiscoveryController {
    constructor(private readonly getCompatibleProfilesUseCase: GetCompatibleProfilesUseCase) { }

    public getFeed = async (req: Request, res: Response): Promise<void> => {
        try {
            const currentUserId = req.user?.id;

            if (!currentUserId) {
                res.status(401).json({ success: false, error: 'Usuario no autenticado.' });
                return;
            }

            const page = parseInt(req.query.page as string, 10) || 1;
            const limit = parseInt(req.query.limit as string, 10) || 10;

            const pagination: PaginationDTO = {
                page: page > 0 ? page : 1,
                limit: limit > 0 && limit <= 50 ? limit : 10,
            };

            const profiles = await this.getCompatibleProfilesUseCase.execute(currentUserId, pagination);

            res.status(200).json({
                success: true,
                message: 'Feed de discovery generado exitosamente.',
                meta: {
                    page: pagination.page,
                    limit: pagination.limit,
                    returned: profiles.length,
                },
                data: profiles,
            });
        } catch (error: unknown) {
            const errorMessage = sanitizeHttpErrorMessage(
                error,
                'Error al generar el feed de discovery.'
            );
            const statusCode = isInternalDatabaseError(error)
                ? 500
                : errorMessage.includes('Debes completar tu perfil')
                  ? 400
                  : 500;

            res.status(statusCode).json({
                success: false,
                error: errorMessage,
            });
        }
    };
}
