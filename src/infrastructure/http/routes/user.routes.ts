// src/infrastructure/http/routes/user.routes.ts
import { Router } from 'express';
import { UserController } from '../controllers/user.controller.js';
import { PrismaUserRepository } from '../../repositories/prisma-user.repository.js';
import { BcryptPasswordHasher } from '../../services/bcrypt-password-hasher.service.js';
import { JwtTokenService } from '../../services/jwt-token.service.js';
import { RegisterUserUseCase } from '../../../application/use-cases/register-user.use-case.js';
import { LoginUserUseCase } from '../../../application/use-cases/login-user.use-case.js';
import {
    loginRateLimiter,
    registerRateLimiter,
} from '../middlewares/rate-limit.middleware.js';

const router = Router();

// --- COMPOSITION ROOT ---
const userRepository = new PrismaUserRepository();
const passwordHasher = new BcryptPasswordHasher();
const tokenService = new JwtTokenService();

const registerUserUseCase = new RegisterUserUseCase(userRepository, passwordHasher);
const loginUserUseCase = new LoginUserUseCase(userRepository, passwordHasher, tokenService);

const userController = new UserController(registerUserUseCase, loginUserUseCase);

// --- DEFINICIÓN DE ENDPOINTS ---
router.post('/register', registerRateLimiter, userController.register);
router.post('/login', loginRateLimiter, userController.login);

export { router as userRoutes };
