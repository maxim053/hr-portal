export function normalizeCandidateEmail(value: string): string {
  return value.trim().toLowerCase();
}
export function normalizeCandidatePhone(value: string): string {
  return value.replace(/[^+\d]/g, '');
}
export function normalizeCandidateSkills(values: string[]): string[] {
  return values.map((value) => value.trim()).filter(Boolean);
}
