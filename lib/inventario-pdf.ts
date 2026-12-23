import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import { ESTADO_FERRAMENTA, codigoFerramenta, dataBR, dataHoraBR, numero } from "@/lib/format";
import {
  TITULO_INVENTARIO,
  detalhesFerramenta,
  textoDeclaracao,
  textoItens,
  textoPdf,
  totaisFerramentas,
  type DadosInventario,
} from "@/lib/inventario-dados";

// Carregado só sob demanda (import dinâmico em components/ferramentas/gerar-inventario.tsx).
//
// Documento de papel: A4, fundo branco (nada de faixa colorida gastando tinta)
// e, no fim, espaço de verdade para escrever à caneta. A assinatura é sempre à
// mão, então os campos do fecho saem em branco de propósito.

type Cor = [number, number, number];
const TINTA: Cor = [15, 23, 42];
const APOIO: Cor = [71, 85, 105];
const LINHA: Cor = [203, 213, 225];
const FUNDO: Cor = [241, 245, 249];

// Medidas em mm. A margem de 15 passa da área que impressora comum não alcança.
const LARGURA = 210;
const ALTURA = 297;
const MARGEM = 15;
const DIREITA = LARGURA - MARGEM;
const UTIL = LARGURA - MARGEM * 2;
const TOPO = 22; // a partir da 2ª página, abaixo do cabeçalho corrido
const BASE = 18; // reservado ao rodapé
const FUNDO_UTIL = ALTURA - BASE;

const COLUNAS = { codigo: 18, quantidade: 22, estado: 39 };
const LARGURA_DESCRICAO = UTIL - COLUNAS.codigo - COLUNAS.quantidade - COLUNAS.estado;
const RESPIRO = 2; // da borda da célula ao texto

/** Altura de uma linha de texto, em mm, para um corpo em pontos. */
const entrelinha = (corpo: number) => corpo * 0.3528 * 1.22;

export function gerarInventarioPDF(dados: DadosInventario): jsPDF {
  const doc = new jsPDF({ unit: "mm", format: "a4", compress: true });
  const empresa = textoPdf(dados.empresa.nome);
  const responsavel = textoPdf(dados.responsavel ?? "").trim();
  const emissao = dataBR(dados.emitidoEm);
  const totais = totaisFerramentas(dados.ferramentas);

  doc.setProperties({ title: `${TITULO_INVENTARIO} (${emissao})`, author: empresa });
  doc.setLanguage("pt-BR");

  const fonte = (corpo: number, cor: Cor = TINTA, estilo: "normal" | "bold" = "normal") => {
    doc.setFont("helvetica", estilo);
    doc.setFontSize(corpo);
    doc.setTextColor(...cor);
  };
  const traco = (x1: number, y1: number, x2: number, y2: number, cor: Cor = LINHA, espessura = 0.2) => {
    doc.setDrawColor(...cor);
    doc.setLineWidth(espessura);
    doc.line(x1, y1, x2, y2);
  };
  /** Escreve linhas já quebradas a partir da linha de base `y` e devolve a próxima. */
  const escrever = (linhas: string[], x: number, y: number, corpo: number) => {
    for (const l of linhas) {
      doc.text(l, x, y);
      y += entrelinha(corpo);
    }
    return y;
  };
  // O jsPDF mede descontando o encaixe entre letras (kerning) que não desenha:
  // sem a folga, linha com muitos algarismos passa da margem.
  const quebrar = (texto: string, largura: number): string[] => doc.splitTextToSize(texto, largura * 0.98);

  // ---- Empresa ---------------------------------------------------------------
  let y = 19;
  fonte(14, TINTA, "bold");
  y = escrever(quebrar(empresa, UTIL), MARGEM, y, 14);

  fonte(8.5, APOIO);
  const contato = [
    dados.empresa.cnpj && `CNPJ ${dados.empresa.cnpj}`,
    dados.empresa.telefone && `Telefone ${dados.empresa.telefone}`,
  ]
    .filter(Boolean)
    .join("  ·  ");
  for (const parte of [contato, dados.empresa.endereco]) {
    if (parte) y = escrever(quebrar(textoPdf(parte), UTIL), MARGEM, y, 8.5);
  }

  // ---- Título ----------------------------------------------------------------
  y += 0.5;
  traco(MARGEM, y, DIREITA, y, TINTA, 0.5);
  y += 9;
  fonte(15, TINTA, "bold");
  doc.text(TITULO_INVENTARIO, LARGURA / 2, y, { align: "center" });
  y += 5.5;

  // ---- Emissão, responsável e totais -------------------------------------------
  const quadros = [
    { rotulo: "Data de emissão", valor: emissao, largura: 34 },
    { rotulo: "Responsável pela oficina", valor: responsavel, largura: UTIL - 34 - 22 - 26 },
    { rotulo: "Itens", valor: numero(totais.itens), largura: 22 },
    { rotulo: "Unidades", valor: numero(totais.unidades), largura: 26 },
  ];
  const alturaQuadro = 15;
  doc.setDrawColor(...LINHA);
  doc.setLineWidth(0.2);
  doc.rect(MARGEM, y, UTIL, alturaQuadro);
  let x = MARGEM;
  quadros.forEach((q, i) => {
    if (i) traco(x, y, x, y + alturaQuadro);
    fonte(7.5, APOIO);
    doc.text(q.rotulo, x + 2.5, y + 4.6);
    if (q.valor) {
      // Nome comprido vai em duas linhas menores, em vez de passar do quadro.
      fonte(11, TINTA, "bold");
      const largura = q.largura - 5;
      if (doc.getTextWidth(q.valor) <= largura) doc.text(q.valor, x + 2.5, y + 11);
      else {
        fonte(9, TINTA, "bold");
        escrever(quebrar(q.valor, largura).slice(0, 2), x + 2.5, y + 8.8, 9);
      }
    }
    x += q.largura;
  });
  y += alturaQuadro + 6;

  // ---- Ferramentas -------------------------------------------------------------
  // Duas letras na mesma célula (nome em destaque, detalhes menores) o autoTable
  // não faz: ele só reserva a altura, e o texto é escrito em `didDrawCell`.
  const larguraTexto = LARGURA_DESCRICAO - RESPIRO * 2;
  const descricoes = dados.ferramentas.map((f) => {
    fonte(9.5, TINTA, "bold");
    const nome = quebrar(textoPdf(f.nome), larguraTexto);
    fonte(8, APOIO);
    const detalhes = [detalhesFerramenta(f), f.observacoes && `Obs.: ${f.observacoes.replace(/\s+/g, " ")}`]
      .filter((t): t is string => Boolean(t))
      .flatMap((t) => quebrar(textoPdf(t), larguraTexto));
    return { nome, detalhes, altura: nome.length * entrelinha(9.5) + detalhes.length * entrelinha(8) + 3.4 };
  });

  autoTable(doc, {
    startY: y,
    margin: { top: TOPO, bottom: BASE, left: MARGEM, right: MARGEM },
    theme: "plain",
    showHead: "everyPage",
    showFoot: "lastPage",
    rowPageBreak: "avoid",
    head: [["Código", "Descrição da ferramenta", "Quantidade", "Estado de conservação"]],
    body: dados.ferramentas.map((f) => [
      codigoFerramenta(f.codigo),
      "",
      numero(f.quantidade),
      ESTADO_FERRAMENTA[f.estado].label,
    ]),
    foot: [["", `Total: ${textoItens(totais.itens)}`, numero(totais.unidades), ""]],
    styles: {
      font: "helvetica",
      fontSize: 9.5,
      textColor: TINTA,
      cellPadding: { vertical: 1.8, horizontal: RESPIRO },
      lineColor: LINHA,
      valign: "middle",
    },
    headStyles: { fontSize: 8.5, fontStyle: "bold", fillColor: FUNDO, lineWidth: { top: 0.3, bottom: 0.3 }, lineColor: APOIO },
    bodyStyles: { lineWidth: { bottom: 0.15 } },
    footStyles: { fontStyle: "bold", fillColor: FUNDO, lineWidth: { bottom: 0.3 }, lineColor: APOIO },
    columnStyles: {
      0: { cellWidth: COLUNAS.codigo, halign: "center" },
      1: { cellWidth: LARGURA_DESCRICAO },
      2: { cellWidth: COLUNAS.quantidade, halign: "center" },
      3: { cellWidth: COLUNAS.estado, halign: "center" },
    },
    didParseCell: ({ section, column, row, cell }) => {
      // `columnStyles` só vale para o corpo: cabeçalho e total acompanham aqui.
      if (section !== "body") cell.styles.halign = column.index === 1 ? "left" : "center";
      else if (column.index === 1) cell.styles.minCellHeight = descricoes[row.index].altura;
    },
    didDrawCell: ({ section, column, row, cell }) => {
      if (section !== "body" || column.index !== 1) return;
      const { nome, detalhes, altura } = descricoes[row.index];
      const inicio = cell.y + (cell.height - altura) / 2 + 1.7;
      fonte(9.5, TINTA, "bold");
      const depois = escrever(nome, cell.x + RESPIRO, inicio + 2.9, 9.5);
      fonte(8, APOIO);
      escrever(detalhes, cell.x + RESPIRO, depois - 0.4, 8);
    },
  });
  y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 8;

  // ---- Fecho: observações, declaração e assinatura -------------------------------
  // Fica inteiro numa página só: ninguém assina uma folha com metade do texto.
  fonte(9.5);
  const textoObs = textoPdf(dados.observacoes ?? "").trim();
  let observacoes = textoObs ? quebrar(textoObs, UTIL) : [];
  // Muitas quebras de linha tomariam a folha; em texto corrido sempre cabe.
  if (observacoes.length > 14) observacoes = quebrar(textoObs.replace(/\s+/g, " "), UTIL);
  const declaracao = quebrar(textoPdf(textoDeclaracao(dados)), UTIL);

  const PAUTA = 8; // distância entre as linhas de escrever à mão
  const alturaSemPauta = (observacoes.length + declaracao.length) * entrelinha(9.5) + 71;
  const pautasQueCabem = () => Math.floor((FUNDO_UTIL - y - alturaSemPauta) / PAUTA);

  if (pautasQueCabem() < (observacoes.length ? 3 : 4)) {
    doc.addPage();
    y = TOPO + 2;
  }
  // Folha com sobra vira mais espaço para anotar.
  const linhasEmBranco = Math.min(8, pautasQueCabem());

  fonte(10, TINTA, "bold");
  doc.text("Observações", MARGEM, y);
  y += 5;
  fonte(9.5);
  y = escrever(observacoes, MARGEM, y, 9.5);
  for (let i = 1; i <= linhasEmBranco; i++) traco(MARGEM, y - 3 + i * PAUTA, DIREITA, y - 3 + i * PAUTA, APOIO, 0.15);
  y += linhasEmBranco * PAUTA + 6;

  fonte(10, TINTA, "bold");
  doc.text("Declaração de conferência", MARGEM, y);
  y += 5;
  fonte(9.5);
  y = escrever(declaracao, MARGEM, y, 9.5);

  // Cada campo com altura para letra de mão; a assinatura ganha mais.
  const campo = (rotulo: string, linhaDeBase: number, desenhar: (inicio: number) => void) => {
    fonte(10, TINTA, "bold");
    doc.text(rotulo, MARGEM, linhaDeBase);
    desenhar(MARGEM + doc.getTextWidth(rotulo) + 3);
  };
  const ateOFim = (base: number) => (inicio: number) => traco(inicio, base + 0.6, DIREITA, base + 0.6, TINTA, 0.25);

  y += 11;
  campo("Nome do responsável:", y, ateOFim(y));
  y += 14;
  campo("Data da conferência:", y, (inicio) => {
    // ____ / ____ / ________
    let px = inicio;
    [13, 13, 24].forEach((tamanho, i) => {
      if (i) {
        doc.text("/", px + 2, y, { align: "center" });
        px += 4;
      }
      traco(px, y + 0.6, px + tamanho, y + 0.6, TINTA, 0.25);
      px += tamanho;
    });
  });
  y += 21;
  campo("Assinatura do responsável:", y, ateOFim(y));

  // ---- Cabeçalho corrido e rodapé ------------------------------------------------
  fonte(7.5, APOIO);
  const [nomeCurto, ...resto] = quebrar(empresa, 100);
  const paginas = doc.getNumberOfPages();
  for (let i = 1; i <= paginas; i++) {
    doc.setPage(i);
    fonte(7.5, APOIO);
    if (i > 1) {
      doc.text(resto.length ? `${nomeCurto}…` : nomeCurto, MARGEM, 13);
      doc.text(TITULO_INVENTARIO, DIREITA, 13, { align: "right" });
      traco(MARGEM, 15.5, DIREITA, 15.5);
    }
    traco(MARGEM, ALTURA - 13, DIREITA, ALTURA - 13);
    doc.text(`Emitido em ${dataHoraBR(dados.emitidoEm)}`, MARGEM, ALTURA - 9);
    doc.text(`Página ${i} de ${paginas}`, DIREITA, ALTURA - 9, { align: "right" });
  }

  return doc;
}
