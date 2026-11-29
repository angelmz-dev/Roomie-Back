// src/infrastructure/repositories/prisma-user.repository.ts
import type { User as PrismaUser } from '@prisma/client';
import type { IUserRepository } from '../../domain/repositories/user.repository.interface.js';
import { UserEntity } from '../../domain/entities/user.entity.js';
import { prisma } from '../database/prisma.client.js';
import { isPrismaUniqueConstraintError } from '../http/utils/prisma-error.util.js';

export class PrismaUserRepository implements IUserRepository {
    public async create(user: UserEntity): Promise<UserEntity> {
        try {
            const createdPrismaUser = await prisma.user.create({
                data: {
                    id: user.id,
                    email: user.email,
                    fullName: user.fullName,
                    passwordHash: user.passwordHash,
                },
            });

            return this.mapToDomain(createdPrismaUser);
        } catch (error: unknown) {
            if (isPrismaUniqueConstraintError(error)) {
                throw new Error('El correo electrónico ya está registrado.');
            }
            throw error;
        }
    }

    public async findByEmail(email: string): Promise<UserEntity | null> {
        const prismaUser = await prisma.user.findUnique({
            where: { email },
        });

        if (!prismaUser) return null;
        return this.mapToDomain(prismaUser);
    }

    public async findById(id: string): Promise<UserEntity | null> {
        const prismaUser = await prisma.user.findUnique({
            where: { id },
        });

        if (!prismaUser) return null;
        return this.mapToDomain(prismaUser);
    }

    /**
     * Helper privado: Aísla el modelo autogenerado de Prisma de nuestro núcleo de negocio.
     * Transforma el objeto de base de datos en una instancia de UserEntity.
     */
    private mapToDomain(prismaUser: PrismaUser): UserEntity {
        return new UserEntity(
            prismaUser.id,
            prismaUser.email,
            prismaUser.fullName,
            prismaUser.passwordHash,
            prismaUser.createdAt,
            prismaUser.updatedAt
        );
    }
}
