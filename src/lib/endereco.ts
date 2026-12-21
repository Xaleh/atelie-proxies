export type Endereco = { rua: string; bairro: string; cidade: string; uf: string };

/** O endereço na tela, o que veio do último CEP e o que a cliente digitou depois dele. */
export type EstadoDoEndereco = { valores: Endereco; doCep: Endereco; digitados: Array<keyof Endereco> };

const VAZIO: Endereco = { rua: "", bairro: "", cidade: "", uf: "" };
const CAMPOS = ["rua", "bairro", "cidade", "uf"] as const;

export const ENDERECO_INICIAL: EstadoDoEndereco = { valores: VAZIO, doCep: VAZIO, digitados: [] };

export function digitar(e: EstadoDoEndereco, campo: keyof Endereco, valor: string): EstadoDoEndereco {
  return { ...e, valores: { ...e.valores, [campo]: valor }, digitados: [...new Set([...e.digitados, campo])] };
}

/** CEP novo: tira o que tinha vindo do CEP anterior; o que a cliente digitou fica. */
export function comecarBusca(e: EstadoDoEndereco): EstadoDoEndereco {
  const valores = { ...e.valores };
  for (const c of CAMPOS) if (valores[c] === e.doCep[c]) valores[c] = "";
  return { valores, doCep: VAZIO, digitados: [] };
}

/** Põe o que o CEP trouxe, menos nos campos que a cliente digitou enquanto a busca corria. */
export function receberDoCep(e: EstadoDoEndereco, doCep: Endereco): EstadoDoEndereco {
  const valores = { ...e.valores };
  for (const c of CAMPOS) if (doCep[c] && !e.digitados.includes(c)) valores[c] = doCep[c];
  return { ...e, valores, doCep };
}
