// src/infrastructure/services/jwt-token.service.ts
import jwt from 'jsonwebtoken';
import {
    type ITokenService,
    type TokenPayload,
} from '../../application/ports/token-service.interface.js';
import { getJwtConfig } from '../http/config/env.config.js';

const ALLOWED_JWT_ALGORITHM = 'HS256' as const;

export class JwtTokenService implements ITokenService {
    private readonly secretKey: string;
    private readonly expiresIn: ReturnType<typeof getJwtConfig>['expiresIn'];

    constructor() {
        const config = getJwtConfig();
        this.secretKey = config.secretKey;
        this.expiresIn = config.expiresIn;
    }

    public generateToken(payload: TokenPayload): string {
        return jwt.sign(payload, this.secretKey, {
            algorithm: ALLOWED_JWT_ALGORITHM,
            expiresIn: this.expiresIn,
        });
    }

    public verifyToken(token: string): TokenPayload {
        const verified = jwt.verify(token, this.secretKey, {
            algorithms: [ALLOWED_JWT_ALGORITHM],
        });

        if (typeof verified !== 'object' || verified === null) {
            throw new Error('Token inválido.');
        }

        return verified as TokenPayload;
    }
}
