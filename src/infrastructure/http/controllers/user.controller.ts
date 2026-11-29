// src/infrastructure/http/controllers/user.controller.ts
import type { Request, Response } from 'express';
import { RegisterUserUseCase } from '../../../application/use-cases/register-user.use-case.js';
import { LoginUserUseCase } from '../../../application/use-cases/login-user.use-case.js';
import type { RegisterUserDTO } from '../../../application/dtos/register-user.dto.js';
import type { LoginUserDTO } from '../../../application/dtos/login-user.dto.js';
import {
    isInternalDatabaseError,
    sanitizeHttpErrorMessage,
} from '../utils/prisma-error.util.js';

const MIN_REGISTER_PASSWORD_LENGTH = 8;
const MAX_BCRYPT_PASSWORD_BYTES = 72;
const MAX_FULL_NAME_LENGTH = 120;
const MAX_EMAIL_LENGTH = 254;

export class UserController {
    constructor(
        private readonly registerUserUseCase: RegisterUserUseCase,
        private readonly loginUserUseCase: LoginUserUseCase
    ) { }

    public register = async (req: Request, res: Response): Promise<void> => {
        try {
            const body: unknown = req.body;
            if (typeof body !== 'object' || body === null || Array.isArray(body)) {
                res.status(400).json({
                    success: false,
                    error: 'El cuerpo de la petición es inválido.',
                });
                return;
            }

            const { email, fullName, password } = body as Record<string, unknown>;

            if (
                typeof email !== 'string' ||
                typeof fullName !== 'string' ||
                typeof password !== 'string'
            ) {
                res.status(400).json({
                    success: false,
                    error: 'Todos los campos (email, fullName, password) son obligatorios y deben ser texto.',
                });
                return;
            }

            const trimmedEmail = email.trim();
            const trimmedFullName = fullName.trim();

            if (!trimmedEmail || !trimmedFullName || password.length === 0) {
                res.status(400).json({
                    success: false,
                    error: 'Todos los campos (email, fullName, password) son obligatorios.',
                });
                return;
            }

            if (trimmedEmail.length > MAX_EMAIL_LENGTH || trimmedFullName.length > MAX_FULL_NAME_LENGTH) {
                res.status(400).json({
                    success: false,
                    error: 'El correo o el nombre completo superan la longitud máxima permitida.',
                });
                return;
            }

            if (password.length < MIN_REGISTER_PASSWORD_LENGTH) {
                res.status(400).json({
                    success: false,
                    error: 'La contraseña debe contener al menos 8 caracteres.',
                });
                return;
            }

            if (Buffer.byteLength(password, 'utf8') > MAX_BCRYPT_PASSWORD_BYTES) {
                res.status(400).json({
                    success: false,
                    error: 'La contraseña excede la longitud máxima permitida (72 bytes).',
                });
                return;
            }

            const dto: RegisterUserDTO = {
                email: trimmedEmail,
                fullName: trimmedFullName,
                passwordText: password,
            };

            const newUser = await this.registerUserUseCase.execute(dto);

            res.status(201).json({
                success: true,
                message: 'Usuario registrado exitosamente en RoomieMatch.',
                data: {
                    id: newUser.id,
                    email: newUser.email,
                    fullName: newUser.fullName,
                    createdAt: newUser.createdAt,
                },
            });
        } catch (error: unknown) {
            const status = isInternalDatabaseError(error) ? 500 : 400;
            const errorMessage = sanitizeHttpErrorMessage(
                error,
                'Error inesperado al registrar el usuario.'
            );

            res.status(status).json({
                success: false,
                error: errorMessage,
            });
        }
    };

    public login = async (req: Request, res: Response): Promise<void> => {
        try {
            const body: unknown = req.body;
            if (typeof body !== 'object' || body === null || Array.isArray(body)) {
                res.status(400).json({
                    success: false,
                    error: 'El cuerpo de la petición es inválido.',
                });
                return;
            }

            const { email, password } = body as Record<string, unknown>;

            if (typeof email !== 'string' || typeof password !== 'string') {
                res.status(400).json({
                    success: false,
                    error: 'El email y la contraseña son obligatorios.',
                });
                return;
            }

            const trimmedEmail = email.trim();
            if (!trimmedEmail || password.length === 0) {
                res.status(400).json({
                    success: false,
                    error: 'El email y la contraseña son obligatorios.',
                });
                return;
            }

            const dto: LoginUserDTO = {
                email: trimmedEmail,
                passwordText: password,
            };

            const response = await this.loginUserUseCase.execute(dto);

            res.status(200).json({
                success: true,
                message: 'Autenticación exitosa',
                data: response,
            });
        } catch (error: unknown) {
            const status = isInternalDatabaseError(error) ? 500 : 401;
            const errorMessage = sanitizeHttpErrorMessage(
                error,
                'Error en la autenticación.'
            );

            res.status(status).json({
                success: false,
                error: errorMessage,
            });
        }
    };
}
