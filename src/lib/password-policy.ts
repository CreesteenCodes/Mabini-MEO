// Special characters are printable ASCII punctuation, not whitespace or letters.
export const passwordRequirements = 'Password must be between 8 and 64 characters and include at least one special character (such as !, @, #, or $).';

export function validateUserPassword(password: string): string | null {
  if (password.length < 8 || password.length > 64) return 'Password must be between 8 and 64 characters.';
  if (!/[!@#$%^&*()_+\-=\[\]{};':"\\|,.<>/?`~]/.test(password)) return 'Password must include at least one special character (such as !, @, #, or $).';
  return null;
}
