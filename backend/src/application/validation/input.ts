import { AppError } from '../../domain/errors/app-error.js';

export function requireText(value: unknown, field: string, maxLength: number): string {
  if (typeof value !== 'string') {
    throw new AppError(`${field} must be text`, 400, 'INVALID_INPUT');
  }
  const normalized = value.trim();
  if (!normalized || normalized.length > maxLength) {
    throw new AppError(`${field} must contain between 1 and ${maxLength} characters`, 400, 'INVALID_INPUT');
  }
  return normalized;
}

export function requirePositiveInteger(value: unknown, field: string, max: number): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1 || value > max) {
    throw new AppError(`${field} must be an integer between 1 and ${max}`, 400, 'INVALID_INPUT');
  }
  return value;
}

export function requireEmail(value: unknown, field = 'email'): string {
  const email = requireText(value, field, 320).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new AppError(`${field} must be a valid email address`, 400, 'INVALID_INPUT');
  }
  return email;
}
