// src/server.ts
import 'dotenv/config'; // CRÍTICO: Carga .env antes de cualquier importación dependiente
import http from 'http';
import {
    getServerPort,
    validateRuntimeEnv,
} from './infrastructure/http/config/env.config.js';
import { app } from './app.js';
import { initializeSocketServer } from './infrastructure/websockets/socket.server.js';
import { disconnectDatabase } from './infrastructure/database/prisma.client.js';

const HOST = '0.0.0.0';
const SHUTDOWN_TIMEOUT_MS = 10_000;

const startServer = (): void => {
    try {
        validateRuntimeEnv();
        const port = getServerPort();

        const httpServer = http.createServer(app);
        const io = initializeSocketServer(httpServer);

        let isShuttingDown = false;

        const gracefulShutdown = (signal: string): void => {
            if (isShuttingDown) {
                return;
            }
            isShuttingDown = true;

            console.log(`🛑 Recibida señal ${signal}. Cerrando servidor ordenadamente...`);

            const forceExitTimer = setTimeout(() => {
                console.error('⚠️ Tiempo de cierre ordenado agotado. Forzando salida.');
                process.exit(1);
            }, SHUTDOWN_TIMEOUT_MS);
            forceExitTimer.unref();

            // Socket.IO close() also closes the attached httpServer when running on it
            io.close(() => {
                const finalize = async (): Promise<void> => {
                    try {
                        await disconnectDatabase();
                        clearTimeout(forceExitTimer);
                        process.exit(0);
                    } catch (err: unknown) {
                        console.error('❌ Error al cerrar conexiones de base de datos:', err);
                        clearTimeout(forceExitTimer);
                        process.exit(1);
                    }
                };

                if (httpServer.listening) {
                    httpServer.close(() => {
                        void finalize();
                    });
                } else {
                    void finalize();
                }
            });
        };

        process.once('SIGTERM', () => gracefulShutdown('SIGTERM'));
        process.once('SIGINT', () => gracefulShutdown('SIGINT'));

        httpServer.listen(port, HOST, () => {
            console.log('=================================================');
            console.log(`🚀 RoomieMatch Backend (HTTP + Socket.IO) escuchando en ${HOST}:${port}`);
            console.log(`📍 Health check: http://localhost:${port}/api/health`);
            console.log('=================================================');
        });
    } catch (error: unknown) {
        const message =
            error instanceof Error ? error.message : 'Error inesperado al iniciar el servidor.';
        console.error(`❌ Error al iniciar el servidor: ${message}`);
        process.exit(1);
    }
};

startServer();
