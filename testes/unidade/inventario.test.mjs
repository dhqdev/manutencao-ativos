import { test } from "node:test";
import assert from "node:assert/strict";
import { csvFerramentas } from "../../lib/exportar.ts";
import { codigoFerramenta } from "../../lib/format.ts";
import {
  LIMITE_TEXTO,
  TITULO_INVENTARIO,
  detalhesFerramenta,
  filtrarFerramentas,
  nomeArquivoInventario,
  ordenarFerramentas,
  textoDeclaracao,
  textoPdf,
  totaisFerramentas,
  valoresUsados,
} from "../../lib/inventario-dados.ts";
import { gerarInventarioPDF } from "../../lib/inventario-pdf.ts";

const ferramenta = (codigo, dados = {}) => ({
  id: `id-${codigo}`,
  org_id: "org",
  codigo,
  nome: `Ferramenta ${codigo}`,
  patrimonio: null,
  quantidade: 1,
  marca_modelo: null,
  estado: "bom",
  localizacao: null,
  observacoes: null,
  created_at: "2026-12-01T12:00:00Z",
  ...dados,
});

const LISTA = [
  ferramenta(1, { nome: "Chave combinada 13 mm", marca_modelo: "Gedore 1B", patrimonio: "OF-10", localizacao: "Armário 2", quantidade: 2 }),
  ferramenta(2, { nome: "Chave combinada 8 mm", patrimonio: "OF-9", localizacao: "Painel" }),
  ferramenta(3, { nome: "Macaco hidráulico", estado: "ruim", observacoes: "Vazando óleo" }),
  ferramenta(4, { nome: "Alicate", estado: "novo", localizacao: "Armário 2", quantidade: 6 }),
];
const codigos = (lista) => lista.map((f) => f.codigo);
const filtrar = (filtro) => codigos(filtrarFerramentas(LISTA, { busca: "", estado: "", local: "", ...filtro }));

test("busca ignora acento e maiúscula, e todas as palavras precisam aparecer", () => {
  assert.deepEqual(filtrar({ busca: "HIDRAULICO" }), [3]);
  assert.deepEqual(filtrar({ busca: "chave 13" }), [1]);
  assert.deepEqual(filtrar({ busca: "of-9" }), [2]);
  assert.deepEqual(filtrar({ busca: "0004" }), [4]);
  assert.deepEqual(filtrar({ busca: "oleo" }), [3], "procura também nas observações");
  assert.deepEqual(filtrar({ busca: "   " }), [1, 2, 3, 4]);
});

test("filtros de estado e local se somam à busca", () => {
  assert.deepEqual(filtrar({ local: "Armário 2" }), [1, 4]);
  assert.deepEqual(filtrar({ local: "Armário 2", estado: "novo" }), [4]);
  assert.deepEqual(filtrar({ busca: "chave", estado: "ruim" }), []);
});

test("ordem entende números e deixa por último quem não tem o campo", () => {
  assert.deepEqual(codigos(ordenarFerramentas(LISTA, "nome")), [4, 2, 1, 3], "8 mm antes de 13 mm");
  assert.deepEqual(codigos(ordenarFerramentas(LISTA, "patrimonio")), [2, 1, 3, 4]);
  assert.deepEqual(codigos(ordenarFerramentas(LISTA, "patrimonio", true)), [1, 2, 3, 4]);
  assert.deepEqual(codigos(ordenarFerramentas(LISTA, "quantidade", true)), [4, 1, 2, 3]);
  assert.deepEqual(codigos(ordenarFerramentas(LISTA, "estado")), [4, 1, 2, 3], "do melhor para o pior");
  assert.deepEqual(codigos(LISTA), [1, 2, 3, 4], "não mexe na lista original");
});

test("totais separam itens de unidades", () => {
  const t = totaisFerramentas(LISTA);
  assert.equal(t.itens, 4);
  assert.equal(t.unidades, 10);
  assert.deepEqual(t.porEstado, { novo: 1, bom: 2, regular: 0, ruim: 1, inservivel: 0 });
  assert.deepEqual(valoresUsados(LISTA, "localizacao"), ["Armário 2", "Painel"]);
});

test("código tem 4 dígitos, sem cortar os maiores", () => {
  assert.equal(codigoFerramenta(7), "0007");
  assert.equal(codigoFerramenta(12345), "12345");
});

test("detalhes mostram só o que foi preenchido", () => {
  assert.equal(detalhesFerramenta(LISTA[0]), "Gedore 1B · Patrimônio OF-10 · Local: Armário 2");
  assert.equal(detalhesFerramenta(LISTA[2]), "");
});

test("planilha traz código e estado como na tela", () => {
  const [cabecalho, primeira, , terceira] = csvFerramentas(LISTA).split("\r\n");
  assert.match(cabecalho, /Código;Ferramenta;Patrimônio;Marca \/ modelo;Quantidade;Estado de conservação;Localização;Observações$/);
  assert.equal(primeira, "0001;Chave combinada 13 mm;OF-10;Gedore 1B;2;Bom;Armário 2;");
  assert.equal(terceira, "0003;Macaco hidráulico;;;1;Ruim;;Vazando óleo");
});

/* ------------------------------------------------------------ documento -- */

// 24/12 às 01h em UTC ainda é 23/12 em Brasília.
const EMITIDO = "2026-12-24T01:00:00Z";
const EMPRESA = { nome: "Oficina São João Ltda.", cnpj: "12.345.678/0001-90", telefone: null, endereco: "Rua A, 10" };
const dados = (ferramentas, resto = {}) => ({
  empresa: EMPRESA,
  responsavel: "Maria de Souza",
  observacoes: null,
  emitidoEm: EMITIDO,
  ferramentas,
  ...resto,
});

test("declaração cita data e totais, no singular e no plural", () => {
  assert.match(textoDeclaracao(dados(LISTA)), /emitido em 23\/12\/2026, no total de 4 itens \(10 unidades\)/);
  assert.match(textoDeclaracao(dados([ferramenta(1)])), /no total de 1 item \(1 unidade\)/);
});

test("nome do arquivo não tem acento nem espaço e usa o dia de Brasília", () => {
  assert.equal(nomeArquivoInventario(dados([])), "inventario-ferramentas-oficina-sao-joao-ltda-2026-12-23.pdf");
  assert.match(nomeArquivoInventario(dados([], { empresa: { ...EMPRESA, nome: "★" } })), /^inventario-ferramentas-empresa-/);
});

test("texto do PDF: medidas viram caracteres que a fonte tem", () => {
  assert.equal(textoPdf("Chave 1⅜″ e ⅝″"), 'Chave 1 3/8" e 5/8"');
  assert.equal(textoPdf("Torquímetro ½″ – 40 N·m"), 'Torquímetro ½" – 40 N·m', "½ existe na fonte");
  assert.equal(textoPdf("10 Ω ≥ 5 ⌀"), "10 ohm >= 5 Ø");
  assert.equal(textoPdf("Pec\u0327a"), "Peça", "acento separado (colado do Mac) é unido");
  assert.equal(textoPdf("Reparo 🔧ok"), "Reparo ok");
  assert.equal(textoPdf("a\r\nb"), "a\nb");
});

/** Textos de cada página, na ordem em que foram desenhados. */
const paginas = (doc) =>
  doc.internal.pages
    .slice(1) // o jsPDF conta as páginas a partir de 1
    .map((comandos) =>
      [...comandos.join("\n").matchAll(/\(((?:\\.|[^\\)])*)\) Tj/g)].map(([, t]) => t.replace(/\\([()\\])/g, "$1")),
    );
// O título leva o travessão curto, que no Windows-1252 é o byte 0x96.
const TITULO = TITULO_INVENTARIO.replace("–", "\u0096");

test("documento tem empresa, título, emissão, responsável, tabela e os campos em branco", () => {
  const doc = gerarInventarioPDF(dados(LISTA));
  const { width, height } = doc.internal.pageSize;
  assert.deepEqual([Math.round(width), Math.round(height)], [210, 297], "A4 em pé");

  const [folha, ...outras] = paginas(doc);
  assert.equal(outras.length, 0);
  for (const t of [
    "Oficina São João Ltda.",
    "CNPJ 12.345.678/0001-90",
    "Rua A, 10",
    TITULO,
    "23/12/2026",
    "Maria de Souza",
    "Código",
    "Descrição da ferramenta",
    "Quantidade",
    "Estado de conservação",
    "Total: 4 itens",
    "Observações",
    "Declaração de conferência",
    "Nome do responsável:",
    "Data da conferência:",
    "Assinatura do responsável:",
    "Página 1 de 1",
  ]) {
    assert.ok(folha.includes(t), `faltou "${t}"`);
  }
  // O campo do fecho é para escrever à mão: o nome sai só no quadro do topo.
  assert.equal(folha.filter((t) => t.includes("Maria de Souza")).length, 1);
});

test("inventário grande sai completo, com o cabeçalho repetido e o fecho numa folha só", () => {
  // De 1 a 60 itens o fecho cai em todas as alturas possíveis da folha.
  for (const total of [...Array.from({ length: 60 }, (_, i) => i + 1), 400]) {
    const lista = Array.from({ length: total }, (_, i) => ferramenta(i + 1, { observacoes: i % 3 ? null : "Revisar" }));
    const folhas = paginas(gerarInventarioPDF(dados(lista)));

    const naTabela = folhas.flat().filter((t) => /^\d{4}$/.test(t));
    assert.deepEqual(naTabela, lista.map((f) => codigoFerramenta(f.codigo)), `${total} itens`);

    for (const folha of folhas.filter((f) => f.some((t) => /^\d{4}$/.test(t)))) {
      assert.ok(folha.includes("Descrição da ferramenta"), `${total} itens: folha sem o cabeçalho da tabela`);
    }
    const fecho = ["Observações", "Declaração de conferência", "Nome do responsável:", "Data da conferência:", "Assinatura do responsável:"];
    const ultima = folhas.at(-1);
    assert.ok(fecho.every((t) => ultima.includes(t)), `${total} itens: o fecho se dividiu`);
    assert.ok(ultima.includes(`Página ${folhas.length} de ${folhas.length}`));
  }
});

test("textos no tamanho máximo não derrubam o documento nem somem", () => {
  const cheia = ferramenta(1, {
    nome: "N".repeat(LIMITE_TEXTO.nome),
    patrimonio: "P".repeat(LIMITE_TEXTO.patrimonio),
    marca_modelo: "W".repeat(LIMITE_TEXTO.marca_modelo),
    localizacao: "L".repeat(LIMITE_TEXTO.localizacao),
    observacoes: "O".repeat(LIMITE_TEXTO.observacoes),
  });
  const observacoes = "linha\n".repeat(Math.floor(LIMITE_TEXTO.observacoes_documento / 6));
  const texto = paginas(gerarInventarioPDF(dados([cheia, cheia], { observacoes }))).flat();
  const contar = (letra) => texto.filter((t) => !t.includes("Oficina")).join("").split(letra).length - 1;
  assert.equal(contar("W"), 2 * LIMITE_TEXTO.marca_modelo);
  assert.ok(contar("N") >= 2 * LIMITE_TEXTO.nome);
  assert.equal(texto.join(" ").match(/linha/g).length, Math.floor(LIMITE_TEXTO.observacoes_documento / 6));
});
