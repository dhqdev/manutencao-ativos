import { ESTADO_FERRAMENTA, codigoFerramenta, dataBR, hoje, numero } from "@/lib/format";
import type { EstadoFerramenta, Ferramenta } from "@/lib/types";

// Regras, contas e textos do inventário de ferramentas, sem o jsPDF: a tela
// importa daqui e só baixa a biblioteca de PDF quando a pessoa pede o documento.

export const TITULO_INVENTARIO = "INVENTÁRIO DE FERRAMENTAS – OFICINA";

export const ESTADOS_FERRAMENTA = Object.keys(ESTADO_FERRAMENTA) as EstadoFerramenta[];

/**
 * Tamanho máximo de cada texto. O documento não corta nada, então a maior
 * ferramenta possível ainda precisa caber inteira numa página.
 */
export const LIMITE_TEXTO = {
  nome: 120,
  patrimonio: 40,
  marca_modelo: 120,
  localizacao: 120,
  observacoes: 500,
  responsavel: 80,
  observacoes_documento: 1000,
} as const;

/* ---------------------------------------------------------------- lista -- */

/** Sem acento e em minúsculas: "armario" acha "Armário". */
const simplificar = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();

export type FiltroFerramentas = { busca: string; estado: EstadoFerramenta | ""; local: string };

/** Cada palavra da busca precisa aparecer em algum campo: "chave 13" acha "Chave combinada 13 mm". */
export function filtrarFerramentas<T extends Ferramenta>(lista: T[], { busca, estado, local }: FiltroFerramentas): T[] {
  const palavras = simplificar(busca).split(/\s+/).filter(Boolean);
  return lista.filter((f) => {
    if (estado && f.estado !== estado) return false;
    if (local && f.localizacao !== local) return false;
    if (!palavras.length) return true;
    const texto = simplificar(
      [codigoFerramenta(f.codigo), f.nome, f.patrimonio, f.marca_modelo, f.localizacao, f.observacoes]
        .filter(Boolean)
        .join(" "),
    );
    return palavras.every((p) => texto.includes(p));
  });
}

export type OrdemFerramentas = "codigo" | "nome" | "patrimonio" | "quantidade" | "estado" | "localizacao";

// `numeric`: "Chave 8 mm" vem antes de "Chave 10 mm".
const comparar = new Intl.Collator("pt-BR", { numeric: true, sensitivity: "base" }).compare;

export function ordenarFerramentas<T extends Ferramenta>(lista: T[], campo: OrdemFerramentas, desc = false): T[] {
  const sentido = desc ? -1 : 1;
  return [...lista].sort((a, b) => {
    // Quem não tem o campo preenchido vai para o fim nos dois sentidos.
    if (campo === "patrimonio" || campo === "localizacao") {
      if (!a[campo] || !b[campo]) return a[campo] ? -1 : b[campo] ? 1 : a.codigo - b.codigo;
    }
    const d =
      campo === "codigo" || campo === "quantidade"
        ? a[campo] - b[campo]
        : campo === "estado"
          ? ESTADOS_FERRAMENTA.indexOf(a.estado) - ESTADOS_FERRAMENTA.indexOf(b.estado)
          : comparar(a[campo] ?? "", b[campo] ?? "");
    return d * sentido || a.codigo - b.codigo;
  });
}

/** Valores já usados num campo, para sugerir no cadastro e montar o filtro. */
export function valoresUsados(lista: Ferramenta[], campo: "localizacao" | "marca_modelo"): string[] {
  return [...new Set(lista.map((f) => f[campo]).filter((v): v is string => Boolean(v)))].sort(comparar);
}

export type TotaisFerramentas = { itens: number; unidades: number; porEstado: Record<EstadoFerramenta, number> };

/** Itens são os registros; unidades somam a quantidade de cada um. */
export function totaisFerramentas(lista: Pick<Ferramenta, "quantidade" | "estado">[]): TotaisFerramentas {
  const porEstado: Record<EstadoFerramenta, number> = { novo: 0, bom: 0, regular: 0, ruim: 0, inservivel: 0 };
  let unidades = 0;
  for (const f of lista) {
    porEstado[f.estado] += 1;
    unidades += Number(f.quantidade);
  }
  return { itens: lista.length, unidades, porEstado };
}

/** O que ajuda a reconhecer e achar a ferramenta, numa linha só (tela e documento). */
export function detalhesFerramenta(f: Pick<Ferramenta, "marca_modelo" | "patrimonio" | "localizacao">): string {
  return [
    f.marca_modelo,
    f.patrimonio && `Patrimônio ${f.patrimonio}`,
    f.localizacao && `Local: ${f.localizacao}`,
  ]
    .filter(Boolean)
    .join(" · ");
}

/* ------------------------------------------------------------ documento -- */

export type DadosInventario = {
  empresa: { nome: string; cnpj: string | null; telefone: string | null; endereco: string | null };
  /** Impresso no cabeçalho; vazio deixa o quadro em branco para preencher à mão. */
  responsavel: string | null;
  /** Digitadas na hora de gerar; o documento sempre tem linhas em branco além delas. */
  observacoes?: string | null;
  /** Instante em que o servidor leu a lista: a data de emissão do documento. */
  emitidoEm: string;
  ferramentas: Ferramenta[];
};

const contar = (n: number, um: string, varios: string) => `${numero(n)} ${n === 1 ? um : varios}`;

export const textoItens = (n: number) => contar(n, "item", "itens");
export const textoUnidades = (n: number) => contar(n, "unidade", "unidades");

export function textoDeclaracao(d: Pick<DadosInventario, "emitidoEm" | "ferramentas">): string {
  const { itens, unidades } = totaisFerramentas(d.ferramentas);
  return (
    `Declaro, para os devidos fins, que realizei a conferência dos itens relacionados neste inventário, ` +
    `emitido em ${dataBR(d.emitidoEm)}, no total de ${textoItens(itens)} (${textoUnidades(unidades)}), e que as ` +
    `quantidades e os estados de conservação indicados correspondem às ferramentas existentes na oficina, ` +
    `ressalvado o que estiver anotado no campo de observações.`
  );
}

export function nomeArquivoInventario(d: Pick<DadosInventario, "empresa" | "emitidoEm">): string {
  const empresa = simplificar(d.empresa.nome)
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  return `inventario-ferramentas-${empresa || "empresa"}-${hoje(new Date(d.emitidoEm))}.pdf`;
}

/* ------------------------------------------------------- texto para PDF -- */

// As fontes que todo leitor de PDF já tem só conhecem o Windows-1252. Fora
// dele o jsPDF imprime lixo no lugar do texto inteiro, sem avisar.
const EXTRAS_1252 = "€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ";
const cabeNaFonte = (c: string) =>
  c === "\n" || (c >= " " && c <= "~") || (c >= "\u00a0" && c <= "\u00ff") || EXTRAS_1252.includes(c);

const TROCAS: Record<string, string> = {
  "\t": " ",
  "\u00ad": "", // hífen invisível de texto colado do Word: sairia impresso
  "″": '"',
  "′": "'",
  "−": "-",
  "‐": "-",
  "‑": "-",
  "―": "—",
  "→": "->",
  "≤": "<=",
  "≥": ">=",
  "≠": "<>",
  "≈": "~",
  "⌀": "Ø",
  "∅": "Ø",
  Ω: "ohm",
  μ: "µ",
};

/**
 * Texto digitado pelo usuário pronto para a fonte do PDF. Os teclados de
 * celular oferecem ⅜, ⅝ e ″, que são justamente as medidas de ferramenta:
 * viram 3/8, 5/8 e ". Emoji some; letra de outro alfabeto vira "?".
 */
export function textoPdf(texto: string): string {
  const s = texto
    .normalize("NFC")
    .replace(/\r\n?/g, "\n")
    // 1⅜ é "1 3/8"; sem o espaço viraria "13/8", outra medida.
    .replace(/(\d)(?=[\u2150-\u215e])/g, "$1 ");

  let saida = "";
  for (const c of s) {
    if (c in TROCAS) saida += TROCAS[c];
    else if (cabeNaFonte(c)) saida += c;
    else {
      const simples = c
        .normalize("NFKD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/\u2044/g, "/");
      if (simples && [...simples].every(cabeNaFonte)) saida += simples;
      else if (!/[\p{C}\p{M}\p{S}\p{Z}]/u.test(c)) saida += "?";
    }
  }
  return saida;
}
