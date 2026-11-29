// src/infrastructure/http/controllers/interaction.controller.ts
import type { Request, Response } from 'express';
import { CreateInteractionUseCase } from '../../../application/use-cases/create-interaction.use-case.js';
import { InteractionType } from '../../../domain/entities/interaction.entity.js';
import type { CreateInteractionDTO } from '../../../application/dtos/create-interaction.dto.js';
import {
    isInternalDatabaseError,
    sanitizeHttpErrorMessage,
} from '../utils/prisma-error.util.js';

const MAX_IDENTIFIER_LENGTH = 100;

export class InteractionController {
    constructor(private readonly createInteractionUseCase: CreateInteractionUseCase) { }

    public swipe = async (req: Request, res: Response): Promise<void> => {
        try {
            const currentUserId = req.user?.id;

            if (!currentUserId) {
                res.status(401).json({ success: false, error: 'Usuario no autenticado.' });
                return;
            }

            const body: unknown = req.body;
            if (typeof body !== 'object' || body === null || Array.isArray(body)) {
                res.status(400).json({
                    success: false,
                    error: 'El cuerpo de la petición es inválido.',
                });
                return;
            }

            const { toUserId, type } = body as Record<string, unknown>;

            if (
                typeof toUserId !== 'string' ||
                toUserId.trim().length === 0 ||
                toUserId.trim().length > MAX_IDENTIFIER_LENGTH ||
                typeof type !== 'string' ||
                !Object.values(InteractionType).includes(type as InteractionType)
            ) {
                res.status(400).json({
                    success: false,
                    error: 'Faltan parámetros obligatorios o el tipo de interacción es inválido (debe ser LIKE o DISLIKE).',
                });
                return;
            }

            const dto: CreateInteractionDTO = {
                fromUserId: currentUserId,
                toUserId: toUserId.trim(),
                type: type as InteractionType,
            };

            const result = await this.createInteractionUseCase.execute(dto);

            res.status(201).json({
                success: true,
                message: 'Interacción registrada exitosamente.',
                data: {
                    interaction: result.interaction,
                    isMatch: result.isMatch,
                    match: result.match,
                },
            });
        } catch (error: unknown) {
            const errorMessage = sanitizeHttpErrorMessage(
                error,
                'Error al registrar la interacción.'
            );

            const statusCode = isInternalDatabaseError(error)
                ? 500
                : errorMessage.includes('Ya has interactuado')
                  ? 409
                  : 400;

            res.status(statusCode).json({
                success: false,
                error: errorMessage,
            });
        }
    };
}
