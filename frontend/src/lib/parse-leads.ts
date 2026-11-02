const EMAIL_PATTERN = /[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)+/g;

export function extractEmails(content: string): string[] {
  const matches = content.match(EMAIL_PATTERN) ?? [];
  return [...new Set(matches.map((email) => email.trim().toLowerCase()))];
}

export function isValidEmail(value: string): boolean {
  const validationPattern = new RegExp(`^${EMAIL_PATTERN.source}$`);
  return validationPattern.test(value);
}
