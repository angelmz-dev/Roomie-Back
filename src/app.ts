// src/app.ts
import 'dotenv/config';
import express, {
    type Application,
    type NextFunction,
    type Request,
    type Response,
} from 'express';
import cors from 'cors';
import { userRoutes } from './infrastructure/http/routes/user.routes.js';
import { profileRoutes } from './infrastructure/http/routes/profile.routes.js';
import { discoveryRoutes } from './infrastructure/http/routes/discovery.routes.js';
import { interactionRoutes } from './infrastructure/http/routes/interaction.routes.js';
import { chatRoutes } from './infrastructure/http/routes/chat.routes.js';
import {
    isOriginAllowed,
    resolveAllowedOrigins,
} from './infrastructure/http/config/cors.config.js';
import { getTrustProxyHops } from './infrastructure/http/config/env.config.js';
import { apiGeneralRateLimiter } from './infrastructure/http/middlewares/rate-limit.middleware.js';
import { globalErrorHandler } from './infrastructure/http/middlewares/error-handler.middleware.js';
import { checkDatabaseHealth } from './infrastructure/database/prisma.client.js';

const app: Application = express();
const allowedOrigins = resolveAllowedOrigins();

// 1. Seguridad HTTP y configuración de proxy inverso (controlado por TRUST_PROXY_HOPS)
app.disable('x-powered-by');
app.set('trust proxy', getTrustProxyHops());

app.use((_req: Request, res: Response, next: NextFunction) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    next();
});

app.use(
    cors({
        origin: (origin, callback) => {
            if (!origin || isOriginAllowed(origin, allowedOrigins)) {
                callback(null, true);
                return;
            }
            callback(new Error('Origen no permitido por CORS.'));
        },
        credentials: true,
        methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
    })
);

app.use(express.json({ limit: '100kb' }));

// 2. Health Check (sin rate limiter restrictivo para probes de Railway)
app.get('/api/health', async (_req: Request, res: Response) => {
    const dbHealthy = await checkDatabaseHealth();
    const statusCode = dbHealthy ? 200 : 503;

    res.status(statusCode).json({
        status: dbHealthy ? 'OK' : 'DEGRADED',
        service: 'RoomieMatch API',
        database: dbHealthy ? 'connected' : 'unavailable',
        timestamp: new Date().toISOString(),
    });
});

// 3. Límite general de la API REST y rutas de módulos
app.use('/api', apiGeneralRateLimiter);

app.use('/api/users', userRoutes);
app.use('/api/profiles', profileRoutes);
app.use('/api/discovery', discoveryRoutes);
app.use('/api/interactions', interactionRoutes);
app.use('/api/chat', chatRoutes);

// 4. Manejo global de errores (Multer, JSON malformado, CORS y fallos internos)
app.use(globalErrorHandler);

export { app };
export default app;
