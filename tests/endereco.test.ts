import { describe, expect, it } from "vitest";
import { ENDERECO_INICIAL, comecarBusca, digitar, receberDoCep } from "@/lib/endereco";

const se = { rua: "Praça da Sé", bairro: "Sé", cidade: "São Paulo", uf: "SP" };
// CEP único de cidade pequena: vem sem rua nem bairro
const semRua = { rua: "", bairro: "", cidade: "Tiradentes", uf: "MG" };
const comSe = receberDoCep(comecarBusca(ENDERECO_INICIAL), se);

describe("endereço pelo CEP", () => {
  it("trocar para um CEP sem rua não deixa a rua do anterior", () => {
    expect(comSe.valores).toEqual(se);
    expect(receberDoCep(comecarBusca(comSe), semRua).valores).toEqual(semRua);
  });
  it("busca que falha também não deixa o endereço do CEP anterior", () => {
    expect(comecarBusca(comSe).valores).toEqual({ rua: "", bairro: "", cidade: "", uf: "" });
  });
  it("mantém o que a cliente digitou", () => {
    // num CEP sem rua, a rua digitada sobrevive a outro CEP sem rua
    const digitado = digitar(receberDoCep(comecarBusca(ENDERECO_INICIAL), semRua), "rua", "Rua Direita");
    expect(receberDoCep(comecarBusca(digitado), semRua).valores.rua).toBe("Rua Direita");
    // digitada enquanto a busca corria, ganha da que veio do CEP
    expect(receberDoCep(digitar(comecarBusca(ENDERECO_INICIAL), "rua", "Rua Direita"), se).valores).toEqual({ ...se, rua: "Rua Direita" });
  });
});
