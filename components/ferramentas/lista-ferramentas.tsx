"use client";

import { useMemo, useState } from "react";
import { ArrowDown, ArrowUp, ArrowUpDown, Download, FilterX, Search } from "lucide-react";
import { BotaoExcluir } from "@/components/confirmar";
import { DialogoFerramenta, type SugestoesFerramenta } from "@/components/ferramentas/dialogo-ferramenta";
import { Badge, Botao, cn } from "@/components/ui";
import { excluirFerramenta } from "@/lib/actions/ferramentas";
import { baixarCsv, nomeCsv } from "@/lib/csv";
import { csvFerramentas } from "@/lib/exportar";
import { ESTADO_FERRAMENTA, codigoFerramenta, hoje, numero } from "@/lib/format";
import {
  ESTADOS_FERRAMENTA,
  detalhesFerramenta,
  filtrarFerramentas,
  ordenarFerramentas,
  textoItens,
  textoUnidades,
  totaisFerramentas,
  valoresUsados,
  type FiltroFerramentas,
  type OrdemFerramentas,
} from "@/lib/inventario-dados";
import type { EstadoFerramenta, Ferramenta } from "@/lib/types";

type Ordem = { campo: OrdemFerramentas; desc: boolean };

export function ListaFerramentas({
  ferramentas,
  gestor,
  buscaInicial = "",
}: {
  ferramentas: Ferramenta[];
  gestor: boolean;
  /** Vem da busca global (`/ferramentas?q=...`). */
  buscaInicial?: string;
}) {
  const [filtro, setFiltro] = useState<FiltroFerramentas>({ busca: buscaInicial, estado: "", local: "" });
  const [ordem, setOrdem] = useState<Ordem>({ campo: "codigo", desc: false });

  const sugestoes: SugestoesFerramenta = useMemo(
    () => ({ marcas: valoresUsados(ferramentas, "marca_modelo"), locais: valoresUsados(ferramentas, "localizacao") }),
    [ferramentas],
  );
  // O local do filtro pode ter sumido da lista (última ferramenta dali saiu).
  const local = sugestoes.locais.includes(filtro.local) ? filtro.local : "";
  const visiveis = useMemo(
    () => ordenarFerramentas(filtrarFerramentas(ferramentas, { ...filtro, local }), ordem.campo, ordem.desc),
    [ferramentas, filtro, local, ordem],
  );
  const totais = totaisFerramentas(visiveis);
  const algumFiltro = Boolean(filtro.busca.trim() || filtro.estado || local);

  const mudar = (novo: Partial<FiltroFerramentas>) => setFiltro((f) => ({ ...f, ...novo }));
  const ordenar = (campo: OrdemFerramentas) =>
    setOrdem((o) => ({ campo, desc: o.campo === campo ? !o.desc : false }));

  const acoes = (f: Ferramenta) => (
    <div className="flex items-center justify-end">
      <DialogoFerramenta ferramenta={f} sugestoes={sugestoes} />
      <BotaoExcluir
        compacto
        acao={excluirFerramenta.bind(null, f.id)}
        titulo="Excluir ferramenta"
        mensagem={`${f.nome} (código ${codigoFerramenta(f.codigo)}) sai do inventário. O código não é usado de novo.`}
      />
    </div>
  );

  return (
    <div className="space-y-3">
      <div id="filtros" className="card scroll-mt-20 p-3">
        <div className="grid grid-cols-2 gap-2 lg:grid-cols-[minmax(16rem,2fr)_repeat(2,minmax(10rem,1fr))]">
          <div className="relative col-span-2 lg:col-span-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              value={filtro.busca}
              onChange={(e) => mudar({ busca: e.target.value })}
              placeholder="Buscar nome, código, patrimônio, marca, local..."
              className="campo campo-compacto pl-9"
              aria-label="Buscar ferramenta"
              data-busca
            />
          </div>
          <select
            value={filtro.estado}
            onChange={(e) => mudar({ estado: e.target.value as EstadoFerramenta | "" })}
            className="campo campo-compacto"
            aria-label="Estado de conservação"
          >
            <option value="">Estado: todos</option>
            {ESTADOS_FERRAMENTA.map((e) => (
              <option key={e} value={e}>
                {ESTADO_FERRAMENTA[e].label}
              </option>
            ))}
          </select>
          <select
            value={local}
            onChange={(e) => mudar({ local: e.target.value })}
            className="campo campo-compacto"
            aria-label="Localização"
          >
            <option value="">Local: todos</option>
            {sugestoes.locais.map((l) => (
              <option key={l} value={l}>
                {l}
              </option>
            ))}
          </select>
        </div>

        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[13px]">
          <div className="flex items-center gap-2 text-slate-500">
            <span>
              {algumFiltro ? `${numero(visiveis.length)} de ${textoItens(ferramentas.length)}` : textoItens(ferramentas.length)}
            </span>
            {algumFiltro && (
              <button
                type="button"
                onClick={() => setFiltro({ busca: "", estado: "", local: "" })}
                className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 font-medium text-marca-600 hover:bg-marca-50"
              >
                <FilterX className="h-3.5 w-3.5" />
                Limpar filtros
              </button>
            )}
          </div>
          <Botao
            variante="secundario"
            tamanho="sm"
            disabled={visiveis.length === 0}
            onClick={() => baixarCsv(nomeCsv("ferramentas", hoje()), csvFerramentas(visiveis))}
            title="Baixar a lista filtrada em planilha (CSV, abre no Excel)"
          >
            <Download className="h-4 w-4" />
            Exportar CSV
          </Botao>
        </div>
      </div>

      {visiveis.length === 0 ? (
        <p className="card px-6 py-10 text-center text-sm text-slate-500">Nenhuma ferramenta com esses filtros.</p>
      ) : (
        <div className="card overflow-hidden">
          {/* -------- Computador: tabela --------
              Colunas de largura fixa: o nome comprido quebra (ou é cortado) na
              dele, em vez de empurrar os botões de editar e excluir para fora. */}
          <div className="hidden max-h-[calc(100dvh-13rem)] overflow-auto md:block">
            <table className="tabela-erp w-full table-fixed text-sm">
              <thead>
                <tr>
                  <Cabeca campo="codigo" ordem={ordem} aoOrdenar={ordenar} className="w-24">
                    Código
                  </Cabeca>
                  <Cabeca campo="nome" ordem={ordem} aoOrdenar={ordenar}>
                    Ferramenta
                  </Cabeca>
                  <Cabeca campo="patrimonio" ordem={ordem} aoOrdenar={ordenar} className="hidden w-[13%] xl:table-cell">
                    Patrimônio
                  </Cabeca>
                  <Cabeca campo="quantidade" ordem={ordem} aoOrdenar={ordenar} className="w-32" alinhar="direita">
                    Quantidade
                  </Cabeca>
                  <Cabeca campo="estado" ordem={ordem} aoOrdenar={ordenar} className="w-28">
                    Estado
                  </Cabeca>
                  <Cabeca campo="localizacao" ordem={ordem} aoOrdenar={ordenar} className="hidden w-[17%] xl:table-cell">
                    Localização
                  </Cabeca>
                  {gestor && (
                    <th className="w-24">
                      <span className="sr-only">Ações</span>
                    </th>
                  )}
                </tr>
              </thead>
              <tbody>
                {visiveis.map((f) => (
                  <tr key={f.id}>
                    <td className="whitespace-nowrap tabular-nums text-slate-600">{codigoFerramenta(f.codigo)}</td>
                    <td>
                      <span className="line-clamp-2 break-words font-medium text-slate-900" title={f.nome}>
                        {f.nome}
                      </span>
                      {/* Sem espaço para as colunas de patrimônio e local, os dois vêm aqui com a marca. */}
                      <span className="hidden truncate text-xs text-slate-500 empty:hidden xl:block">{f.marca_modelo}</span>
                      <span className="block truncate text-xs text-slate-500 empty:hidden xl:hidden">
                        {detalhesFerramenta(f)}
                      </span>
                      {f.observacoes && (
                        <span className="block truncate text-xs text-slate-500" title={f.observacoes}>
                          {f.observacoes}
                        </span>
                      )}
                    </td>
                    <td className="hidden truncate text-slate-600 xl:table-cell" title={f.patrimonio ?? undefined}>
                      {f.patrimonio || "—"}
                    </td>
                    <td className="whitespace-nowrap text-right font-medium tabular-nums text-slate-900">
                      {numero(f.quantidade)}
                    </td>
                    <td>
                      <Badge className={ESTADO_FERRAMENTA[f.estado].classe}>{ESTADO_FERRAMENTA[f.estado].label}</Badge>
                    </td>
                    <td className="hidden truncate text-slate-600 xl:table-cell" title={f.localizacao ?? undefined}>
                      {f.localizacao || "—"}
                    </td>
                    {gestor && <td>{acoes(f)}</td>}
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <td colSpan={2} className="text-slate-600">
                    {textoItens(totais.itens)}
                  </td>
                  <td className="hidden xl:table-cell" />
                  <td className="whitespace-nowrap text-right font-semibold tabular-nums text-slate-900">
                    {numero(totais.unidades)}
                  </td>
                  <td />
                  <td className="hidden xl:table-cell" />
                  {gestor && <td />}
                </tr>
              </tfoot>
            </table>
          </div>

          {/* -------- Celular: cartões compactos -------- */}
          <div className="md:hidden">
            <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-3 py-2 text-[13px]">
              <span className="text-slate-600">{textoItens(totais.itens)}</span>
              <span className="font-semibold tabular-nums text-slate-900">{textoUnidades(totais.unidades)}</span>
            </div>
            <ul className="divide-y divide-slate-100">
              {visiveis.map((f) => (
                <li key={f.id} className="flex items-start gap-3 px-3 py-2.5">
                  <div className="min-w-0 flex-1">
                    <p className="flex items-center gap-2 text-xs text-slate-500">
                      <span className="tabular-nums">{codigoFerramenta(f.codigo)}</span>
                      <Badge className={ESTADO_FERRAMENTA[f.estado].classe}>{ESTADO_FERRAMENTA[f.estado].label}</Badge>
                    </p>
                    <p className="mt-1 line-clamp-2 break-words text-sm font-medium text-slate-900">{f.nome}</p>
                    <p className="mt-0.5 break-words text-xs text-slate-500 empty:hidden">{detalhesFerramenta(f)}</p>
                    {f.observacoes && (
                      <p className="mt-0.5 line-clamp-2 break-words text-xs italic text-slate-500">{f.observacoes}</p>
                    )}
                  </div>
                  <div className="flex shrink-0 flex-col items-end">
                    <span className="text-sm font-semibold tabular-nums text-slate-900">{numero(f.quantidade)} un.</span>
                    {gestor && acoes(f)}
                  </div>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </div>
  );
}

function Cabeca({
  campo,
  ordem,
  aoOrdenar,
  className,
  alinhar,
  children,
}: {
  campo: OrdemFerramentas;
  ordem: Ordem;
  aoOrdenar: (campo: OrdemFerramentas) => void;
  className?: string;
  alinhar?: "direita";
  children: React.ReactNode;
}) {
  const atual = ordem.campo === campo;
  const Icone = !atual ? ArrowUpDown : ordem.desc ? ArrowDown : ArrowUp;
  return (
    <th className={className} aria-sort={atual ? (ordem.desc ? "descending" : "ascending") : undefined}>
      <button
        type="button"
        onClick={() => aoOrdenar(campo)}
        className={cn(
          "items-center gap-1 align-middle uppercase hover:text-slate-900",
          // `.tabela-erp th` fixa o texto à esquerda: quem alinha com os números é o próprio botão.
          alinhar === "direita" ? "flex w-full flex-row-reverse" : "inline-flex",
          atual && "text-slate-900",
        )}
      >
        {children}
        <Icone className={cn("h-3.5 w-3.5", !atual && "opacity-40")} />
      </button>
    </th>
  );
}
