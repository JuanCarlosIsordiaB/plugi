export const PASSWORD_REQUIREMENTS = "Use 8–128 characters with uppercase and lowercase letters, a number, and a symbol.";

/** Mirrors validNewPassword in AuthView.swift; the API enforces the same rule. */
export function validNewPassword(password: string): boolean {
  return password.length >= 8 && password.length <= 128 && !password.includes("\0")
    && [/[a-z]/, /[A-Z]/, /[0-9]/, /[^a-zA-Z0-9\s]/].every((pattern) => pattern.test(password));
}

export function validAuthCode(value: string): boolean {
  return /^\d{6}$/.test(value);
}

export function validRecoveryToken(value: string): boolean {
  return /^[0-9a-f]{64}$/.test(value);
}
