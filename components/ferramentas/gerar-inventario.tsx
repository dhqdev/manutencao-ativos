"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { Download, FileText, LoaderCircle, Printer } from "lucide-react";
import { Modal, RodapeModal } from "@/components/modal";
import { Botao, Campo } from "@/components/ui";
import { chamarAcao } from "@/lib/acao-cliente";
import { carregarInventario, salvarResponsavelOficina } from "@/lib/actions/ferramentas";
import {
  LIMITE_TEXTO,
  nomeArquivoInventario,
  textoItens,
  textoUnidades,
  totaisFerramentas,
  type DadosInventario,
} from "@/lib/inventario-dados";

type ModuloPdf = typeof import("@/lib/inventario-pdf");

/**
 * Janela do documento. Ao abrir, busca a lista no servidor (o PDF não sai da
 * lista que está na tela) e o gerador de PDF, para o clique em "Visualizar" já
 * abrir a aba: com espera no meio, o navegador trata como pop-up e bloqueia.
 */
export function GerarInventario({ gestor }: { gestor: boolean }) {
  const [aberto, setAberto] = useState(false);
  const [dados, setDados] = useState<DadosInventario | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [responsavel, setResponsavel] = useState("");
  const [observacoes, setObservacoes] = useState("");
  const modulo = useRef<ModuloPdf | null>(null);
  const pedido = useRef(0);

  async function abrir() {
    const n = ++pedido.current;
    setAberto(true);
    setDados(null);
    setErro(null);
    setObservacoes("");

    const [r, pdf] = await Promise.all([
      chamarAcao(carregarInventario),
      import("@/lib/inventario-pdf").catch(() => null),
    ]);
    if (n !== pedido.current) return; // fechou e abriu de novo: vale a última
    if (!r.ok) return setErro(r.erro);
    if (!pdf) return setErro("Não consegui carregar o gerador de PDF. Confira a conexão e tente de novo.");
    if (!r.inventario.ferramentas.length) return setErro("Não há ferramenta cadastrada para gerar o documento.");
    modulo.current = pdf;
    setResponsavel(r.inventario.responsavel ?? "");
    setDados(r.inventario);
  }

  async function emitir(destino: "ver" | "baixar") {
    if (!dados || !modulo.current) return;
    setErro(null);
    const nome = responsavel.trim();

    try {
      const doc = modulo.current.gerarInventarioPDF({ ...dados, responsavel: nome, observacoes });
      if (destino === "baixar") doc.save(nomeArquivoInventario(dados));
      else if (!window.open(doc.output("bloburl"), "_blank")) {
        return setErro("O navegador bloqueou a nova aba. Libere os pop-ups deste site ou use Baixar PDF.");
      }
    } catch (e) {
      console.error(e);
      return setErro("Não foi possível gerar o PDF. Recarregue a página e tente de novo.");
    }

    // O nome digitado fica para os próximos documentos. O PDF já saiu: se isto
    // falhar, só avisa.
    if (gestor && nome !== (dados.responsavel ?? "")) {
      const r = await chamarAcao(() => salvarResponsavelOficina(nome));
      if (!r.ok) return setErro(`O PDF foi gerado, mas o nome do responsável não ficou guardado. ${r.erro}`);
    }
    setAberto(false);
  }

  const totais = dados && totaisFerramentas(dados.ferramentas);
  const faltaIdentificacao = dados && (!dados.empresa.cnpj || !dados.empresa.endereco);

  return (
    <>
      <Botao variante="secundario" onClick={abrir} title="Documento em A4 para imprimir, conferir e assinar">
        <FileText className="h-4 w-4" />
        Gerar PDF
      </Botao>

      <Modal
        aberto={aberto}
        aoFechar={() => setAberto(false)}
        titulo="Gerar inventário em PDF"
        descricao="Em folha A4, para imprimir, conferir e assinar à mão."
        largura="max-w-lg"
      >
        <div className="space-y-4 px-5 py-5">
          {erro && (
            <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">
              {erro}
            </p>
          )}

          {!dados && !erro && (
            <p className="flex items-center justify-center gap-2 py-10 text-sm text-slate-500">
              <LoaderCircle className="h-4 w-4 animate-spin" />
              Buscando a lista atualizada...
            </p>
          )}

          {dados && totais && (
            <>
              <p className="rounded-lg bg-slate-50 px-3 py-2.5 text-sm text-slate-600">
                <span className="font-semibold text-slate-900">
                  {textoItens(totais.itens)} · {textoUnidades(totais.unidades)}
                </span>
                <span className="block text-[13px]">
                  Entram todas as ferramentas cadastradas, mesmo as que o filtro da tela esconde.
                </span>
              </p>

              <Campo
                label="Responsável pela oficina"
                hint={
                  gestor
                    ? "Sai no cabeçalho e fica guardado para os próximos documentos."
                    : "Sai no cabeçalho deste documento."
                }
              >
                <input
                  name="responsavel"
                  value={responsavel}
                  onChange={(e) => setResponsavel(e.target.value)}
                  maxLength={LIMITE_TEXTO.responsavel}
                  placeholder="Nome completo"
                  className="campo"
                />
              </Campo>

              <Campo
                label="Observações"
                hint="Opcional. O documento também traz linhas em branco para anotar durante a conferência."
              >
                <textarea
                  name="observacoes_documento"
                  value={observacoes}
                  onChange={(e) => setObservacoes(e.target.value)}
                  rows={3}
                  maxLength={LIMITE_TEXTO.observacoes_documento}
                  className="campo"
                />
              </Campo>

              <div className="space-y-2 text-[13px] text-slate-500">
                <p>
                  No fim do documento, nome, data da conferência e assinatura saem em branco, com espaço para preencher à
                  caneta.
                </p>
                {gestor && faltaIdentificacao && (
                  <p>
                    A empresa está sem CNPJ ou endereço. Para saírem no cabeçalho,{" "}
                    <Link href="/configuracoes" className="font-medium text-marca-600 hover:underline">
                      complete em Configurações
                    </Link>
                    .
                  </p>
                )}
              </div>
            </>
          )}
        </div>

        <RodapeModal>
          <Botao variante="secundario" onClick={() => setAberto(false)} className="max-sm:hidden">
            Cancelar
          </Botao>
          <Botao variante="secundario" onClick={() => emitir("ver")} disabled={!dados}>
            <Printer className="h-4 w-4" />
            Visualizar e imprimir
          </Botao>
          <Botao onClick={() => emitir("baixar")} disabled={!dados}>
            <Download className="h-4 w-4" />
            Baixar PDF
          </Botao>
        </RodapeModal>
      </Modal>
    </>
  );
}
