// Teste ponta a ponta num Chromium de verdade, contra a stack no ar.
//   BASE_URL=https://manutencao.localhost node e2e.mjs
// Em caso de falha, salva print e HTML em testes/resultados/.
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { chromium } from "playwright";

const BASE = process.env.BASE_URL ?? "https://manutencao.localhost";
const sufixo = Date.now();
const GESTOR = { email: `gestor-${sufixo}@teste.com.br`, senha: "Senha-E2E-2026" };
const TECNICO = { email: `tecnico-${sufixo}@teste.com.br`, senha: "Tecnico-E2E-2026" };
const INTRUSO = { email: `intruso-${sufixo}@teste.com.br`, senha: "Intruso-2026" };
// Mesmos valores de testes/gerar-env-teste.sh (o migrador cria esse login).
const SUPERADMIN = {
  email: process.env.SUPERADMIN_EMAIL ?? "superadmin@teste.com.br",
  senha: process.env.SUPERADMIN_SENHA ?? "Superadmin-E2E-2026",
};

// PNG 1x1 e um PDF mínimo, gerados aqui (sem arquivos de apoio).
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);
const PDF = Buffer.from("%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n");

await mkdir("resultados", { recursive: true });
const navegador = await chromium.launch();
const contexto = await navegador.newContext({ ignoreHTTPSErrors: true, baseURL: BASE, locale: "pt-BR" });
const page = await contexto.newPage();
page.setDefaultTimeout(30_000);

const errosDoNavegador = [];
page.on("pageerror", (e) => errosDoNavegador.push(e.message));
page.on("console", (m) => m.type() === "error" && errosDoNavegador.push(m.text()));

let n = 0;
async function passo(nome, fn) {
  n++;
  process.stdout.write(`${String(n).padStart(2)}. ${nome} ... `);
  try {
    await fn();
    console.log("ok");
  } catch (e) {
    console.log("FALHOU");
    const base = `resultados/${String(n).padStart(2, "0")}`;
    await page.screenshot({ path: `${base}.png`, fullPage: true }).catch(() => {});
    await writeFile(`${base}.html`, await page.content().catch(() => "")).catch(() => {});
    console.error(`\nURL: ${page.url()}\n`, e);
    // O que a tela mostrava: campos inválidos, mensagens de erro e o diálogo aberto.
    const tela = await page
      .evaluate(() => ({
        invalidos: [...document.querySelectorAll(":invalid")]
          .filter((c) => c.name)
          .map((c) => `${c.name}: ${c.validationMessage}`),
        erros: [...document.querySelectorAll(".text-red-700, [role=alert]")].map((el) => el.textContent?.trim()),
        dialogo: document.querySelector("[role=dialog]")?.textContent?.replace(/\s+/g, " ").slice(0, 1500) ?? null,
      }))
      .catch(() => null);
    console.error("Tela no momento da falha:", JSON.stringify(tela, null, 2));
    if (errosDoNavegador.length) console.error("Erros no navegador:\n", errosDoNavegador.join("\n"));
    await navegador.close();
    process.exit(1);
  }
}

function verdade(condicao, mensagem) {
  if (!condicao) throw new Error(mensagem);
}

const respostaDeArquivo = (metodo) =>
  page.waitForResponse((r) => r.url().includes("/api/arquivos/") && r.request().method() === metodo);

/** Em /manutencoes, o histórico fica na segunda aba (a primeira é a das periódicas). */
async function abrirHistorico() {
  await page.getByRole("button", { name: /Histórico realizado/ }).first().click();
}

async function entrar(conta, destino = "**/dashboard") {
  await page.goto("/login");
  await page.fill("#email", conta.email);
  await page.fill("#senha", conta.senha);
  await page.click('button[type="submit"]');
  await page.waitForURL(destino);
}

await passo("cadastro de uma empresa nova cai no painel", async () => {
  await page.goto("/cadastro");
  await page.fill("#nome", "Gestor E2E");
  await page.fill("#empresa", "Oficina E2E");
  await page.fill("#email", GESTOR.email);
  await page.fill("#senha", GESTOR.senha);
  await page.fill("#confirmacao", GESTOR.senha);
  await page.click('button[type="submit"]');
  await page.waitForURL("**/dashboard");
  await page.getByText("Oficina E2E").first().waitFor();
});

await passo("cookie de sessão é httpOnly, Secure e __Host-", async () => {
  // O prefixo __Host- impede subdomínio de plantar cookie de sessão por cima.
  const cookie = (await contexto.cookies()).find((c) => c.name === "__Host-sessao");
  verdade(cookie, `sem cookie __Host-sessao: ${(await contexto.cookies()).map((c) => c.name).join(", ")}`);
  verdade(cookie.httpOnly && cookie.secure, `cookie inseguro: ${JSON.stringify(cookie)}`);
  // Quem ainda tem o cookie com o nome antigo continua logado (o proxy migra).
  await contexto.clearCookies({ name: "__Host-sessao" });
  await contexto.addCookies([{ name: "sessao", value: cookie.value, url: BASE, httpOnly: true, secure: true }]);
  await page.goto("/dashboard");
  await page.waitForURL("**/dashboard");
  const nomes = (await contexto.cookies()).map((c) => c.name);
  verdade(nomes.includes("__Host-sessao") && !nomes.includes("sessao"), `cookie antigo não migrou: ${nomes.join(", ")}`);
});

await passo("menu lateral recolhe, mostra a dica e lembra depois de recarregar", async () => {
  await page.goto("/dashboard");
  await page.getByRole("button", { name: "Recolher menu" }).click();
  const menu = page.getByRole("complementary", { name: "Menu lateral" });
  await menu.locator('a[href="/ativos"]').hover();
  await menu.getByText("Ativos", { exact: true }).last().waitFor();
  await page.reload();
  await page.getByRole("button", { name: "Expandir menu" }).click();
  await page.getByRole("button", { name: "Recolher menu" }).waitFor();
});

await passo("enfeites de datas comemorativas: agenda automática e desligar neste aparelho", async () => {
  await page.goto("/configuracoes");
  // A agenda é calculada (Páscoa e Carnaval mudam de ano para ano): sempre tem alguma data.
  await page.locator("[data-agenda-festas]").getByText(/^(Agora|Próximas): .+\d{2}\/\d{2}/).waitFor();
  const chave = page.getByRole("switch", { name: /Enfeites de datas comemorativas/ });
  const cookie = async () => (await contexto.cookies()).find((c) => c.name === "enfeites")?.value;
  verdade(await chave.isChecked(), "enfeites deveriam vir ligados");
  await page.locator("label", { hasText: "Enfeites de datas comemorativas" }).click();
  verdade((await cookie()) === "desligado", `cookie depois de desligar: ${await cookie()}`);
  await page.reload();
  verdade(!(await chave.isChecked()), "a escolha não ficou guardada");
  await page.locator("label", { hasText: "Enfeites de datas comemorativas" }).click();
  verdade((await cookie()) === "ligado", `cookie depois de religar: ${await cookie()}`);
});

await passo("as 6 categorias padrão existem", async () => {
  await page.goto("/ativos");
  const total = await page.locator('a[href^="/ativos/categoria/"]').count();
  verdade(total >= 6, `só ${total} links de categoria`);
});

await passo("cadastra um ativo com foto (upload para /api/arquivos)", async () => {
  await page.locator('a[href^="/ativos/categoria/"]').first().click();
  await page.waitForURL("**/ativos/categoria/**");
  await page.getByRole("button", { name: "Novo ativo" }).first().click();
  const dialogo = page.getByRole("dialog");
  await dialogo.locator('input[name="nome"]').fill("Trator E2E");
  await dialogo.locator('input[type="file"]').setInputFiles({ name: "foto.png", mimeType: "image/png", buffer: PNG });
  const envio = respostaDeArquivo("PUT");
  await dialogo.getByRole("button", { name: "Cadastrar ativo" }).click();
  verdade((await envio).status() === 201, `upload da foto: ${(await envio).status()}`);
  await dialogo.waitFor({ state: "detached" });
  await page.getByText("Trator E2E").first().waitFor();
});

await passo("a foto do ativo abre (link assinado)", async () => {
  await page.getByText("Trator E2E").first().click();
  await page.waitForURL(/\/ativos\/[0-9a-f-]{36}$/);
  // A miniatura da lista já usou o mesmo link (validade arredondada para a
  // hora cheia): a foto pode vir do cache, sem nova requisição. Por isso
  // confere a imagem na tela e baixa o link à parte.
  // A foto fica na aba "Dados do ativo" (não é a aba aberta por padrão).
  await page.getByRole("button", { name: /Dados do ativo/ }).first().click();
  const foto = page.locator('img[alt="Foto de Trator E2E"]');
  await foto.waitFor();
  await page.waitForFunction(() => {
    const i = document.querySelector('img[alt="Foto de Trator E2E"]');
    return i && i.complete && i.naturalWidth > 0;
  });
  const r = await page.request.get(await foto.getAttribute("src"));
  verdade(r.status() === 200, `foto: ${r.status()}`);
  verdade(r.headers()["content-type"] === "image/png", `tipo: ${r.headers()["content-type"]}`);
});

await passo("registra manutenção com anexo PDF", async () => {
  await page.goto("/manutencoes");
  await page.getByRole("button", { name: "Registrar manutenção" }).first().click();
  const dialogo = page.getByRole("dialog");
  const seletor = dialogo.locator('select[name="ativo_id"]');
  const valor = await seletor.evaluate((s) => [...s.options].find((o) => o.text.includes("Trator E2E"))?.value);
  verdade(valor, "o ativo não aparece na lista");
  await seletor.selectOption(valor);
  await dialogo.locator('textarea[name="descricao"], input[name="descricao"]').fill("Troca de óleo E2E");
  await dialogo.locator('input[type="file"]').setInputFiles({ name: "nota.pdf", mimeType: "application/pdf", buffer: PDF });
  // O anexo escolhido precisa aparecer na lista antes de salvar.
  await dialogo.getByText("nota.pdf").waitFor();
  const envio = respostaDeArquivo("PUT");
  await dialogo.locator('button[type="submit"]').click();
  verdade((await envio).status() === 201, `upload do anexo: ${(await envio).status()}`);
  await dialogo.waitFor({ state: "detached" });
  await abrirHistorico();
  await page.getByText("Troca de óleo E2E").first().waitFor();
});

await passo("o anexo baixa como PDF", async () => {
  await page.goto("/manutencoes");
  await abrirHistorico();
  // Os anexos aparecem ao expandir a manutenção.
  await page.getByRole("button", { name: "Ver detalhes" }).first().click();
  const link = page.locator('a[href*="/api/arquivos/"]').first();
  await link.waitFor({ state: "attached" });
  const r = await page.request.get(await link.getAttribute("href"));
  verdade(r.status() === 200, `anexo: ${r.status()}`);
  verdade(r.headers()["content-type"] === "application/pdf", `tipo: ${r.headers()["content-type"]}`);
});

await passo("histórico: busca e filtro pela URL, no banco, e planilha CSV", async () => {
  await page.goto(`/manutencoes?filtro=historico&q=${encodeURIComponent("óleo E2E")}`);
  await page.getByText("Troca de óleo E2E").first().waitFor();
  await page.goto("/manutencoes?filtro=historico&q=nada-com-isso");
  await page.getByText("Nenhuma manutenção encontrada com esses filtros.").waitFor();
  const r = await page.request.get(`/api/exportar/manutencoes?q=${encodeURIComponent("óleo E2E")}`);
  verdade(r.status() === 200, `csv: ${r.status()}`);
  verdade(/text\/csv/.test(r.headers()["content-type"] ?? ""), `tipo: ${r.headers()["content-type"]}`);
  verdade((await r.text()).includes("Troca de óleo E2E"), "a planilha não trouxe a manutenção");
});

await passo("busca global (Ctrl+K) acha o ativo e abre a ficha", async () => {
  await page.goto("/dashboard");
  // O atalho só existe depois de o React hidratar a tela: tecla apertada antes
  // disso se perde. Espera a rede assentar e tenta de novo se a busca não abriu.
  await page.waitForLoadState("networkidle");
  const caixa = page.getByPlaceholder("Buscar ativo, manutenção, pneu ou tela...");
  for (let i = 0; i < 5 && !(await caixa.isVisible()); i++) {
    await page.keyboard.press("Control+k");
    await caixa.waitFor({ timeout: 2000 }).catch(() => {});
  }
  verdade(await caixa.isVisible(), "Ctrl+K não abriu a busca global");
  await caixa.fill("Trator E2E");
  await page.getByRole("option", { name: /Trator E2E/ }).first().click();
  await page.waitForURL("**/ativos/**");
});

await passo("relatórios abrem", async () => {
  await page.goto("/relatorios");
  await page.getByRole("heading", { name: /Relatórios/ }).first().waitFor();
});

await passo("assistente abre e avisa que o Groq ainda não foi ligado", async () => {
  await page.goto("/assistente");
  await page.getByText("Assistente ainda não disponível").waitFor();
});

await passo("calendário e estoque abrem", async () => {
  for (const rota of ["/calendario", "/estoque", "/dashboard"]) {
    const r = await page.goto(rota);
    verdade(r.status() === 200, `${rota}: ${r.status()}`);
  }
});

await passo("ferramentas: cadastra em sequência, edita, busca e exclui", async () => {
  await page.goto("/ferramentas");
  await page.waitForLoadState("networkidle");
  await page.getByRole("button", { name: "Cadastrar primeira ferramenta" }).click();
  const dialogo = page.getByRole("dialog");
  const salvar = dialogo.getByRole("button", { name: "Cadastrar ferramenta", exact: true });
  await dialogo.locator('input[name="nome"]').pressSequentially("Torquímetro E2E");
  await dialogo.locator('input[name="patrimonio"]').pressSequentially("OF-E2E");
  await dialogo.locator('input[name="localizacao"]').pressSequentially("Armário E2E");
  await dialogo.getByRole("button", { name: "Salvar e cadastrar outra" }).click();
  // A tela vazia some por baixo, mas a janela fica para a próxima ferramenta.
  await dialogo.getByText("Torquímetro E2E entrou no inventário com o código 0001.").waitFor();
  await dialogo.locator('input[name="nome"]').pressSequentially("Descarte E2E");
  const local = await dialogo.locator('input[name="localizacao"]').inputValue();
  verdade(local === "Armário E2E", `a localização não ficou para a próxima: "${local}"`);

  // Patrimônio repetido é recusado sem apagar o que foi digitado.
  await dialogo.locator('input[name="patrimonio"]').pressSequentially("of-e2e");
  await salvar.click();
  await dialogo.getByText("Já existe uma ferramenta com esse patrimônio.").waitFor();
  const nome = await dialogo.locator('input[name="nome"]').inputValue();
  verdade(nome === "Descarte E2E", `o formulário se limpou depois do erro (nome: "${nome}")`);
  await dialogo.locator('input[name="patrimonio"]').fill("");
  await salvar.click();
  await dialogo.waitFor({ state: "detached" });

  const linha = (texto) => page.locator("table.tabela-erp tbody tr", { hasText: texto });
  await linha("Torquímetro E2E").getByRole("button", { name: "Editar ferramenta" }).click();
  await dialogo.locator('input[name="quantidade"]').fill("3");
  await dialogo.locator('select[name="estado"]').selectOption("regular");
  await dialogo.locator('button[type="submit"]').click();
  await dialogo.waitFor({ state: "detached" });
  await linha("Torquímetro E2E").getByText("Regular", { exact: true }).waitFor();

  await page.locator("[data-busca]").fill("descarte");
  await linha("Torquímetro E2E").waitFor({ state: "detached" });
  await linha("Descarte E2E").getByRole("button", { name: "Excluir ferramenta" }).click();
  await dialogo.getByRole("button", { name: "Excluir", exact: true }).click();
  await page.getByText("Nenhuma ferramenta com esses filtros.").waitFor();
  await page.getByRole("button", { name: "Limpar filtros" }).click();
  await linha("Torquímetro E2E").waitFor();
});

await passo("ferramentas: inventário em PDF, com o responsável guardado para o próximo", async () => {
  await page.goto("/ferramentas");
  await page.waitForLoadState("networkidle");
  const dialogo = page.getByRole("dialog");
  const responsavel = dialogo.locator('input[name="responsavel"]');
  await page.getByRole("button", { name: "Gerar PDF" }).click();
  await dialogo.getByText("1 item · 3 unidades").waitFor();
  await responsavel.pressSequentially("Responsável E2E");
  const [arquivo] = await Promise.all([
    page.waitForEvent("download"),
    dialogo.getByRole("button", { name: "Baixar PDF" }).click(),
  ]);
  verdade(/^inventario-ferramentas-oficina-e2e-[\d-]+\.pdf$/.test(arquivo.suggestedFilename()), arquivo.suggestedFilename());
  const conteudo = await readFile(await arquivo.path());
  verdade(conteudo.subarray(0, 5).toString() === "%PDF-", "o arquivo baixado não é um PDF");
  await dialogo.waitFor({ state: "detached" });
  await page.getByRole("button", { name: "Gerar PDF" }).click();
  await responsavel.waitFor();
  verdade((await responsavel.inputValue()) === "Responsável E2E", "o nome do responsável não ficou guardado");
});

await passo("gestor cria acesso para um técnico", async () => {
  await page.goto("/equipe");
  await page.getByRole("button", { name: "Nova pessoa" }).click();
  const form = page.locator("form").filter({ has: page.locator('input[placeholder="Nome da pessoa"]') });
  await form.locator('input[name="nome"]').fill("Técnico E2E");
  await form.locator('input[name="email"]').fill(TECNICO.email);
  await form.locator('input[name="senha"]').fill(TECNICO.senha);
  await form.getByRole("button", { name: "Criar acesso" }).click();
  await page.getByText("Acesso pronto").waitFor();
});

await passo("gestor não consegue pôr o superadmin na equipe (nem trocar a senha dele)", async () => {
  await page.goto("/equipe");
  await page.getByRole("button", { name: "Nova pessoa" }).click();
  const form = page.locator("form").filter({ has: page.locator('input[placeholder="Nome da pessoa"]') });
  await form.locator('input[name="nome"]').fill("Superadmin intruso");
  await form.locator('input[name="email"]').fill(SUPERADMIN.email);
  await form.locator('input[name="senha"]').fill("Qualquer-2026");
  await form.getByRole("button", { name: "Criar acesso" }).click();
  await page.getByText("Nenhum usuário com este e-mail").first().waitFor();
  await page.goto("/equipe");
  await page.getByText("Técnico E2E").first().waitFor();
  verdade((await page.getByText(SUPERADMIN.email).count()) === 0, "o superadmin entrou na equipe da empresa!");
  // O login que a empresa criou continua administrável por ela.
  await page.getByRole("button", { name: "Gerar nova senha" }).first().waitFor();
});

await passo("equipe mostra o técnico, o último acesso e filtra pela busca", async () => {
  await page.goto("/equipe");
  await page.getByText("Técnico E2E").first().waitFor();
  await page.getByText("Nunca entrou").first().waitFor();
  await page.getByRole("searchbox", { name: "Buscar na equipe" }).fill("ninguem-com-esse-nome");
  await page.getByText("Ninguém encontrado").waitFor();
});

await passo("sair encerra a sessão", async () => {
  await page.goto("/auth/sair");
  await page.waitForURL("**/login");
  const r = await page.goto("/dashboard");
  verdade(page.url().includes("/login"), `continuou logado: ${page.url()} (${r?.status()})`);
});

await passo("senha errada é recusada", async () => {
  await page.goto("/login");
  await page.fill("#email", TECNICO.email);
  await page.fill("#senha", "senha-errada");
  await page.click('button[type="submit"]');
  await page.getByText("E-mail ou senha incorretos.").waitFor();
});

await passo("técnico entra e vê a manutenção da empresa", async () => {
  await entrar(TECNICO);
  await page.getByText("Oficina E2E").first().waitFor();
  await page.goto("/manutencoes");
  await abrirHistorico();
  await page.getByText("Troca de óleo E2E").first().waitFor();
});

await passo("técnico vê as ferramentas e gera o PDF, mas não cadastra nem exclui", async () => {
  await page.goto("/ferramentas");
  await page.locator("table.tabela-erp").getByText("Torquímetro E2E").waitFor();
  await page.getByRole("button", { name: "Gerar PDF" }).waitFor();
  for (const nome of ["Nova ferramenta", "Editar ferramenta", "Excluir ferramenta"]) {
    verdade((await page.getByRole("button", { name: nome }).count()) === 0, `técnico vê o botão "${nome}"`);
  }
});

await passo("trocar a senha pede a atual; /nova-senha sem o link do e-mail não abre", async () => {
  await page.goto("/nova-senha");
  await page.waitForURL("**/configuracoes");
  const form = page.locator("form").filter({ has: page.locator('input[name="senha_atual"]') });
  await form.locator('input[name="senha_atual"]').fill("nao-e-a-senha");
  await form.locator('input[name="senha"]').fill("Outra-Senha-2026");
  await form.locator('input[name="confirmacao"]').fill("Outra-Senha-2026");
  await form.getByRole("button", { name: "Alterar senha" }).click();
  await page.getByText("A senha atual não confere.").waitFor();
  // Com erro o formulário não se limpa sozinho (enviarSemLimpar): antes o
  // React 19 apagava tudo o que tinha sido digitado.
  const novaSenha = await form.locator('input[name="senha"]').inputValue();
  verdade(novaSenha === "Outra-Senha-2026", `o formulário se limpou depois do erro (senha nova: "${novaSenha}")`);
});

await passo("outra empresa não enxerga os dados da primeira", async () => {
  await page.goto("/auth/sair");
  await page.goto("/cadastro");
  await page.fill("#nome", "Intruso");
  await page.fill("#empresa", "Empresa Intrusa");
  await page.fill("#email", INTRUSO.email);
  await page.fill("#senha", INTRUSO.senha);
  await page.fill("#confirmacao", INTRUSO.senha);
  await page.click('button[type="submit"]');
  await page.waitForURL("**/dashboard");
  await page.goto("/manutencoes");
  verdade((await page.getByText("Troca de óleo E2E").count()) === 0, "vazou manutenção de outra empresa!");
  await page.goto("/ferramentas");
  await page.getByText("Nenhuma ferramenta cadastrada").waitFor();
  verdade((await page.getByText("Torquímetro E2E").count()) === 0, "vazou ferramenta de outra empresa!");
});

await passo("usuário comum não vê o console do superadmin", async () => {
  verdade((await page.locator('a[href^="/admin"]').count()) === 0, "link do console apareceu para usuário comum");
  // A tela é transmitida aos poucos (loading.tsx): o status HTTP já saiu 200
  // quando a página chama notFound(). Confere o conteúdo, não o status.
  await page.goto("/admin");
  await page.getByText("Página não encontrada").first().waitFor();
  verdade((await page.getByText("Console do superadmin").count()) === 0, "usuário comum abriu o console!");
  verdade((await page.getByText(GESTOR.email).count()) === 0, "console vazou a lista de usuários!");
});

await passo("conta que já existe vira convite; sem e-mail confirmado não entra na equipe", async () => {
  await page.goto("/auth/sair");
  await entrar(GESTOR);
  await page.goto("/equipe");
  await page.getByRole("button", { name: "Nova pessoa" }).click();
  const form = page.locator("form").filter({ has: page.locator('input[placeholder="Nome da pessoa"]') });
  await form.locator('input[name="nome"]').fill("Intruso");
  await form.locator('input[name="email"]').fill(INTRUSO.email);
  await form.getByRole("button", { name: "Criar acesso" }).click();
  await page.getByText("mandamos um convite").waitFor();
  await page.goto("/equipe");
  await page.locator(`[data-convite-pendente="${INTRUSO.email}"]`).waitFor();
  // O intruso (e-mail nunca confirmado) vê o convite, mas não consegue aceitar.
  await page.goto("/auth/sair");
  await entrar(INTRUSO);
  const convite = page.locator('[data-convite="Oficina E2E"]');
  await convite.getByText("confirme antes o seu e-mail").waitFor();
  verdade((await convite.getByRole("button", { name: "Aceitar" }).count()) === 0, "aceitar apareceu sem e-mail confirmado");
  await convite.getByRole("button", { name: "Recusar" }).click();
  await convite.waitFor({ state: "detached" });
  await page.goto("/manutencoes");
  verdade((await page.getByText("Troca de óleo E2E").count()) === 0, "o intruso entrou na empresa pelo convite!");
});

await passo("superadmin (da stack) entra direto na gerência de usuários, sem acesso ao sistema", async () => {
  await page.goto("/auth/sair");
  await entrar(SUPERADMIN, "**/admin");
  await page.getByRole("heading", { name: "Usuários", exact: true }).waitFor();
  await page.locator(`li[data-usuario="${GESTOR.email}"]`).waitFor();
  // As seções ficam no menu lateral (antes eram abas no topo).
  for (const secao of ["Clientes e uso", "Assinaturas", "Integrações e backup", "Versão e atualização"]) {
    await page.getByRole("navigation", { name: "Console", exact: true }).getByRole("link", { name: secao }).waitFor();
  }
  // O sistema das empresas devolve o superadmin ao console.
  await page.goto("/dashboard");
  await page.waitForURL("**/admin");
  verdade((await page.locator('a[href="/dashboard"]').count()) === 0, "console mostrou o menu do sistema");
});

await passo("console: bloco da versão do sistema com o atualizador", async () => {
  await page.getByRole("navigation", { name: "Console", exact: true }).getByRole("link", { name: "Versão e atualização" }).click();
  await page.waitForURL("**/admin/sistema");
  await page.getByRole("heading", { name: "Versão do sistema" }).waitFor();
  const versao = (await page.locator("[data-versao-atual]").textContent())?.trim();
  verdade(/^v\d{4}\.\d{2}\.\d{2}-\d+$/.test(versao ?? ""), `versão no ar fora do padrão: ${versao}`);
  // O serviço atualizador da stack manda sinal de vida: sem ele aparece o aviso.
  verdade((await page.getByText("não está rodando na stack").count()) === 0, "painel diz que o atualizador não está na stack");
});

await passo("console: detalhe do usuário troca o papel na empresa", async () => {
  await page.goto("/admin");
  await page.locator(`li[data-usuario="${TECNICO.email}"] button`).click();
  const detalhe = page.locator(`[data-detalhe="${TECNICO.email}"]`);
  const papel = detalhe.getByLabel("Papel em Oficina E2E");
  await papel.selectOption("leitor");
  await page.waitForLoadState("networkidle");
  // Depois do refresh o valor vem do banco: se a troca não gravou, volta a Técnico.
  await page.reload();
  await page.locator(`li[data-usuario="${TECNICO.email}"] button`).click();
  verdade((await papel.inputValue()) === "leitor", "papel não mudou para Leitor");
  await papel.selectOption("tecnico");
  await page.waitForLoadState("networkidle");
  await page.keyboard.press("Escape");
});

await passo("console: \"Entrar como\" abre a conta do usuário sem senha e volta ao console", async () => {
  await page.goto("/admin");
  await page.locator(`li[data-usuario="${GESTOR.email}"] button`).click();
  await page.locator(`[data-detalhe="${GESTOR.email}"]`).getByRole("button", { name: "Entrar como", exact: true }).click();
  // Motivo obrigatório: fica no registro e a empresa vê na tela Equipe.
  // Digitado letra a letra (não .fill): pega campo que perde o foco a cada tecla.
  await page.locator('input[name="motivo"]').pressSequentially("Teste E2E: conferir relatório");
  await page.getByRole("button", { name: "Entrar na conta" }).click();
  await page.waitForURL("**/dashboard");
  await page.locator(`[data-entrar-como="${GESTOR.email}"]`).waitFor();
  // Dados da empresa dele aparecem (a sessão é a do usuário, com o RLS dele).
  await page.goto("/manutencoes");
  // A lista fica numa aba escondida (histórico): basta estar no DOM.
  await page.getByText("Troca de óleo E2E").first().waitFor({ state: "attached" });
  // A senha é da pessoa: dentro da conta dela o superadmin não troca.
  await page.goto("/configuracoes");
  const senha = page.locator("form").filter({ has: page.locator('input[name="senha_atual"]') });
  await senha.locator('input[name="senha_atual"]').fill(GESTOR.senha);
  await senha.locator('input[name="senha"]').fill("Tomada-Pelo-Admin-2026");
  await senha.locator('input[name="confirmacao"]').fill("Tomada-Pelo-Admin-2026");
  await senha.getByRole("button", { name: "Alterar senha" }).click();
  await page.getByText(/não dá para trocar senhas/).first().waitFor();
  // A empresa vê que o suporte entrou e por quê.
  await page.goto("/equipe");
  await page.locator("[data-acessos-suporte]").getByText("Teste E2E: conferir relatório").waitFor();
  await page.getByRole("button", { name: "Voltar ao console" }).click();
  await page.waitForURL("**/admin");
  await page.getByRole("heading", { name: "Usuários", exact: true }).waitFor();
  // Depois de voltar, o sistema das empresas o devolve ao console de novo.
  await page.goto("/dashboard");
  await page.waitForURL("**/admin");
});

await passo("console: uso de cada cliente (arquivos e banco) e WhatsApp", async () => {
  // Endereço antigo da aba continua valendo (vira a página da seção).
  await page.goto("/admin?aba=clientes");
  await page.waitForURL("**/admin/clientes");
  const linha = page.locator('li[data-cliente="Oficina E2E"]');
  await linha.waitFor();
  // A Oficina E2E tem uma foto e um PDF: o espaço não pode ser zero.
  await linha.getByText(/[1-9]\d* arquivo\(s\)/).waitFor();
  verdade(!/^0 B$/.test((await linha.locator("[data-uso-total]").textContent())?.trim() ?? ""), "uso zerado");
  await linha.locator('[data-whatsapp="desligado"]').waitFor();
});

await passo("console: aba Integrações guarda a chave do Groq sem devolvê-la à tela", async () => {
  const chave = "gsk_e2eTesteDeChaveFalsa0000abcd";
  await page.goto("/admin/integracoes");
  // O cartão do backup também tem Salvar/Remover: tudo dentro do cartão do Groq.
  const groq = page.locator("section", { has: page.getByRole("heading", { name: "Groq · assistente de IA" }) });
  await groq.locator('input[name="chave"]').fill(chave);
  await groq.getByRole("button", { name: "Salvar", exact: true }).click();
  await page.getByText("Chave salva terminando em").waitFor();
  await page.getByText("…abcd").waitFor();
  verdade(!(await page.content()).includes(chave), "a chave inteira apareceu na página");
  // Modelo padrão vem escolhido na lista (o antigo llama foi desligado pelo Groq).
  verdade((await groq.locator("select").inputValue()) === "openai/gpt-oss-120b", "modelo padrão errado");
  await groq.getByRole("button", { name: "Remover", exact: true }).click();
  await page.getByRole("button", { name: "Excluir", exact: true }).click();
  await page.getByText("Chave salva terminando em").waitFor({ state: "detached" });
});

await passo("console: integrações com o backup (serviço no ar e backup agora)", async () => {
  await page.goto("/admin/integracoes");
  const cartao = page.locator("[data-cartao-backup]");
  await cartao.waitFor();
  // O serviço backup da stack manda sinal de vida a cada 15 s.
  await cartao.locator('[data-backup-servico="online"]').waitFor({ timeout: 60_000 });
  const ids = page.locator("[data-backup-id]");
  const antes = (await ids.count()) > 0 ? await ids.first().getAttribute("data-backup-id") : null;
  await page.getByRole("button", { name: "Fazer backup agora" }).click();
  // Ele pega o pedido, faz o dump e conta de volta; a tela recarrega sozinha.
  await page.waitForFunction(
    (anterior) => {
      const li = document.querySelector("[data-backup-id]");
      return !!li && li.getAttribute("data-backup-id") !== anterior && li.getAttribute("data-backup-estado") === "ok";
    },
    antes,
    { timeout: 120_000 },
  );
  // Sem credenciais o B2 fica desligado e o formulário pede tudo.
  await cartao.getByText("Não configurado").waitFor();
});

await passo("assinatura: Pix no console, empresa vencida bloqueia, comprovante libera na hora, conferência e bloqueio à mão", async () => {
  await page.goto("/admin/assinaturas");
  // Formulários com ação no cliente: só depois de a tela hidratar.
  await page.waitForLoadState("networkidle");
  const cobranca = page.locator("section", { has: page.getByRole("heading", { name: "Pix da assinatura" }) });
  await cobranca.locator('input[name="chave"]').fill("pix-e2e@teste.com.br");
  await cobranca.locator('input[name="nome"]').fill("Fulano E2E");
  await cobranca.locator('input[name="cidade"]').fill("São Paulo");
  await cobranca.locator('input[name="valor"]').fill("49,90");
  await cobranca.getByRole("button", { name: "Salvar", exact: true }).click();
  await cobranca.getByText("Cobrança ligada").waitFor();
  // Vencimento da Oficina E2E 10 dias atrás: passou da tolerância (3 dias).
  const linha = page.locator('li[data-empresa-assinatura="Oficina E2E"]');
  await linha.locator('input[type="date"]').fill(new Date(Date.now() - 10 * 864e5).toISOString().slice(0, 10));
  await linha.getByRole("button", { name: "Salvar" }).click();
  await linha.getByText("Bloqueada", { exact: true }).waitFor();

  // O gestor só consegue abrir a tela de Assinatura, com o QR e o copia e cola.
  await page.goto("/auth/sair");
  await entrar(GESTOR, "**/assinatura");
  await page.locator("[data-bloqueio]").waitFor();
  await page.locator("[data-qr-pix] svg").waitFor();
  // A tela diz que anexar o comprovante é obrigatório.
  await page.locator("[data-passos-pagamento]").getByText(/Anexe o comprovante: é obrigatório/).waitFor();
  const pix = await page.locator("textarea[data-pix]").inputValue();
  verdade(pix.startsWith("000201") && pix.includes("br.gov.bcb.pix") && pix.includes("540549.90"), `Pix estranho: ${pix}`);
  await page.goto("/manutencoes");
  await page.waitForURL("**/assinatura");
  await page.waitForLoadState("networkidle");
  await page.locator("[data-comprovante-arquivo]").setInputFiles({ name: "comprovante.png", mimeType: "image/png", buffer: PNG });
  await page.getByRole("button", { name: "Enviar comprovante" }).click();
  await page.locator("[data-comprovante-enviado]").waitFor();
  const historico = page.locator("[data-historico-assinatura]");
  // Sem aprovação: anexou, já vale (pago na hora) e as telas voltam a abrir.
  await historico.getByText("Pago", { exact: true }).waitFor();
  await historico.getByText(/Pago até/).waitFor();
  await page.goto("/manutencoes");
  await page.waitForURL("**/manutencoes");

  // O superadmin vê o comprovante ali mesmo e marca como falso: desfaz o mês e bloqueia.
  await page.goto("/auth/sair");
  await entrar(SUPERADMIN, "**/admin");
  await page.goto("/admin/assinaturas");
  await page.waitForLoadState("networkidle");
  const recebido = page.locator('[data-comprovantes="Recebidos"] li[data-comprovante="Oficina E2E"]').first();
  await recebido.getByText(/Liberou na hora/).waitFor();
  await recebido.getByRole("button", { name: "Ver comprovante" }).click();
  await page.locator("[data-visualizador-comprovante] img").waitFor();
  // Do próprio visualizador já dá para marcar como falso.
  await page.locator("[role=dialog]").getByRole("button", { name: "Comprovante falso" }).click();
  // Motivo já vem preenchido e "bloquear" já vem marcado.
  await page.getByRole("button", { name: "Desfazer e bloquear" }).click();
  const empresa = page.locator('li[data-empresa-assinatura="Oficina E2E"]');
  await empresa.getByText("Bloqueada por você").waitFor();
  await recebido.getByText("Recusado", { exact: true }).waitFor();

  // A empresa cai na tela de Assinatura com o aviso; comprovante novo espera o superadmin.
  await page.goto("/auth/sair");
  await entrar(GESTOR, "**/assinatura");
  await page.locator("[data-bloqueio]").getByText(/bloqueado pelo administrador do sistema: Comprovante falso/).waitFor();
  await page.waitForLoadState("networkidle");
  await page.locator("[data-comprovante-arquivo]").setInputFiles({ name: "comprovante-2.png", mimeType: "image/png", buffer: PNG });
  await page.getByRole("button", { name: "Enviar comprovante" }).click();
  await page.locator("[data-comprovante-enviado]").waitFor();
  await page.locator("[data-historico-assinatura]").getByText("Em análise", { exact: true }).waitFor();
  await page.goto("/manutencoes");
  await page.waitForURL("**/assinatura");

  // O menu do console avisa; Liberar dá o mês e tira o bloqueio.
  await page.goto("/auth/sair");
  await entrar(SUPERADMIN, "**/admin");
  await page.locator('[data-contador-menu="conferir"]').first().waitFor();
  await page.goto("/admin/assinaturas");
  await page.waitForLoadState("networkidle");
  await page.locator('[data-comprovantes="Esperando você"] li[data-comprovante="Oficina E2E"]').getByRole("button", { name: "Liberar" }).click();
  await empresa.getByRole("button", { name: "Bloquear acesso" }).waitFor();

  // Bloqueio à mão direto na empresa (sem comprovante) e desbloqueio.
  await empresa.getByRole("button", { name: "Bloquear acesso" }).click();
  await page.locator('input[name="motivo_bloqueio"]').pressSequentially("Teste E2E de bloqueio");
  await page.getByRole("button", { name: "Bloquear agora" }).click();
  await empresa.getByText("Bloqueada por você").waitFor();
  await empresa.getByRole("button", { name: "Desbloquear" }).click();
  await empresa.getByRole("button", { name: "Bloquear acesso" }).waitFor();
  // Plano e dia fixo do vencimento: a data vai para o dia escolhido.
  await empresa.getByLabel("Plano de Oficina E2E", { exact: true }).selectOption("3");
  await empresa.getByLabel("Dia do vencimento de Oficina E2E", { exact: true }).selectOption("10");
  verdade((await empresa.getByLabel("Vencimento de Oficina E2E", { exact: true }).inputValue()).endsWith("-10"), "vencimento não foi para o dia 10");
  await empresa.getByRole("button", { name: "Salvar" }).click();
  await empresa.getByText(/Trimestral, vence todo dia 10/).waitFor();

  // Desbloqueada e com o período liberado, a empresa volta a entrar normalmente.
  await page.goto("/auth/sair");
  await entrar(GESTOR);

  // Desliga a cobrança para o resto do teste.
  await page.goto("/auth/sair");
  await entrar(SUPERADMIN, "**/admin");
  await page.goto("/admin/assinaturas");
  await page.waitForLoadState("networkidle");
  await page.getByRole("button", { name: "Desligar cobrança" }).click();
  await page.getByText("Desligada", { exact: true }).waitFor();
});

await passo("superadmin bloqueia um usuário e ele não entra mais", async () => {
  await page.goto("/admin");
  await page.locator(`li[data-usuario="${INTRUSO.email}"] button`).click();
  const detalhe = page.locator(`[data-detalhe="${INTRUSO.email}"]`);
  await detalhe.getByRole("button", { name: "Bloquear", exact: true }).click();
  await detalhe.getByRole("button", { name: "Desbloquear", exact: true }).waitFor();
  await page.keyboard.press("Escape");
  await page.locator(`li[data-usuario="${INTRUSO.email}"]`).getByText("Bloqueado").first().waitFor();
  await page.goto("/auth/sair");
  await page.goto("/login");
  await page.fill("#email", INTRUSO.email);
  await page.fill("#senha", INTRUSO.senha);
  await page.click('button[type="submit"]');
  await page.getByText(/acesso foi bloqueado/).waitFor();
});

await passo("muitas tentativas de login bloqueiam", async () => {
  await page.goto("/auth/sair");
  for (let i = 0; i < 9; i++) {
    await page.goto("/login");
    await page.fill("#email", GESTOR.email);
    await page.fill("#senha", `errada-${i}`);
    await page.click('button[type="submit"]');
    await page.locator("text=/incorretos|Muitas tentativas/").first().waitFor();
  }
  await page.getByText(/Muitas tentativas/).first().waitFor();
});

const graves = errosDoNavegador.filter((e) => !/favicon|Failed to load resource: the server responded with a status of 4/.test(e));
if (graves.length) console.log("\nAvisos do navegador:\n" + graves.join("\n"));

await navegador.close();
console.log(`\n${n} passos ok.`);
