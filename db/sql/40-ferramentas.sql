-- ============================================================================
--  INVENTÁRIO DE FERRAMENTAS – OFICINA
--  Aplicado pelo migrador depois de 30-superadmin.sql. Idempotente.
--
--  Cada ferramenta da oficina com patrimônio, quantidade, marca/modelo, estado
--  de conservação, local e observações. A tela /ferramentas cadastra, edita,
--  exclui e gera o PDF do inventário, que é conferido e assinado à mão.
--
--  A ordem importa: vem antes de 45 (a busca global lê esta tabela), de 50
--  (trava da quantidade) e de 79 (auditoria do "Entrar como", que põe o
--  gatilho em toda tabela com org_id).
-- ============================================================================

-- Do melhor para o pior: é a ordem em que a tela mostra as opções.
do $$ begin
  create type public.estado_ferramenta as enum ('novo', 'bom', 'regular', 'ruim', 'inservivel');
exception when duplicate_object then null; end $$;

create table if not exists public.ferramentas (
  id           uuid primary key default gen_random_uuid(),
  org_id       uuid not null references public.organizacoes (id) on delete cascade,
  codigo       int not null,                       -- nº do item no inventário; quem dá é o gatilho
  nome         text not null,
  patrimonio   text,                               -- plaqueta/etiqueta; nem toda ferramenta tem
  quantidade   int not null default 1,
  marca_modelo text,
  estado       public.estado_ferramenta not null default 'bom',
  localizacao  text,                               -- painel, armário, gaveta, carrinho...
  observacoes  text,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

-- O índice do código começa por org_id: serve também às consultas por empresa.
create unique index if not exists uq_ferramentas_codigo
  on public.ferramentas (org_id, codigo);
-- "OF-12" e "of-12" são a mesma plaqueta. Sem patrimônio não entra na regra.
create unique index if not exists uq_ferramentas_patrimonio
  on public.ferramentas (org_id, lower(patrimonio)) where patrimonio is not null;

drop trigger if exists trg_ferramentas_updated on public.ferramentas;
create trigger trg_ferramentas_updated before update on public.ferramentas
  for each row execute function public.set_updated_at();

-- Código do item -------------------------------------------------------------
-- Último código usado em cada empresa. Fica guardado, em vez de calcular
-- max(codigo) + 1, porque um código não pode voltar: apagada a última
-- ferramenta, o número dela iria para a próxima cadastrada, e um inventário já
-- impresso e assinado passaria a apontar para outra coisa.
-- O prefixo sistema_ é de propósito: é controle interno, então não entra na
-- auditoria do "Entrar como" (cada cadastro contaria como duas alterações).
create table if not exists public.sistema_ferramentas_codigo (
  org_id uuid primary key references public.organizacoes (id) on delete cascade,
  ultimo int not null
);

-- Só o gatilho abaixo mexe aqui.
alter table public.sistema_ferramentas_codigo enable row level security;
revoke all on public.sistema_ferramentas_codigo from public, anon, authenticated, service_role;

create or replace function public.numerar_ferramenta()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'UPDATE' then
    new.codigo := old.codigo;  -- o código acompanha a ferramenta para sempre
    return new;
  end if;

  -- O upsert segura a linha da empresa até o fim da transação: dois cadastros
  -- ao mesmo tempo ficam um atrás do outro em vez de pegar o mesmo número.
  -- Se o RLS recusar a ferramenta, a transação desfaz isto junto.
  insert into public.sistema_ferramentas_codigo as c (org_id, ultimo)
  values (new.org_id, 1)
  on conflict (org_id) do update set ultimo = c.ultimo + 1
  returning c.ultimo into new.codigo;

  return new;
end;
$$;

revoke execute on function public.numerar_ferramenta() from public, anon, authenticated;

drop trigger if exists trg_ferramentas_codigo on public.ferramentas;
create trigger trg_ferramentas_codigo before insert or update on public.ferramentas
  for each row execute function public.numerar_ferramenta();

-- Quem vê e quem mexe --------------------------------------------------------
-- Toda a equipe consulta (e emite o PDF); só proprietário e gestor cadastram,
-- editam e excluem, como no cadastro de ativos e de pneus.
grant select, insert, update, delete on public.ferramentas to authenticated;

alter table public.ferramentas enable row level security;

drop policy if exists ferramentas_select on public.ferramentas;
drop policy if exists ferramentas_insert on public.ferramentas;
drop policy if exists ferramentas_update on public.ferramentas;
drop policy if exists ferramentas_delete on public.ferramentas;

create policy ferramentas_select on public.ferramentas for select to authenticated
  using (org_id in (select public.user_org_ids()));
create policy ferramentas_insert on public.ferramentas for insert to authenticated
  with check (org_id in (select public.user_admin_org_ids()));
create policy ferramentas_update on public.ferramentas for update to authenticated
  using (org_id in (select public.user_admin_org_ids()))
  with check (org_id in (select public.user_admin_org_ids()));
create policy ferramentas_delete on public.ferramentas for delete to authenticated
  using (org_id in (select public.user_admin_org_ids()));

-- Responsável pela oficina ---------------------------------------------------
-- Nome impresso no inventário. Fica na empresa para ninguém digitar a cada
-- emissão; a policy org_update já limita a troca a proprietário e gestor.
alter table public.organizacoes add column if not exists responsavel_oficina text;

notify pgrst, 'reload schema';
