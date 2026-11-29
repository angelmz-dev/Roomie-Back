// src/infrastructure/http/utils/image-signature.util.ts

export type SupportedImageFormat = 'jpeg' | 'png' | 'webp';

export interface ImageValidationResult {
    valid: boolean;
    format?: SupportedImageFormat;
    error?: string;
}

function detectImageFormat(buffer: Buffer): SupportedImageFormat | null {
    // JPEG: FF D8 FF
    if (
        buffer.length >= 3 &&
        buffer[0] === 0xff &&
        buffer[1] === 0xd8 &&
        buffer[2] === 0xff
    ) {
        return 'jpeg';
    }

    // PNG: 89 50 4E 47 0D 0A 1A 0A
    if (
        buffer.length >= 8 &&
        buffer[0] === 0x89 &&
        buffer[1] === 0x50 &&
        buffer[2] === 0x4e &&
        buffer[3] === 0x47 &&
        buffer[4] === 0x0d &&
        buffer[5] === 0x0a &&
        buffer[6] === 0x1a &&
        buffer[7] === 0x0a
    ) {
        return 'png';
    }

    // WebP: "RIFF" (bytes 0..3) + "WEBP" (bytes 8..11)
    if (
        buffer.length >= 12 &&
        buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
        buffer.subarray(8, 12).toString('ascii') === 'WEBP'
    ) {
        return 'webp';
    }

    return null;
}

function mapMimeToFormat(mimeType: string): SupportedImageFormat | null {
    switch (mimeType.toLowerCase()) {
        case 'image/jpeg':
        case 'image/jpg':
            return 'jpeg';
        case 'image/png':
            return 'png';
        case 'image/webp':
            return 'webp';
        default:
            return null;
    }
}

/**
 * Validates file magic bytes against JPEG, PNG, or WebP signatures and ensures
 * consistency with the declared MIME type. Final decoding/sanitization is enforced by Cloudinary.
 */
export function validateImageSignature(
    buffer: Buffer,
    declaredMimeType: string
): ImageValidationResult {
    const expectedFormat = mapMimeToFormat(declaredMimeType);
    if (!expectedFormat) {
        return {
            valid: false,
            error: 'Formato de archivo no válido. Solo se permiten imágenes JPEG, PNG o WebP.',
        };
    }

    const detectedFormat = detectImageFormat(buffer);
    if (!detectedFormat) {
        return {
            valid: false,
            error: 'El archivo no corresponde a una imagen válida (JPEG, PNG o WebP).',
        };
    }

    if (detectedFormat !== expectedFormat) {
        return {
            valid: false,
            error: 'El contenido real del archivo no coincide con el formato de imagen declarado.',
        };
    }

    return { valid: true, format: detectedFormat };
}

