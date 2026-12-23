import { Boxes, CircleCheck, Database, ListChecks, Toolbox, TriangleAlert } from "lucide-react";
import { BotaoPrimeiraFerramenta, DialogoFerramenta } from "@/components/ferramentas/dialogo-ferramenta";
import { GerarInventario } from "@/components/ferramentas/gerar-inventario";
import { ListaFerramentas } from "@/components/ferramentas/lista-ferramentas";
import { Cabecalho, EstadoVazio, cn } from "@/components/ui";
import { BANCO_DESATUALIZADO, esquemaDesatualizado } from "@/lib/form";
import { numero } from "@/lib/format";
import { totaisFerramentas, valoresUsados } from "@/lib/inventario-dados";
import { podeGerenciar } from "@/lib/permissoes";
import { getContexto } from "@/lib/session";
import { createClient } from "@/lib/db/server";
import type { Ferramenta } from "@/lib/types";

export const metadata = { title: "Ferramentas · Gestão de Manutenção" };

const TITULO = "Inventário de ferramentas – Oficina";

export default async function FerramentasPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string | string[] }>;
}) {
  const { q } = await searchParams;
  const buscaInicial = (Array.isArray(q) ? q[0] : q ?? "").slice(0, 80);
  const { orgId, papel } = await getContexto();
  const gestor = podeGerenciar(papel);
  const db = await createClient();

  const { data, error } = await db.from("ferramentas").select("*").eq("org_id", orgId).order("codigo");

  // Tabela ainda não existe: o migrador ainda não rodou neste banco.
  if (esquemaDesatualizado(error)) {
    return (
      <>
        <Cabecalho titulo={TITULO} />
        <EstadoVazio
          icone={<Database className="h-6 w-6" />}
          titulo="Falta preparar o banco"
          descricao={BANCO_DESATUALIZADO}
        />
      </>
    );
  }
  // Sem isto, uma falha na leitura apareceria como "nenhuma ferramenta cadastrada".
  if (error) throw new Error(error.message);

  const ferramentas = (data ?? []) as Ferramenta[];
  const { itens, unidades, porEstado } = totaisFerramentas(ferramentas);
  const atencao = porEstado.ruim + porEstado.inservivel;
  const sugestoes = {
    marcas: valoresUsados(ferramentas, "marca_modelo"),
    locais: valoresUsados(ferramentas, "localizacao"),
  };

  return (
    <>
      <Cabecalho
        titulo={TITULO}
        descricao="Todas as ferramentas da oficina, com patrimônio, quantidade, estado e local. Gere o PDF para conferir e assinar."
        acoes={
          gestor || itens > 0 ? (
            <>
              {itens > 0 && <GerarInventario gestor={gestor} />}
              {gestor && <DialogoFerramenta sugestoes={sugestoes} />}
            </>
          ) : undefined
        }
      />

      {itens === 0 ? (
        <EstadoVazio
          icone={<Toolbox className="h-6 w-6" />}
          titulo="Nenhuma ferramenta cadastrada"
          descricao={
            gestor
              ? "Cadastre as ferramentas da oficina para controlar quantidade, estado e local, e emitir o inventário em PDF."
              : "Quando o gestor cadastrar as ferramentas da oficina, elas aparecem aqui."
          }
          acao={gestor ? <BotaoPrimeiraFerramenta /> : undefined}
        />
      ) : (
        <>
          <div className="lista-escalonada mb-4 grid grid-cols-2 gap-2.5 sm:mb-6 sm:gap-3 xl:grid-cols-4">
            <Indicador rotulo="Itens" valor={numero(itens)} Icone={ListChecks} cor="text-marca-600 bg-marca-50" />
            <Indicador rotulo="Unidades" valor={numero(unidades)} Icone={Boxes} cor="text-slate-700 bg-slate-100" />
            <Indicador
              rotulo="Em bom estado"
              dica="Itens em estado novo ou bom"
              valor={numero(porEstado.novo + porEstado.bom)}
              Icone={CircleCheck}
              cor="text-emerald-600 bg-emerald-50"
            />
            <Indicador
              rotulo="Pedem atenção"
              dica="Itens em estado ruim ou inservível"
              valor={numero(atencao)}
              Icone={TriangleAlert}
              cor={atencao ? "text-red-600 bg-red-50" : "text-slate-500 bg-slate-100"}
            />
          </div>

          <ListaFerramentas ferramentas={ferramentas} gestor={gestor} buscaInicial={buscaInicial} key={buscaInicial} />
        </>
      )}
    </>
  );
}

function Indicador({
  rotulo,
  dica,
  valor,
  Icone,
  cor,
}: {
  rotulo: string;
  dica?: string;
  valor: string;
  Icone: React.ComponentType<{ className?: string }>;
  cor: string;
}) {
  return (
    <div className="card cartao-vivo flex min-w-0 items-center gap-2.5 p-3 sm:gap-3 sm:p-4" title={dica}>
      <span className={cn("flex h-9 w-9 shrink-0 items-center justify-center rounded-lg sm:h-10 sm:w-10 sm:rounded-xl", cor)}>
        <Icone className="h-[18px] w-[18px] sm:h-5 sm:w-5" />
      </span>
      <div className="min-w-0">
        <p className="truncate text-[11px] font-medium uppercase tracking-wide text-slate-500 sm:text-xs">{rotulo}</p>
        <p className="mt-0.5 truncate text-base font-semibold text-slate-900 sm:text-lg">{valor}</p>
      </div>
    </div>
  );
}
