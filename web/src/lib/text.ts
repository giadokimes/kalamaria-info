// Βοηθήματα κειμένου: κανονικοποίηση ελληνικών, γραμμών και HTML entities.
export function normGr(s: any): string {
  return String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
}
const G2L: Record<string, string> = { 'Α': 'A', 'Β': 'B', 'Ε': 'E', 'Ζ': 'Z', 'Η': 'H', 'Ι': 'I', 'Κ': 'K', 'Μ': 'M', 'Ν': 'N', 'Ο': 'O', 'Ρ': 'P', 'Τ': 'T', 'Υ': 'Y', 'Χ': 'X' };
export function normLine(s: any): string {
  const o = String(s || '').trim().split('').map((c) => G2L[c] || c).join('');
  return o.replace(/^0+(?=\d)/, '');
}
export function decodeEntities(s: any): string {
  const t = document.createElement('textarea');
  t.innerHTML = String(s == null ? '' : s);
  return t.value;
}
