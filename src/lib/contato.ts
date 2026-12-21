/** O e-mail sem espaços em volta; null se não tiver cara de e-mail ("@usuario" não serve). */
export function emailValido(texto: string | null | undefined): string | null {
  const s = String(texto ?? "").trim();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s) ? s : null;
}

/** Só os números do telefone, com DDD (10 ou 11 dígitos, sem o 55 do país); null se não for um. */
export function telefoneValido(texto: string | null | undefined): string | null {
  const s = String(texto ?? "").replace(/\D/g, "").replace(/^0+/, "");
  const local = s.length > 11 && s.startsWith("55") ? s.slice(2) : s;
  return local.length === 10 || local.length === 11 ? local : null;
}
