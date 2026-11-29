// src/infrastructure/websockets/socket.server.ts
import type { IncomingMessage, Server as HttpServer } from 'http';
import { Server as SocketIOServer, type Socket } from 'socket.io';
import { JwtTokenService } from '../services/jwt-token.service.js';
import { PrismaChatMessageRepository } from '../repositories/prisma-chat-message.repository.js';
import { PrismaMatchRepository } from '../repositories/prisma-match.repository.js';
import { SendChatMessageUseCase } from '../../application/use-cases/send-chat-message.use-case.js';
import type { ChatMessageEntity } from '../../domain/entities/chat-message.entity.js';
import {
    isOriginAllowed,
    resolveAllowedOrigins,
} from '../http/config/cors.config.js';
import { sanitizeHttpErrorMessage } from '../http/utils/prisma-error.util.js';

const MAX_TIMEOUT_MS = 2_147_483_647;
const MAX_IDENTIFIER_LENGTH = 100;
const MAX_MESSAGE_LENGTH = 1000;
const SOCKET_MAX_HTTP_BUFFER_SIZE = 16 * 1024; // 16 KB

const MESSAGE_RATE_LIMIT_MAX = 30;
const MESSAGE_RATE_LIMIT_WINDOW_MS = 60_000;
const JOIN_RATE_LIMIT_MAX = 60;
const JOIN_RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_CLEANUP_INTERVAL_MS = 5 * 60_000;

type SocketErrorCode =
    | 'TOKEN_EXPIRED'
    | 'UNAUTHORIZED'
    | 'FORBIDDEN'
    | 'NOT_FOUND'
    | 'INVALID_PAYLOAD'
    | 'STALE_OPERATION'
    | 'RATE_LIMITED'
    | 'SEND_FAILED';

type SocketAckResponse<T> =
    | { ok: true; data: T }
    | { ok: false; error: string; code: SocketErrorCode };

interface AuthenticatedSocket extends Socket {
    userId?: string;
    tokenExpMs?: number;
    activeMatchId?: string | null;
    roomOpVersion?: number;
}

/**
 * In-memory per-authenticated-user sliding window rate limiter.
 * Persists across socket reconnections for the same userId and periodically
 * prunes expired entries to keep memory bounded (single-instance MVP).
 */
class UserSlidingWindowLimiter {
    private readonly buckets = new Map<string, number[]>();
    private readonly maxEvents: number;
    private readonly windowMs: number;

    constructor(maxEvents: number, windowMs: number) {
        this.maxEvents = maxEvents;
        this.windowMs = windowMs;
    }

    public consume(userId: string, now: number = Date.now()): boolean {
        const cutoff = now - this.windowMs;
        const existing = this.buckets.get(userId);
        const active = existing ? existing.filter((ts) => ts > cutoff) : [];

        if (active.length >= this.maxEvents) {
            this.buckets.set(userId, active);
            return false;
        }

        active.push(now);
        this.buckets.set(userId, active);
        return true;
    }

    public pruneExpired(now: number = Date.now()): void {
        const cutoff = now - this.windowMs;
        for (const [key, timestamps] of this.buckets.entries()) {
            const active = timestamps.filter((ts) => ts > cutoff);
            if (active.length === 0) {
                this.buckets.delete(key);
            } else {
                this.buckets.set(key, active);
            }
        }
    }
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function safeAck<T>(ack: unknown, response: SocketAckResponse<T>): void {
    if (typeof ack === 'function') {
        try {
            (ack as (payload: SocketAckResponse<T>) => void)(response);
        } catch {
            // Ignore errors thrown by malformed client callbacks
        }
    }
}

function extractMatchId(raw: unknown): string | null {
    if (typeof raw !== 'string') {
        return null;
    }

    const trimmed = raw.trim();
    if (trimmed.length === 0 || trimmed.length > MAX_IDENTIFIER_LENGTH) {
        return null;
    }

    return trimmed;
}

function extractHandshakeToken(socket: Socket): string | null {
    const authPayload: unknown = socket.handshake.auth;
    if (isRecord(authPayload) && typeof authPayload.token === 'string') {
        const trimmed = authPayload.token.trim();
        if (trimmed.length > 0) {
            return trimmed;
        }
    }

    const authHeader = socket.handshake.headers.authorization;
    if (typeof authHeader === 'string') {
        const trimmed = authHeader.trim();
        if (trimmed.toLowerCase().startsWith('bearer ')) {
            const token = trimmed.slice(7).trim();
            if (token.length > 0) {
                return token;
            }
        }
    }

    return null;
}

export const initializeSocketServer = (httpServer: HttpServer): SocketIOServer => {
    const allowedOrigins = resolveAllowedOrigins();

    const io = new SocketIOServer(httpServer, {
        maxHttpBufferSize: SOCKET_MAX_HTTP_BUFFER_SIZE,
        cors: {
            origin: allowedOrigins,
            methods: ['GET', 'POST'],
            credentials: true,
        },
        allowRequest: (
            req: IncomingMessage,
            callback: (err: string | null | undefined, success: boolean) => void
        ) => {
            const originHeader = req.headers.origin;
            if (typeof originHeader === 'string' && originHeader.trim().length > 0) {
                if (!isOriginAllowed(originHeader, allowedOrigins)) {
                    callback('Origen no permitido.', false);
                    return;
                }
            }
            callback(null, true);
        },
    });

    const tokenService = new JwtTokenService();
    const chatRepo = new PrismaChatMessageRepository();
    const matchRepo = new PrismaMatchRepository();
    const sendChatMessageUseCase = new SendChatMessageUseCase(chatRepo, matchRepo);

    const messageRateLimiter = new UserSlidingWindowLimiter(
        MESSAGE_RATE_LIMIT_MAX,
        MESSAGE_RATE_LIMIT_WINDOW_MS
    );
    const joinRateLimiter = new UserSlidingWindowLimiter(
        JOIN_RATE_LIMIT_MAX,
        JOIN_RATE_LIMIT_WINDOW_MS
    );

    const cleanupInterval = setInterval(() => {
        messageRateLimiter.pruneExpired();
        joinRateLimiter.pruneExpired();
    }, RATE_LIMIT_CLEANUP_INTERVAL_MS);
    cleanupInterval.unref();

    httpServer.once('close', () => {
        clearInterval(cleanupInterval);
    });

    // 1. Middleware de Autenticación JWT para WebSockets
    io.use((socket: AuthenticatedSocket, next) => {
        try {
            const token = extractHandshakeToken(socket);

            if (!token) {
                return next(new Error('UNAUTHORIZED: Token no proporcionado.'));
            }

            const payload = tokenService.verifyToken(token);
            const userId =
                typeof payload.userId === 'string' && payload.userId.trim().length > 0
                    ? payload.userId.trim()
                    : null;

            const expClaim = payload['exp'];
            const tokenExpMs =
                typeof expClaim === 'number' && Number.isFinite(expClaim)
                    ? expClaim * 1000
                    : null;

            if (!userId || tokenExpMs === null) {
                return next(new Error('UNAUTHORIZED: Token inválido o sin expiración.'));
            }

            if (tokenExpMs <= Date.now()) {
                return next(new Error('TOKEN_EXPIRED: Tu sesión ha expirado.'));
            }

            socket.userId = userId;
            socket.tokenExpMs = tokenExpMs;
            socket.activeMatchId = null;
            socket.roomOpVersion = 0;
            next();
        } catch (error: unknown) {
            const message =
                error instanceof Error && error.name === 'TokenExpiredError'
                    ? 'TOKEN_EXPIRED: Tu sesión ha expirado.'
                    : 'UNAUTHORIZED: Token inválido o expirado.';
            next(new Error(message));
        }
    });

    const enforceActiveToken = <T>(
        socket: AuthenticatedSocket,
        ack?: unknown
    ): boolean => {
        if (
            !socket.userId ||
            typeof socket.tokenExpMs !== 'number' ||
            Date.now() >= socket.tokenExpMs
        ) {
            const message = 'Tu sesión ha expirado. Inicia sesión nuevamente.';
            socket.emit('chat_error', { code: 'TOKEN_EXPIRED', message });
            safeAck<T>(ack, { ok: false, code: 'TOKEN_EXPIRED', error: message });
            socket.disconnect(true);
            return false;
        }

        return true;
    };

    // 2. Manejo de conexiones y eventos
    io.on('connection', (socket: AuthenticatedSocket) => {
        let expirationTimer: ReturnType<typeof setTimeout> | undefined;

        const scheduleExpirationDisconnect = (): void => {
            if (typeof socket.tokenExpMs !== 'number') {
                socket.disconnect(true);
                return;
            }

            const remainingMs = socket.tokenExpMs - Date.now();
            if (remainingMs <= 0) {
                enforceActiveToken(socket);
                return;
            }

            const delayMs = Math.min(remainingMs, MAX_TIMEOUT_MS);
            expirationTimer = setTimeout(scheduleExpirationDisconnect, delayMs);
        };

        scheduleExpirationDisconnect();

        // Unirse a una sala privada de un Match específico
        socket.on('join_match_room', async (rawMatchId: unknown, ack?: unknown) => {
            if (!enforceActiveToken<{ matchId: string }>(socket, ack)) {
                return;
            }

            const authenticatedUserId = socket.userId as string;
            if (!joinRateLimiter.consume(authenticatedUserId)) {
                const message = 'Demasiados cambios de conversación en poco tiempo. Espera un momento.';
                socket.emit('chat_error', { code: 'RATE_LIMITED', message });
                safeAck<{ matchId: string }>(ack, {
                    ok: false,
                    code: 'RATE_LIMITED',
                    error: message,
                });
                return;
            }

            const matchId = extractMatchId(rawMatchId);
            if (!matchId) {
                const message = 'El identificador del match es inválido.';
                socket.emit('chat_error', { code: 'INVALID_PAYLOAD', message });
                safeAck<{ matchId: string }>(ack, {
                    ok: false,
                    code: 'INVALID_PAYLOAD',
                    error: message,
                });
                return;
            }

            const opVersion = (socket.roomOpVersion ?? 0) + 1;
            socket.roomOpVersion = opVersion;

            try {
                const match = await matchRepo.findById(matchId);

                if (
                    !socket.connected ||
                    socket.roomOpVersion !== opVersion ||
                    !enforceActiveToken<{ matchId: string }>(socket, ack)
                ) {
                    safeAck<{ matchId: string }>(ack, {
                        ok: false,
                        code: 'STALE_OPERATION',
                        error: 'La solicitud de ingreso a la sala quedó obsoleta.',
                    });
                    return;
                }

                if (!match) {
                    const message = 'El Match no existe.';
                    socket.emit('chat_error', { code: 'NOT_FOUND', message });
                    safeAck<{ matchId: string }>(ack, {
                        ok: false,
                        code: 'NOT_FOUND',
                        error: message,
                    });
                    return;
                }

                const isParticipant =
                    match.user1Id === authenticatedUserId ||
                    match.user2Id === authenticatedUserId;

                if (!isParticipant) {
                    const message = 'No tienes permiso para unirte a esta sala.';
                    socket.emit('chat_error', { code: 'FORBIDDEN', message });
                    safeAck<{ matchId: string }>(ack, {
                        ok: false,
                        code: 'FORBIDDEN',
                        error: message,
                    });
                    return;
                }

                if (socket.activeMatchId && socket.activeMatchId !== matchId) {
                    await socket.leave(socket.activeMatchId);
                }

                if (!socket.connected || socket.roomOpVersion !== opVersion) {
                    safeAck<{ matchId: string }>(ack, {
                        ok: false,
                        code: 'STALE_OPERATION',
                        error: 'La solicitud de ingreso a la sala quedó obsoleta.',
                    });
                    return;
                }

                await socket.join(matchId);
                socket.activeMatchId = matchId;
                socket.emit('joined_room', { matchId });
                safeAck<{ matchId: string }>(ack, { ok: true, data: { matchId } });
            } catch {
                const message = 'Error al unirse a la sala.';
                socket.emit('chat_error', { code: 'SEND_FAILED', message });
                safeAck<{ matchId: string }>(ack, {
                    ok: false,
                    code: 'SEND_FAILED',
                    error: message,
                });
            }
        });

        // Abandonar una sala privada al cambiar de conversación
        socket.on('leave_match_room', async (rawMatchId: unknown, ack?: unknown) => {
            const matchId = extractMatchId(rawMatchId);
            if (!matchId) {
                const message = 'El identificador del match es inválido.';
                socket.emit('chat_error', { code: 'INVALID_PAYLOAD', message });
                safeAck<{ matchId: string }>(ack, {
                    ok: false,
                    code: 'INVALID_PAYLOAD',
                    error: message,
                });
                return;
            }

            socket.roomOpVersion = (socket.roomOpVersion ?? 0) + 1;
            await socket.leave(matchId);
            if (socket.activeMatchId === matchId) {
                socket.activeMatchId = null;
            }
            safeAck<{ matchId: string }>(ack, { ok: true, data: { matchId } });
        });

        // Enviar mensaje, guardar en PostgreSQL y emitir a la sala
        socket.on('send_message', async (rawPayload: unknown, ack?: unknown) => {
            if (!enforceActiveToken<ChatMessageEntity>(socket, ack)) {
                return;
            }

            const authenticatedUserId = socket.userId as string;

            if (!isRecord(rawPayload)) {
                const message = 'El formato del mensaje es inválido.';
                socket.emit('chat_error', { code: 'INVALID_PAYLOAD', message });
                safeAck<ChatMessageEntity>(ack, {
                    ok: false,
                    code: 'INVALID_PAYLOAD',
                    error: message,
                });
                return;
            }

            const matchId = extractMatchId(rawPayload['matchId']);
            const rawContent = rawPayload['content'];

            if (!matchId || typeof rawContent !== 'string') {
                const message = 'Los campos matchId y content son obligatorios.';
                socket.emit('chat_error', { code: 'INVALID_PAYLOAD', message });
                safeAck<ChatMessageEntity>(ack, {
                    ok: false,
                    code: 'INVALID_PAYLOAD',
                    error: message,
                });
                return;
            }

            const trimmedContent = rawContent.trim();
            if (trimmedContent.length === 0) {
                const message = 'El contenido del mensaje no puede estar vacío.';
                socket.emit('chat_error', { code: 'INVALID_PAYLOAD', message });
                safeAck<ChatMessageEntity>(ack, {
                    ok: false,
                    code: 'INVALID_PAYLOAD',
                    error: message,
                });
                return;
            }

            if (trimmedContent.length > MAX_MESSAGE_LENGTH) {
                const message = 'El mensaje excede el límite máximo de 1000 caracteres.';
                socket.emit('chat_error', { code: 'INVALID_PAYLOAD', message });
                safeAck<ChatMessageEntity>(ack, {
                    ok: false,
                    code: 'INVALID_PAYLOAD',
                    error: message,
                });
                return;
            }

            if (!messageRateLimiter.consume(authenticatedUserId)) {
                const message = 'Has enviado demasiados mensajes en el último minuto. Espera un momento.';
                socket.emit('chat_error', { code: 'RATE_LIMITED', message });
                safeAck<ChatMessageEntity>(ack, {
                    ok: false,
                    code: 'RATE_LIMITED',
                    error: message,
                });
                return;
            }

            try {
                const savedMessage = await sendChatMessageUseCase.execute({
                    matchId,
                    senderId: authenticatedUserId,
                    content: trimmedContent,
                });

                io.to(matchId).emit('receive_message', savedMessage);
                safeAck<ChatMessageEntity>(ack, { ok: true, data: savedMessage });
            } catch (error: unknown) {
                const message = sanitizeHttpErrorMessage(
                    error,
                    'No se pudo enviar el mensaje.'
                );
                const code: SocketErrorCode = message.includes('permiso')
                    ? 'FORBIDDEN'
                    : message.includes('no existe')
                      ? 'NOT_FOUND'
                      : 'SEND_FAILED';

                socket.emit('chat_error', { code, message });
                safeAck<ChatMessageEntity>(ack, { ok: false, code, error: message });
            }
        });

        socket.on('disconnect', () => {
            if (expirationTimer !== undefined) {
                clearTimeout(expirationTimer);
            }
            socket.roomOpVersion = (socket.roomOpVersion ?? 0) + 1;
            socket.activeMatchId = null;
        });
    });

    return io;
};
