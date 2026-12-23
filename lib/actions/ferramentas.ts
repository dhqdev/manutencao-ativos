"use server";

import { revalidatePath } from "next/cache";
import { getContexto } from "@/lib/session";
import { createClient } from "@/lib/db/server";
import {
  erroBanco,
  exigirId,
  idOpcional,
  mensagemErro,
  numero,
  opcao,
  texto,
  textoObrigatorio,
  type Resultado,
} from "@/lib/form";
import { ESTADOS_FERRAMENTA, LIMITE_TEXTO, type DadosInventario } from "@/lib/inventario-dados";
import { SEM_PERMISSAO, podeGerenciar } from "@/lib/permissoes";
import type { Ferramenta } from "@/lib/types";

const NAO_EXISTE = "Não encontrei essa ferramenta: ela pode ter sido excluída. Atualize a página.";

function ate<T extends string | null>(valor: T, limite: number, rotulo: string): T {
  if (valor && valor.length > limite) throw new Error(`${rotulo}: use até ${limite} caracteres.`);
  return valor;
}

/** Cadastra ou edita uma ferramenta. O código do item quem dá é o banco. */
export async function salvarFerramenta(
  fd: FormData,
): Promise<{ ok: true; codigo: number } | { ok: false; erro: string }> {
  try {
    const { orgId, papel } = await getContexto();
    if (!podeGerenciar(papel)) return { ok: false, erro: SEM_PERMISSAO };

    const id = idOpcional(fd, "id", "a ferramenta");
    const quantidade = numero(fd, "quantidade");
    if (quantidade === null || !Number.isInteger(quantidade) || quantidade < 1) {
      return { ok: false, erro: "A quantidade precisa ser um número inteiro, a partir de 1." };
    }

    const dados = {
      org_id: orgId,
      nome: ate(textoObrigatorio(fd, "nome", "o nome da ferramenta"), LIMITE_TEXTO.nome, "Nome"),
      patrimonio: ate(texto(fd, "patrimonio"), LIMITE_TEXTO.patrimonio, "Patrimônio"),
      quantidade,
      marca_modelo: ate(texto(fd, "marca_modelo"), LIMITE_TEXTO.marca_modelo, "Marca / modelo"),
      estado: opcao(texto(fd, "estado"), ESTADOS_FERRAMENTA, "bom", "o estado de conservação"),
      localizacao: ate(texto(fd, "localizacao"), LIMITE_TEXTO.localizacao, "Localização"),
      observacoes: ate(texto(fd, "observacoes"), LIMITE_TEXTO.observacoes, "Observações"),
    };

    const db = await createClient();
    const { data: salva, error } = await (
      id
        ? db.from("ferramentas").update(dados).eq("id", id).eq("org_id", orgId)
        : db.from("ferramentas").insert(dados)
    )
      .select("codigo")
      .maybeSingle();

    if (error) {
      if (error.code === "23505") return { ok: false, erro: "Já existe uma ferramenta com esse patrimônio." };
      return erroBanco(error);
    }
    if (!salva) return { ok: false, erro: NAO_EXISTE };

    revalidatePath("/ferramentas");
    return { ok: true, codigo: salva.codigo };
  } catch (e) {
    return { ok: false, erro: mensagemErro(e) };
  }
}

export async function excluirFerramenta(id: string): Promise<Resultado> {
  try {
    exigirId(id, "a ferramenta");
    const { orgId, papel } = await getContexto();
    if (!podeGerenciar(papel)) return { ok: false, erro: SEM_PERMISSAO };
    const db = await createClient();

    const { data: apagadas, error } = await db
      .from("ferramentas")
      .delete()
      .eq("id", id)
      .eq("org_id", orgId)
      .select("id");

    if (error) return erroBanco(error);
    if (!apagadas?.length) return { ok: false, erro: NAO_EXISTE };

    revalidatePath("/ferramentas");
    return { ok: true };
  } catch (e) {
    return { ok: false, erro: mensagemErro(e) };
  }
}

/**
 * Tudo que o documento imprime, lido na hora. O PDF não usa a lista da tela:
 * uma aba aberta desde ontem geraria, com data de hoje, um inventário velho
 * para a pessoa assinar.
 */
export async function carregarInventario(): Promise<
  { ok: true; inventario: DadosInventario } | { ok: false; erro: string }
> {
  try {
    const { orgId, organizacao: o } = await getContexto();
    const db = await createClient();
    const { data, error } = await db.from("ferramentas").select("*").eq("org_id", orgId).order("codigo");
    if (error) return erroBanco(error);

    return {
      ok: true,
      inventario: {
        empresa: { nome: o.nome, cnpj: o.cnpj, telefone: o.telefone, endereco: o.endereco },
        responsavel: o.responsavel_oficina ?? null,
        emitidoEm: new Date().toISOString(),
        ferramentas: (data ?? []) as Ferramenta[],
      },
    };
  } catch (e) {
    return { ok: false, erro: mensagemErro(e) };
  }
}

/** Guarda o responsável pela oficina para os próximos documentos. */
export async function salvarResponsavelOficina(nome: string): Promise<Resultado> {
  try {
    const { orgId, papel } = await getContexto();
    if (!podeGerenciar(papel)) return { ok: false, erro: SEM_PERMISSAO };

    const limpo = ate(String(nome ?? "").trim(), LIMITE_TEXTO.responsavel, "Responsável");
    const db = await createClient();
    const { data: alterada, error } = await db
      .from("organizacoes")
      .update({ responsavel_oficina: limpo || null })
      .eq("id", orgId)
      .select("id");

    if (error) return erroBanco(error);
    if (!alterada?.length) return { ok: false, erro: SEM_PERMISSAO };
    return { ok: true };
  } catch (e) {
    return { ok: false, erro: mensagemErro(e) };
  }
}
