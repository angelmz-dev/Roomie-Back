// src/infrastructure/http/controllers/profile.controller.ts
import type { Request, Response } from 'express';
import { CreateLifestyleProfileUseCase } from '../../../application/use-cases/create-lifestyle-profile.use-case.js';
import { GetMyLifestyleProfileUseCase } from '../../../application/use-cases/get-my-lifestyle-profile.use-case.js';
import { UpdateLifestyleProfileUseCase } from '../../../application/use-cases/update-lifestyle-profile.use-case.js';
import { UploadProfileAvatarUseCase } from '../../../application/use-cases/upload-profile.use-case.js';
import type { CreateLifestyleProfileDTO } from '../../../application/dtos/create-profile.dto.js';
import type { UpdateLifestyleProfileDTO } from '../../../application/dtos/update-profile.dto.js';
import { validateImageSignature } from '../utils/image-signature.util.js';
import {
    isInternalDatabaseError,
    isPrismaUniqueConstraintError,
    sanitizeHttpErrorMessage,
} from '../utils/prisma-error.util.js';

const MAX_PREFERRED_ZONES = 20;
const MAX_ZONE_LENGTH = 60;
const MAX_BIO_LENGTH = 1000;

function parseFiniteBudget(raw: unknown): number | null {
    if (typeof raw === 'number') {
        return Number.isFinite(raw) ? raw : null;
    }
    if (typeof raw === 'string') {
        const trimmed = raw.trim();
        if (trimmed.length === 0) return null;
        const parsed = Number(trimmed);
        return Number.isFinite(parsed) ? parsed : null;
    }
    return null;
}

function parsePreferredZones(
    raw: unknown
): { valid: true; zones: string[] } | { valid: false; error: string } {
    if (!Array.isArray(raw)) {
        return {
            valid: false,
            error: 'preferredZones debe ser un arreglo de zonas de texto válidas.',
        };
    }

    if (raw.length === 0 || raw.length > MAX_PREFERRED_ZONES) {
        return {
            valid: false,
            error: `preferredZones debe contener entre 1 y ${MAX_PREFERRED_ZONES} zonas.`,
        };
    }

    const seen = new Set<string>();
    const zones: string[] = [];

    for (const item of raw) {
        if (typeof item !== 'string') {
            return {
                valid: false,
                error: 'Cada zona en preferredZones debe ser una cadena de texto.',
            };
        }

        const cleaned = item.trim().replace(/\s+/g, ' ');
        if (cleaned.length === 0 || cleaned.length > MAX_ZONE_LENGTH) {
            return {
                valid: false,
                error: `Cada zona debe tener entre 1 y ${MAX_ZONE_LENGTH} caracteres.`,
            };
        }

        const key = cleaned.toLocaleLowerCase('es-MX');
        if (!seen.has(key)) {
            seen.add(key);
            zones.push(cleaned);
        }
    }

    return { valid: true, zones };
}

function parseOptionalBoolean(
    raw: unknown,
    fieldName: string
): { valid: true; value?: boolean } | { valid: false; error: string } {
    if (raw === undefined) {
        return { valid: true };
    }
    if (typeof raw !== 'boolean') {
        return {
            valid: false,
            error: `El campo ${fieldName} debe ser un valor booleano.`,
        };
    }
    return { valid: true, value: raw };
}

function parseBio(
    raw: unknown
): { valid: true; value?: string | null } | { valid: false; error: string } {
    if (raw === undefined) {
        return { valid: true };
    }
    if (raw === null) {
        return { valid: true, value: null };
    }
    if (typeof raw !== 'string') {
        return {
            valid: false,
            error: 'El campo bio debe ser texto o null.',
        };
    }
    const trimmed = raw.trim();
    if (trimmed.length > MAX_BIO_LENGTH) {
        return {
            valid: false,
            error: `La biografía no puede superar los ${MAX_BIO_LENGTH} caracteres.`,
        };
    }
    return { valid: true, value: trimmed.length > 0 ? trimmed : null };
}

export class ProfileController {
    constructor(
        private readonly createProfileUseCase: CreateLifestyleProfileUseCase,
        private readonly getMyProfileUseCase: GetMyLifestyleProfileUseCase,
        private readonly updateProfileUseCase: UpdateLifestyleProfileUseCase,
        private readonly uploadAvatarUseCase: UploadProfileAvatarUseCase
    ) { }

    public create = async (req: Request, res: Response): Promise<void> => {
        try {
            const userId = req.user?.id;
            if (!userId) {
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

            const {
                minBudget,
                maxBudget,
                preferredZones,
                hasPets,
                toleratesPets,
                isSmoker,
                toleratesSmokers,
                bio,
            } = body as Record<string, unknown>;

            const parsedMin = parseFiniteBudget(minBudget);
            const parsedMax = parseFiniteBudget(maxBudget);
            if (parsedMin === null || parsedMax === null) {
                res.status(400).json({
                    success: false,
                    error: 'minBudget y maxBudget son obligatorios y deben ser números válidos.',
                });
                return;
            }

            const zonesResult = parsePreferredZones(preferredZones);
            if (!zonesResult.valid) {
                res.status(400).json({ success: false, error: zonesResult.error });
                return;
            }

            const hasPetsResult = parseOptionalBoolean(hasPets, 'hasPets');
            const toleratesPetsResult = parseOptionalBoolean(toleratesPets, 'toleratesPets');
            const isSmokerResult = parseOptionalBoolean(isSmoker, 'isSmoker');
            const toleratesSmokersResult = parseOptionalBoolean(
                toleratesSmokers,
                'toleratesSmokers'
            );

            if (!hasPetsResult.valid) {
                res.status(400).json({ success: false, error: hasPetsResult.error });
                return;
            }
            if (!toleratesPetsResult.valid) {
                res.status(400).json({ success: false, error: toleratesPetsResult.error });
                return;
            }
            if (!isSmokerResult.valid) {
                res.status(400).json({ success: false, error: isSmokerResult.error });
                return;
            }
            if (!toleratesSmokersResult.valid) {
                res.status(400).json({ success: false, error: toleratesSmokersResult.error });
                return;
            }

            const bioResult = parseBio(bio);
            if (!bioResult.valid) {
                res.status(400).json({ success: false, error: bioResult.error });
                return;
            }

            const dto: CreateLifestyleProfileDTO = {
                userId,
                minBudget: parsedMin,
                maxBudget: parsedMax,
                preferredZones: zonesResult.zones,
                hasPets: hasPetsResult.value ?? false,
                toleratesPets: toleratesPetsResult.value ?? true,
                isSmoker: isSmokerResult.value ?? false,
                toleratesSmokers: toleratesSmokersResult.value ?? false,
                ...(typeof bioResult.value === 'string' ? { bio: bioResult.value } : {}),
            };

            const newProfile = await this.createProfileUseCase.execute(dto);

            res.status(201).json({
                success: true,
                message: 'Perfil de estilo de vida creado exitosamente.',
                data: newProfile,
            });
        } catch (error: unknown) {
            if (isPrismaUniqueConstraintError(error)) {
                res.status(409).json({
                    success: false,
                    error: 'El usuario ya cuenta con un perfil de estilo de vida activo.',
                });
                return;
            }

            const errorMessage = sanitizeHttpErrorMessage(
                error,
                'Error al crear el perfil.'
            );
            const statusCode = isInternalDatabaseError(error)
                ? 500
                : errorMessage.includes('ya cuenta con un perfil')
                  ? 409
                  : 400;

            res.status(statusCode).json({
                success: false,
                error: errorMessage,
            });
        }
    };

    public getMyProfile = async (req: Request, res: Response): Promise<void> => {
        try {
            const userId = req.user?.id;
            if (!userId) {
                res.status(401).json({ success: false, error: 'Usuario no autenticado.' });
                return;
            }

            const profile = await this.getMyProfileUseCase.execute(userId);

            res.status(200).json({
                success: true,
                data: profile,
            });
        } catch (error: unknown) {
            const statusCode = isInternalDatabaseError(error) ? 500 : 404;
            const errorMessage = sanitizeHttpErrorMessage(
                error,
                'Error al obtener el perfil.'
            );
            res.status(statusCode).json({
                success: false,
                error: errorMessage,
            });
        }
    };

    public updateMyProfile = async (req: Request, res: Response): Promise<void> => {
        try {
            const userId = req.user?.id;
            if (!userId) {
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

            const {
                minBudget,
                maxBudget,
                preferredZones,
                hasPets,
                toleratesPets,
                isSmoker,
                toleratesSmokers,
                bio,
            } = body as Record<string, unknown>;

            let parsedMin: number | undefined;
            if (minBudget !== undefined) {
                const candidate = parseFiniteBudget(minBudget);
                if (candidate === null) {
                    res.status(400).json({
                        success: false,
                        error: 'minBudget debe ser un número válido.',
                    });
                    return;
                }
                parsedMin = candidate;
            }

            let parsedMax: number | undefined;
            if (maxBudget !== undefined) {
                const candidate = parseFiniteBudget(maxBudget);
                if (candidate === null) {
                    res.status(400).json({
                        success: false,
                        error: 'maxBudget debe ser un número válido.',
                    });
                    return;
                }
                parsedMax = candidate;
            }

            let parsedZones: string[] | undefined;
            if (preferredZones !== undefined) {
                const zonesResult = parsePreferredZones(preferredZones);
                if (!zonesResult.valid) {
                    res.status(400).json({ success: false, error: zonesResult.error });
                    return;
                }
                parsedZones = zonesResult.zones;
            }

            const hasPetsResult = parseOptionalBoolean(hasPets, 'hasPets');
            const toleratesPetsResult = parseOptionalBoolean(toleratesPets, 'toleratesPets');
            const isSmokerResult = parseOptionalBoolean(isSmoker, 'isSmoker');
            const toleratesSmokersResult = parseOptionalBoolean(
                toleratesSmokers,
                'toleratesSmokers'
            );

            if (!hasPetsResult.valid) {
                res.status(400).json({ success: false, error: hasPetsResult.error });
                return;
            }
            if (!toleratesPetsResult.valid) {
                res.status(400).json({ success: false, error: toleratesPetsResult.error });
                return;
            }
            if (!isSmokerResult.valid) {
                res.status(400).json({ success: false, error: isSmokerResult.error });
                return;
            }
            if (!toleratesSmokersResult.valid) {
                res.status(400).json({ success: false, error: toleratesSmokersResult.error });
                return;
            }

            const bioResult = parseBio(bio);
            if (!bioResult.valid) {
                res.status(400).json({ success: false, error: bioResult.error });
                return;
            }

            const dto: UpdateLifestyleProfileDTO = {
                userId,
                ...(parsedMin !== undefined && { minBudget: parsedMin }),
                ...(parsedMax !== undefined && { maxBudget: parsedMax }),
                ...(parsedZones !== undefined && { preferredZones: parsedZones }),
                ...(hasPetsResult.value !== undefined && { hasPets: hasPetsResult.value }),
                ...(toleratesPetsResult.value !== undefined && {
                    toleratesPets: toleratesPetsResult.value,
                }),
                ...(isSmokerResult.value !== undefined && { isSmoker: isSmokerResult.value }),
                ...(toleratesSmokersResult.value !== undefined && {
                    toleratesSmokers: toleratesSmokersResult.value,
                }),
                ...(bioResult.value !== undefined && { bio: bioResult.value }),
            };

            const updatedProfile = await this.updateProfileUseCase.execute(dto);

            res.status(200).json({
                success: true,
                message: 'Perfil actualizado exitosamente.',
                data: updatedProfile,
            });
        } catch (error: unknown) {
            const errorMessage = sanitizeHttpErrorMessage(
                error,
                'Error al actualizar el perfil.'
            );
            const statusCode = isInternalDatabaseError(error)
                ? 500
                : errorMessage.includes('no encontrado')
                  ? 404
                  : 400;

            res.status(statusCode).json({
                success: false,
                error: errorMessage,
            });
        }
    };

    public uploadAvatar = async (req: Request, res: Response): Promise<void> => {
        try {
            const userId = req.user?.id;
            if (!userId) {
                res.status(401).json({ success: false, error: 'Usuario no autenticado.' });
                return;
            }

            if (!req.file || !req.file.buffer) {
                res.status(400).json({
                    success: false,
                    error: 'No se proporcionó ninguna imagen en el campo "avatar".',
                });
                return;
            }

            // Validación de firma binaria (magic bytes) y coherencia con el MIME declarado
            const signatureCheck = validateImageSignature(
                req.file.buffer,
                req.file.mimetype
            );
            if (!signatureCheck.valid) {
                res.status(400).json({
                    success: false,
                    error:
                        signatureCheck.error ??
                        'El archivo no corresponde a una imagen válida.',
                });
                return;
            }

            const updatedProfile = await this.uploadAvatarUseCase.execute(
                userId,
                req.file.buffer
            );

            res.status(200).json({
                success: true,
                message: 'Fotografía de perfil actualizada exitosamente.',
                data: updatedProfile,
            });
        } catch (error: unknown) {
            const errorMessage = sanitizeHttpErrorMessage(
                error,
                'Error al subir la fotografía.'
            );
            const statusCode = isInternalDatabaseError(error) ? 500 : 400;

            res.status(statusCode).json({
                success: false,
                error: errorMessage,
            });
        }
    };
}
