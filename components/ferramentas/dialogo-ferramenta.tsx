"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CircleCheck, LoaderCircle, Pencil, Plus } from "lucide-react";
import { Modal, RodapeModal } from "@/components/modal";
import { Botao, Campo } from "@/components/ui";
import { chamarAcao, enviarSemLimpar } from "@/lib/acao-cliente";
import { salvarFerramenta } from "@/lib/actions/ferramentas";
import { ESTADO_FERRAMENTA, codigoFerramenta } from "@/lib/format";
import { ESTADOS_FERRAMENTA, LIMITE_TEXTO } from "@/lib/inventario-dados";
import type { Ferramenta } from "@/lib/types";

/** O que já foi usado em outras ferramentas, para não escrever o mesmo armário de três jeitos. */
export type SugestoesFerramenta = { marcas: string[]; locais: string[] };

/**
 * Botão da tela vazia. Abre a janela do botão do topo em vez de ter a própria:
 * a tela vazia some no primeiro cadastro e levaria a janela junto, no meio do
 * "Salvar e cadastrar outra".
 */
export function BotaoPrimeiraFerramenta() {
  return (
    <Botao onClick={() => document.querySelector<HTMLElement>("main [data-atalho-novo]")?.click()}>
      <Plus className="h-4 w-4" />
      Cadastrar primeira ferramenta
    </Botao>
  );
}

export function DialogoFerramenta({
  ferramenta,
  sugestoes,
}: {
  ferramenta?: Ferramenta;
  sugestoes: SugestoesFerramenta;
}) {
  const router = useRouter();
  const editando = Boolean(ferramenta);
  const [aberto, setAberto] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [anterior, setAnterior] = useState<{ nome: string; codigo: number; local: string } | null>(null);
  const [enviando, iniciar] = useTransition();
  const cadastrarOutra = useRef(false);

  function fechar() {
    if (enviando) return;
    setAberto(false);
    setErro(null);
    setAnterior(null);
  }

  function enviar(fd: FormData) {
    const outra = cadastrarOutra.current;
    setErro(null);
    iniciar(async () => {
      const r = await chamarAcao(() => salvarFerramenta(fd));
      if (!r.ok) return setErro(r.erro);

      // Quem está cadastrando a oficina inteira segue no mesmo armário: a
      // janela continua aberta, limpa, com a localização já preenchida.
      if (outra) {
        setAnterior({
          nome: String(fd.get("nome") ?? "").trim(),
          codigo: r.codigo,
          local: String(fd.get("localizacao") ?? "").trim(),
        });
      } else {
        setAberto(false);
        setAnterior(null);
      }
      router.refresh();
    });
  }

  return (
    <>
      {editando ? (
        <button
          type="button"
          onClick={() => setAberto(true)}
          title="Editar ferramenta"
          aria-label="Editar ferramenta"
          className="pressionavel rounded-lg p-2 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700"
        >
          <Pencil className="h-4 w-4" />
        </button>
      ) : (
        <Botao onClick={() => setAberto(true)} data-atalho-novo title="Nova ferramenta (N)">
          <Plus className="h-4 w-4" />
          Nova ferramenta
        </Botao>
      )}

      <Modal
        aberto={aberto}
        aoFechar={fechar}
        titulo={ferramenta ? `Editar ferramenta ${codigoFerramenta(ferramenta.codigo)}` : "Cadastrar ferramenta"}
        descricao={editando ? undefined : "O código do item no inventário é dado pelo sistema ao salvar."}
      >
        <form onSubmit={enviarSemLimpar(enviar)}>
          {/* A chave nova recomeça os campos em branco para a próxima ferramenta. */}
          <div key={anterior?.codigo ?? 0} className="space-y-4 px-5 py-5">
            {erro && (
              <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">
                {erro}
              </p>
            )}
            {anterior && !erro && (
              <p
                className="flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-700"
                role="status"
              >
                <CircleCheck className="mt-0.5 h-4 w-4 shrink-0" />
                <span className="min-w-0 break-words">
                  {anterior.nome} entrou no inventário com o código {codigoFerramenta(anterior.codigo)}.
                </span>
              </p>
            )}
            {ferramenta && <input type="hidden" name="id" value={ferramenta.id} />}

            <Campo label="Nome da ferramenta" obrigatorio>
              <input
                name="nome"
                required
                maxLength={LIMITE_TEXTO.nome}
                autoFocus={Boolean(anterior)}
                defaultValue={ferramenta?.nome ?? ""}
                placeholder={'Ex.: Torquímetro de estalo 1/2"'}
                className="campo"
              />
            </Campo>

            <div className="grid gap-4 sm:grid-cols-2">
              <Campo label="Patrimônio" hint="Número da plaqueta ou etiqueta, se tiver.">
                <input
                  name="patrimonio"
                  maxLength={LIMITE_TEXTO.patrimonio}
                  defaultValue={ferramenta?.patrimonio ?? ""}
                  placeholder="Ex.: OF-0012"
                  className="campo"
                />
              </Campo>
              <Campo label="Quantidade" obrigatorio>
                <input
                  name="quantidade"
                  type="number"
                  inputMode="numeric"
                  required
                  min={1}
                  step={1}
                  defaultValue={ferramenta?.quantidade ?? 1}
                  className="campo"
                />
              </Campo>
              <Campo label="Marca / modelo">
                <input
                  name="marca_modelo"
                  list="marcas-ferramenta"
                  maxLength={LIMITE_TEXTO.marca_modelo}
                  defaultValue={ferramenta?.marca_modelo ?? ""}
                  placeholder="Ex.: Gedore 1B"
                  className="campo"
                />
                <Sugestoes id="marcas-ferramenta" valores={sugestoes.marcas} />
              </Campo>
              <Campo label="Estado de conservação">
                <select name="estado" defaultValue={ferramenta?.estado ?? "bom"} className="campo">
                  {ESTADOS_FERRAMENTA.map((e) => (
                    <option key={e} value={e}>
                      {ESTADO_FERRAMENTA[e].label}
                    </option>
                  ))}
                </select>
              </Campo>
            </div>

            <Campo label="Localização">
              <input
                name="localizacao"
                list="locais-ferramenta"
                maxLength={LIMITE_TEXTO.localizacao}
                defaultValue={ferramenta?.localizacao ?? anterior?.local ?? ""}
                placeholder="Ex.: Armário 2, gaveta 1"
                className="campo"
              />
              <Sugestoes id="locais-ferramenta" valores={sugestoes.locais} />
            </Campo>

            <Campo label="Observações">
              <textarea
                name="observacoes"
                rows={2}
                maxLength={LIMITE_TEXTO.observacoes}
                defaultValue={ferramenta?.observacoes ?? ""}
                className="campo"
              />
            </Campo>
          </div>

          <RodapeModal>
            {/* No celular o X do topo já fecha: três botões empilhados cobririam o formulário. */}
            <Botao
              type="button"
              variante="secundario"
              onClick={fechar}
              disabled={enviando}
              className={editando ? undefined : "max-sm:hidden"}
            >
              {anterior ? "Fechar" : "Cancelar"}
            </Botao>
            {!editando && (
              // Não é `submit`: o Enter dentro de um campo deve usar o botão principal.
              <Botao
                type="button"
                variante="secundario"
                disabled={enviando}
                onClick={(e) => {
                  cadastrarOutra.current = true;
                  e.currentTarget.form?.requestSubmit();
                }}
              >
                Salvar e cadastrar outra
              </Botao>
            )}
            <Botao type="submit" disabled={enviando} onClick={() => (cadastrarOutra.current = false)}>
              {enviando && <LoaderCircle className="h-4 w-4 animate-spin" />}
              {editando ? "Salvar alterações" : "Cadastrar ferramenta"}
            </Botao>
          </RodapeModal>
        </form>
      </Modal>
    </>
  );
}

function Sugestoes({ id, valores }: { id: string; valores: string[] }) {
  return (
    <datalist id={id}>
      {valores.map((v) => (
        <option key={v} value={v} />
      ))}
    </datalist>
  );
}
