import type { DetalheDeImpressao, FaceDeImpressao } from "./print/lote";
import { chaveDoNome, type MetaDeImpressao, type Traducao } from "./traducao/tipos";
import type { CardPrint, CatalogEntry } from "./types";

/**
 * Acesso à API do Scryfall, sempre pelo servidor: assim o site manda o
 * User-Agent que o Scryfall pede, guarda as respostas em cache por 24 horas
 * (recomendação deles) e a busca não depende do navegador da cliente.
 *
 * Quando o catálogo local existir (fase da VPS), só este arquivo muda.
 */

const API = process.env.SCRYFALL_API_URL ?? "https://api.scryfall.com";
const UM_DIA = 60 * 60 * 24;

const HEADERS = {
  "User-Agent": "ProxyDoReis/0.1 (+https://github.com/Xaleh/atelie-proxies)",
  Accept: "application/json",
};

type ScryfallFace = {
  name?: string;
  oracle_id?: string;
  printed_name?: string;
  printed_type_line?: string;
  printed_text?: string;
  type_line?: string;
  oracle_text?: string;
  flavor_text?: string;
  mana_cost?: string;
  power?: string;
  image_uris?: { normal?: string; png?: string };
};

type ScryfallCard = ScryfallFace & {
  id: string;
  name: string;
  lang: string;
  set: string;
  set_name: string;
  collector_number: string;
  frame?: string;
  layout?: string;
  border_color?: string;
  full_art?: boolean;
  frame_effects?: string[];
  /** "lowres" quando o Scryfall só tem uma imagem de baixa qualidade desta impressão. */
  image_status?: string;
  card_faces?: ScryfallFace[];
  /** Cartas ligadas a esta: fichas que ela cria, a outra metade de um combo etc. */
  all_parts?: Array<{ id: string; component?: string; name?: string }>;
};

type ScryfallList = { data?: ScryfallCard[]; has_more?: boolean; total_cards?: number; not_found?: Array<{ name?: string }> };

/** As faces de uma carta: as de card_faces ou, sem elas, a própria carta. */
function facesDaCarta(card: ScryfallCard): ScryfallFace[] {
  return card.card_faces?.length ? card.card_faces : [card];
}

/** Dados da impressão em inglês que o renderizador da tradução usa. */
function metaDaImpressao(card: ScryfallCard): MetaDeImpressao {
  return {
    frame: card.frame ?? "",
    layout: card.layout ?? "",
    borda: card.border_color ?? "",
    fullArt: Boolean(card.full_art),
    tipo: card.type_line ?? "",
    efeitos: card.frame_effects ?? [],
    faces: facesDaCarta(card).map((f) => ({
      nome: f.name ?? card.name,
      tipo: f.type_line ?? card.type_line ?? "",
      texto: f.oracle_text ?? "",
      sabor: Boolean(f.flavor_text),
      mana: f.mana_cost ?? "",
      temPT: f.power != null,
    })),
  };
}

function toPrint(card: ScryfallCard): CardPrint | null {
  const face = card.card_faces?.[0];
  const oracleId = card.oracle_id ?? face?.oracle_id;
  const image = card.image_uris?.normal ?? face?.image_uris?.normal;
  if (!oracleId || !image) return null;
  return {
    id: card.id,
    oracleId,
    name: card.name,
    printedName: card.lang === "en" ? null : (card.printed_name ?? face?.printed_name ?? null),
    lang: card.lang,
    set: card.set,
    setName: card.set_name,
    collectorNumber: card.collector_number,
    image,
    meta: metaDaImpressao(card),
    ...(card.image_status === "lowres" ? { baixaResolucao: true } : {}),
  };
}

function pausa(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

type OpcoesDeBusca = { unique?: "cards" | "prints"; order?: string; dir?: "asc" | "desc" };

/** Busca na sintaxe do Scryfall. "Nenhum resultado" (404) vira lista vazia. */
async function search(q: string, opts: OpcoesDeBusca = {}): Promise<CardPrint[]> {
  return (await searchBruta(q, opts)).map(toPrint).filter((p): p is CardPrint => p !== null);
}

async function searchBruta(q: string, opts: OpcoesDeBusca = {}): Promise<ScryfallCard[]> {
  return (await paginaDaBusca(q, opts, 1)).cards;
}

const CARTAS_POR_PAGINA = 175;

/** Uma página da busca (até 175 cartas), se existem mais páginas depois dela e o total de cartas da busca. */
async function paginaDaBusca(
  q: string,
  opts: OpcoesDeBusca,
  pagina: number,
): Promise<{ cards: ScryfallCard[]; temMais: boolean; total: number }> {
  const params = new URLSearchParams({ q, unique: opts.unique ?? "cards", order: opts.order ?? "name" });
  if (opts.dir) params.set("dir", opts.dir);
  if (pagina > 1) params.set("page", String(pagina));
  const res = await fetch(`${API}/cards/search?${params}`, {
    headers: HEADERS,
    next: { revalidate: UM_DIA },
  });
  // 404 = nenhuma carta; 400 = o Scryfall não entendeu o texto digitado.
  if (res.status === 404 || res.status === 400) return { cards: [], temMais: false, total: 0 };
  if (!res.ok) throw new Error(`Scryfall respondeu ${res.status}`);
  const json = (await res.json()) as ScryfallList;
  const cards = json.data ?? [];
  return { cards, temMais: Boolean(json.has_more), total: json.total_cards ?? cards.length };
}

/**
 * Intervalo entre as páginas de uma mesma busca. O Scryfall aceita até 10
 * chamadas por segundo e bloqueia o servidor por uns minutos quando passa
 * disso (a busca de cartas do site inteiro para junto), então fica bem abaixo.
 */
const PAUSA_ENTRE_PAGINAS = 250;

/**
 * Todas as páginas de uma busca. A primeira diz quantas cartas existem; as
 * outras saem uma a cada 250 ms, sem esperar a anterior responder, para a
 * carta com mais de mil impressões não demorar (uma depois da outra, a
 * Floresta levava 15 s).
 */
async function searchCompleta(q: string, opts: OpcoesDeBusca, maxPaginas: number): Promise<CardPrint[]> {
  const primeira = await paginaDaBusca(q, opts, 1);
  const paginas = primeira.temMais ? Math.min(maxPaginas, Math.max(2, Math.ceil(primeira.total / CARTAS_POR_PAGINA))) : 1;
  const resto = await Promise.all(
    Array.from({ length: Math.max(0, paginas - 1) }, async (_, i) => {
      await pausa(PAUSA_ENTRE_PAGINAS * (i + 1));
      return (await paginaDaBusca(q, opts, i + 2)).cards;
    }),
  );
  return [...primeira.cards, ...resto.flat()].map(toPrint).filter((p): p is CardPrint => p !== null);
}

type Identificador = { name: string } | { oracle_id: string } | { id: string };

/** Até 75 cartas por chamada do Scryfall; devolve os objetos como vieram. */
async function collectionBruta(
  identifiers: Identificador[],
): Promise<{ cards: ScryfallCard[]; notFound: string[] }> {
  const cards: ScryfallCard[] = [];
  const notFound: string[] = [];
  for (let i = 0; i < identifiers.length; i += 75) {
    if (i > 0) await pausa(100);
    const res = await fetch(`${API}/cards/collection`, {
      method: "POST",
      headers: { ...HEADERS, "Content-Type": "application/json" },
      body: JSON.stringify({ identifiers: identifiers.slice(i, i + 75) }),
      cache: "no-store",
    });
    if (!res.ok) throw new Error(`Scryfall respondeu ${res.status}`);
    const json = (await res.json()) as ScryfallList;
    cards.push(...(json.data ?? []));
    for (const nf of json.not_found ?? []) if (nf.name) notFound.push(nf.name);
  }
  return { cards, notFound };
}

/** Por nome ou por oracle_id, já reduzido ao que a loja usa. */
async function collection(
  identifiers: Identificador[],
): Promise<{ found: CardPrint[]; notFound: string[] }> {
  const { cards, notFound } = await collectionBruta(identifiers);
  return { found: cards.map(toPrint).filter((p): p is CardPrint => p !== null), notFound };
}

/**
 * Detalhes de impressões pelo id, para a produção: todas as faces, com a
 * imagem de tela e o PNG de impressão de cada uma.
 */
export async function detalhesDasImpressoes(ids: string[]): Promise<DetalheDeImpressao[]> {
  const unicos = [...new Set(ids)];
  const { cards } = await collectionBruta(unicos.map((id) => ({ id })));
  return cards.map(detalheDe);
}

/** Uma carta do Scryfall no formato da produção: todas as faces, com a imagem de tela e o PNG. */
function detalheDe(c: ScryfallCard): DetalheDeImpressao {
  const faces: FaceDeImpressao[] = [];
  if (c.image_uris?.normal && c.image_uris.png) {
    faces.push({ nome: c.printed_name ?? c.name, normal: c.image_uris.normal, png: c.image_uris.png });
  } else {
    for (const f of c.card_faces ?? []) {
      if (f.image_uris?.normal && f.image_uris.png) {
        faces.push({ nome: f.printed_name ?? f.name ?? c.name, normal: f.image_uris.normal, png: f.image_uris.png });
      }
    }
  }
  return {
    id: c.id,
    oracleId: c.oracle_id ?? c.card_faces?.[0]?.oracle_id,
    nome: c.name,
    lang: c.lang,
    set: c.set,
    collectorNumber: c.collector_number,
    faces,
    meta: metaDaImpressao(c),
  };
}

/** Ids das fichas (tokens) que a carta cria, como o Scryfall lista em `all_parts`. */
function fichasDe(c: ScryfallCard): string[] {
  return (c.all_parts ?? []).filter((p) => p.component === "token" && p.id !== c.id).map((p) => p.id);
}

/** O texto da carta fala em criar fichas (em inglês ou em português)? */
function falaDeFicha(c: ScryfallCard): boolean {
  return facesDaCarta(c).some((f) => /\b(tokens?|fichas?)\b/i.test(`${f.oracle_text ?? ""} ${f.printed_text ?? ""}`));
}

/**
 * Fichas que as cartas do lote criam, uma de cada, já no formato da produção.
 * `idiomas` diz em que idioma cada carta foi pedida: carta em português ganha
 * a ficha impressa em português quando ela existe; senão, a ficha em inglês.
 *
 * Impressões em português às vezes vêm sem a lista de fichas: nesse caso, se o
 * texto fala em ficha, vale a lista da versão em inglês (pelo oracle_id).
 */
export async function fichasDasCartas(ids: string[], idiomas: Record<string, string> = {}): Promise<DetalheDeImpressao[]> {
  return (await fichasEmBruto(ids, idiomas)).map(detalheDe).filter((d) => d.faces.length);
}

/** As mesmas fichas de `fichasDasCartas`, no formato das cartas da loja (para o montador). */
export async function fichasParaLoja(ids: string[], idiomas: Record<string, string> = {}): Promise<CardPrint[]> {
  return (await fichasEmBruto(ids, idiomas)).map(toPrint).filter((p): p is CardPrint => p !== null);
}

async function fichasEmBruto(ids: string[], idiomas: Record<string, string>): Promise<ScryfallCard[]> {
  const { cards } = await collectionBruta([...new Set(ids)].map((id) => ({ id })));
  const fichas = new Map<string, boolean>(); // id da ficha → pedida em português
  const semLista: ScryfallCard[] = [];
  for (const c of cards) {
    const lista = fichasDe(c);
    if (!lista.length && c.lang !== "en" && falaDeFicha(c)) semLista.push(c);
    for (const f of lista) fichas.set(f, Boolean(fichas.get(f)) || idiomas[c.id] === "pt" || c.lang === "pt");
  }
  const oracles = [...new Set(semLista.map((c) => c.oracle_id ?? c.card_faces?.[0]?.oracle_id).filter((o): o is string => Boolean(o)))];
  if (oracles.length) {
    const emIngles = await collectionBruta(oracles.map((oracle_id) => ({ oracle_id })));
    for (const c of emIngles.cards) for (const f of fichasDe(c)) fichas.set(f, true);
  }
  if (!fichas.size) return [];
  const { cards: emIngles } = await collectionBruta([...fichas.keys()].map((id) => ({ id })));
  // fichas pedidas em português: procura a mesma ficha impressa em português
  const querPt = emIngles.filter((f) => fichas.get(f.id) && f.oracle_id);
  const pt = new Map<string, ScryfallCard>();
  for (let i = 0; i < querPt.length; i += 20) {
    if (i > 0) await pausa(100);
    const grupo = querPt.slice(i, i + 20).map((f) => `oracleid:${f.oracle_id}`).join(" or ");
    const achadas = await searchBruta(`lang:pt include:extras (${grupo})`, { unique: "prints", order: "released", dir: "desc" }).catch(() => []);
    for (const f of achadas) if (f.oracle_id && !pt.has(f.oracle_id)) pt.set(f.oracle_id, f);
  }
  // uma ficha de cada tipo, mesmo que várias cartas criem a mesma
  const vistas = new Set<string>();
  const out: ScryfallCard[] = [];
  for (const f of emIngles) {
    const chave = f.oracle_id ?? f.id;
    if (vistas.has(chave)) continue;
    vistas.add(chave);
    out.push((fichas.get(f.id) && f.oracle_id && pt.get(f.oracle_id)) || f);
  }
  return out;
}

/**
 * Textos das impressões oficiais em português, por face, chaveados pelo nome
 * da face em inglês. Usa a impressão em português mais recente de cada carta.
 */
export async function textosOficiaisEmPortugues(oracleIds: string[]): Promise<Map<string, Omit<Traducao, "fonte">>> {
  const textos = new Map<string, Omit<Traducao, "fonte">>();
  const vistos = new Set<string>();
  const unicos = [...new Set(oracleIds)];
  for (let i = 0; i < unicos.length; i += 20) {
    if (i > 0) await pausa(100);
    const grupo = unicos.slice(i, i + 20).map((id) => `oracleid:${id}`).join(" or ");
    const cartas = await searchBruta(`lang:pt (${grupo})`, { unique: "cards", order: "released", dir: "desc" });
    for (const c of cartas) {
      const oracle = c.oracle_id ?? c.card_faces?.[0]?.oracle_id;
      if (!oracle || vistos.has(oracle)) continue;
      vistos.add(oracle);
      for (const f of facesDaCarta(c)) {
        const nomeEn = f.name ?? c.name;
        if (!f.printed_name || !nomeEn) continue;
        textos.set(chaveDoNome(nomeEn), {
          nome: f.printed_name,
          tipo: f.printed_type_line ?? "",
          texto: f.printed_text ?? "",
          sabor: "",
        });
      }
    }
  }
  return textos;
}

/** Para cada carta, a impressão em português mais recente, se existir. */
async function impressoesEmPortugues(oracleIds: string[], fichas = false): Promise<Map<string, CardPrint>> {
  const porOracle = new Map<string, CardPrint>();
  const unicos = [...new Set(oracleIds)];
  for (let i = 0; i < unicos.length; i += 20) {
    if (i > 0) await pausa(100);
    const grupo = unicos.slice(i, i + 20).map((id) => `oracleid:${id}`).join(" or ");
    const prints = await search(`lang:pt (${grupo})${fichas ? " include:extras" : ""}`, { unique: "cards", order: "released", dir: "desc" });
    for (const p of prints) if (!porOracle.has(p.oracleId)) porOracle.set(p.oracleId, p);
  }
  return porOracle;
}

function aspas(texto: string): string {
  return `"${texto.replace(/["\\]/g, " ").trim()}"`;
}

function comPortugues(ens: CardPrint[], pts: Map<string, CardPrint>): CatalogEntry[] {
  return ens.map((en) => ({ oracleId: en.oracleId, name: en.name, en, pt: pts.get(en.oracleId) ?? null }));
}

/** "t: tesouro" (ou "t:tesouro"): a busca é só de fichas (tokens). Devolve o nome, ou null. */
export function nomeDeFicha(termo: string): string | null {
  const m = termo.trim().match(/^t:\s*(.+)$/i);
  return m ? m[1].trim() : null;
}

/**
 * Fichas (tokens) pelo nome em inglês ou em português. O Scryfall esconde as
 * fichas da busca comum; aqui elas entram e as cartas comuns ficam de fora.
 * Fichas de mesmo nome com corpos diferentes (Soldado 1/1, Soldado 2/2…) vêm separadas.
 */
/**
 * O Scryfall quase não tem fichas impressas em português, então a busca pelo
 * nome em português não acha nada. Os nomes mais comuns são trocados pelo
 * nome em inglês antes de buscar.
 */
const FICHAS_EM_PORTUGUES: Record<string, string> = {
  tesouro: "Treasure", pista: "Clue", comida: "Food", sangue: "Blood", mapa: "Map",
  "pedra de poder": "Powerstone", soldado: "Soldier", zumbi: "Zombie", espirito: "Spirit", goblin: "Goblin",
  elfo: "Elf", "elfo guerreiro": "Elf Warrior", saprofita: "Saproling", anjo: "Angel", dragao: "Dragon",
  besta: "Beast", lobo: "Wolf", gato: "Cat", humano: "Human", "humano soldado": "Human Soldier",
  ave: "Bird", passaro: "Bird", inseto: "Insect", serpente: "Snake", cobra: "Snake", vampiro: "Vampire",
  demonio: "Demon", golem: "Golem", construto: "Construct", servo: "Servo", thopter: "Thopter",
  "toptero": "Thopter", planta: "Plant", elemental: "Elemental", ilusao: "Illusion", cavaleiro: "Knight",
  guerreiro: "Warrior", pirata: "Pirate", dinossauro: "Dinosaur", eldrazi: "Eldrazi", "eldrazi cria": "Eldrazi Spawn",
  "cria eldrazi": "Eldrazi Spawn", rato: "Rat", morcego: "Bat", urso: "Bear", hidra: "Hydra", esquilo: "Squirrel",
  emblema: "Emblem", monarca: "The Monarch", iniciativa: "The Initiative", energia: "Energy Reserve",
  veneno: "Poison Counter", experiencia: "Experience", ovelha: "Sheep", cervo: "Elk", alce: "Elk",
  germe: "Phyrexian Germ", "germe phyrexiano": "Phyrexian Germ", incubadora: "Incubator",
  fada: "Faerie", "fada ladina": "Faerie Rogue", ladino: "Rogue", clerigo: "Cleric", mago: "Wizard",
  orc: "Orc", "orc exercito": "Orc Army", exercito: "Orc Army", anel: "The Ring", "o anel": "The Ring",
};

function semAcento(t: string): string {
  return t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
}

export async function buscarFichas(termo: string, limite = 12): Promise<CatalogEntry[]> {
  termo = FICHAS_EM_PORTUGUES[semAcento(termo)] ?? termo;
  const nome = aspas(termo);
  const [emIngles, emPortugues] = await Promise.all([
    search(`t:token include:extras name:${nome}`, { unique: "cards", order: "released", dir: "desc" }),
    search(`lang:pt t:token include:extras name:${nome}`, { unique: "cards", order: "released", dir: "desc" }).catch(() => [] as CardPrint[]),
  ]);
  const ens = new Map<string, CardPrint>();
  for (const p of emIngles) if (p.lang === "en" && !ens.has(p.oracleId)) ens.set(p.oracleId, p);
  const soEmPt = [...new Set(emPortugues.map((p) => p.oracleId))].filter((id) => !ens.has(id));
  if (soEmPt.length) {
    const achadas = await search(`(${soEmPt.slice(0, limite).map((id) => `oracleid:${id}`).join(" or ")}) lang:en include:extras`, { unique: "cards" });
    for (const p of achadas) if (!ens.has(p.oracleId)) ens.set(p.oracleId, p);
  }
  // nome exato primeiro (Tesouro antes de "Tesouro Enterrado"…)
  const exato = (p: CardPrint) => Number(p.name.toLowerCase() === termo.trim().toLowerCase());
  const lista = [...ens.values()].sort((a, b) => exato(b) - exato(a)).slice(0, limite);
  const pts = new Map<string, CardPrint>();
  for (const p of emPortugues) if (!pts.has(p.oracleId)) pts.set(p.oracleId, p);
  const semPt = lista.filter((p) => !pts.has(p.oracleId)).map((p) => p.oracleId);
  if (semPt.length) for (const [id, p] of await impressoesEmPortugues(semPt, true)) pts.set(id, p);
  return comPortugues(lista, pts);
}

/** Busca por nome em inglês ou em português. Devolve até `limite` cartas. "t: nome" busca fichas. */
export async function buscarCartas(termo: string, limite = 12): Promise<CatalogEntry[]> {
  const ficha = nomeDeFicha(termo);
  if (ficha) return ficha.length >= 2 ? buscarFichas(ficha, limite) : [];
  const nome = aspas(termo);
  // A busca pelo nome em português é um extra: se ela falhar, a busca em
  // inglês continua valendo.
  const [emIngles, emPortugues] = await Promise.all([
    search(`name:${nome}`),
    search(`lang:pt name:${nome}`).catch((err) => {
      console.error("[scryfall] busca em português falhou:", err);
      return [] as CardPrint[];
    }),
  ]);

  const ens = new Map<string, CardPrint>();
  for (const p of emIngles) if (p.lang === "en" && !ens.has(p.oracleId)) ens.set(p.oracleId, p);

  // Cartas achadas só pelo nome em português ainda precisam da impressão em inglês.
  const soEmPt = [...new Set(emPortugues.map((p) => p.oracleId))].filter((id) => !ens.has(id));
  if (soEmPt.length) {
    const { found } = await collection(soEmPt.slice(0, limite).map((oracle_id) => ({ oracle_id })));
    for (const p of found) if (!ens.has(p.oracleId)) ens.set(p.oracleId, p);
  }

  // Quem bateu pelo nome em português aparece primeiro.
  const ordemPt = new Set(emPortugues.map((p) => p.oracleId));
  const lista = [...ens.values()]
    .sort((a, b) => Number(ordemPt.has(b.oracleId)) - Number(ordemPt.has(a.oracleId)))
    .slice(0, limite);

  const pts = new Map<string, CardPrint>();
  for (const p of emPortugues) if (!pts.has(p.oracleId)) pts.set(p.oracleId, p);
  const semPt = lista.filter((p) => !pts.has(p.oracleId)).map((p) => p.oracleId);
  if (semPt.length) for (const [id, p] of await impressoesEmPortugues(semPt)) pts.set(id, p);

  return comPortugues(lista, pts);
}

/** Resolve os nomes de uma lista de deck. */
export async function buscarPorNomes(
  nomes: string[],
): Promise<{ entries: CatalogEntry[]; notFound: string[] }> {
  // linhas "t: nome" são fichas (cobradas como carta, porque foi a cliente que pediu)
  const comuns = nomes.filter((n) => !nomeDeFicha(n));
  const { found, notFound } = comuns.length ? await collection(comuns.map((name) => ({ name }))) : { found: [], notFound: [] };
  const pts = await impressoesEmPortugues(found.map((p) => p.oracleId));
  const achadasComuns = comPortugues(found, pts);
  // o Scryfall devolve na ordem pedida, pulando as que não achou: refaz a ordem da lista
  const naoAchadas = new Set(notFound.map((n) => n.toLowerCase()));
  const entries: CatalogEntry[] = [];
  const faltam = [...notFound];
  let k = 0;
  for (const n of nomes) {
    const ficha = nomeDeFicha(n);
    if (!ficha) {
      if (!naoAchadas.has(n.toLowerCase()) && achadasComuns[k]) entries.push(achadasComuns[k++]);
      continue;
    }
    const [melhor] = ficha.length >= 2 ? await buscarFichas(ficha, 1).catch(() => []) : [];
    if (melhor) entries.push(melhor);
    else faltam.push(n);
  }
  return { entries, notFound: faltam };
}

/**
 * Páginas de artes buscadas no máximo: 175 por página, o bastante para os
 * terrenos básicos, que passam de mil impressões.
 */
const MAX_PAGINAS_DE_ARTES = 12;

/**
 * Todas as artes de uma carta, em inglês e em português, da mais nova para a
 * mais antiga. Busca todas as páginas, para o filtro por coleção da janela de
 * artes alcançar também as coleções antigas. `include:extras` traz também as
 * fichas (tokens), que o Scryfall esconde da busca comum.
 */
export async function buscarImpressoes(oracleId: string): Promise<CardPrint[]> {
  return searchCompleta(`oracleid:${oracleId} (lang:en or lang:pt) include:extras`, { unique: "prints", order: "released", dir: "desc" }, MAX_PAGINAS_DE_ARTES);
}

export const HOSTS_DE_IMAGEM = ["cards.scryfall.io"];
