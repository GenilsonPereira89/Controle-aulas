/* ======================================
   CONTROLE DE AULAS
   Integração com Google Sheets + Apps Script
====================================== */

const URL_APPS_SCRIPT = "https://script.google.com/macros/s/AKfycbw2Q1bLYUfMWLSWNDJ4boV3_EbTx96oq2Kpfi6ua5nD-f-ZXN8YwotyXrAI2p375_cHmA/exec";
let alunos = [];
let aulas = [];
let pacotes = [];

let tipoLancamento = "aula";
let relatorioAtual = null;

// Controle de seleção em lote por grupo de aluno dentro do mês (chave: "YYYY-MM|alunoId")
const gruposSelecaoAtivos = new Set();
const itensSelecionadosChaves = new Set();

/* ======================================
   FUNÇÕES GERAIS, DATAS E STATUS
====================================== */

function chaveSelecaoItem(entidade, id) {
  return `${entidade}:${String(id)}`;
}

function chaveGrupoAlunoMes(mesChave, alunoId) {
  return `${mesChave}|${String(alunoId)}`;
}

function normalizarStatus(status) {
  const valor = String(status || "").trim().toLowerCase();
  if (valor === "pago" || valor === "quitado") return "pago";
  return "pendente";
}

function rotuloStatus(status) {
  return normalizarStatus(status) === "pago" ? "✅ Pago" : "⏳ Pendente";
}

function moeda(valor) {
  return Number(valor || 0).toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL"
  });
}

function escapar(texto) {
  return String(texto ?? "").replace(/[&<>"']/g, caractere => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[caractere]);
}

function corrigirData(data) {
  if (!data) return null;
  if (data instanceof Date) {
    return isNaN(data.getTime()) ? null : new Date(data.getFullYear(), data.getMonth(), data.getDate());
  }

  const texto = String(data).trim();

  // Formato AAAA-MM-DD (ou ISO com horário, ex.: 2026-12-01T03:00:00.000Z)
  const isoMatch = texto.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (isoMatch) {
    const d = new Date(
      Number(isoMatch[1]),
      Number(isoMatch[2]) - 1,
      Number(isoMatch[3])
    );
    return isNaN(d.getTime()) ? null : d;
  }

  // Formato DD/MM/AAAA
  const brMatch = texto.match(/^(\d{2})\/(\d{2})\/(\d{4})/);
  if (brMatch) {
    const d = new Date(
      Number(brMatch[3]),
      Number(brMatch[2]) - 1,
      Number(brMatch[1])
    );
    return isNaN(d.getTime()) ? null : d;
  }

  return null;
}

function formatarData(data) {
  if (!data) return "-";
  const d = corrigirData(data);
  if (d) {
    const dia = String(d.getDate()).padStart(2, "0");
    const mes = String(d.getMonth() + 1).padStart(2, "0");
    const ano = d.getFullYear();
    return `${dia}/${mes}/${ano}`;
  }
  return String(data);
}

function formatarHora(hora) {
  if (!hora) return "-";
  const texto = String(hora).trim();

  // Se já estiver no formato HH:MM ou HH:MM:SS simples
  const simples = texto.match(/^(\d{1,2}):(\d{2})(?::\d{2})?$/);
  if (simples) {
    return `${simples[1].padStart(2, "0")}:${simples[2]}`;
  }

  // Se vier como ISO/Date do Sheets (ex.: 1899-12-30T17:23:28.000Z)
  const d = new Date(texto);
  if (!isNaN(d.getTime())) {
    return d.toLocaleTimeString("pt-BR", {
      timeZone: "America/Sao_Paulo",
      hour: "2-digit",
      minute: "2-digit"
    });
  }

  return texto;
}

function chaveMes(data) {
  const d = corrigirData(data);
  if (!d) return "";
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

function chaveMesAtual() {
  const hoje = new Date();
  return `${hoje.getFullYear()}-${String(hoje.getMonth() + 1).padStart(2, "0")}`;
}

function nomeMes(numero) {
  const meses = [
    "Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho",
    "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"
  ];
  return meses[numero];
}

function nomeDia(numero) {
  const dias = [
    "Domingo", "Segunda-feira", "Terça-feira",
    "Quarta-feira", "Quinta-feira", "Sexta-feira", "Sábado"
  ];
  return dias[numero];
}

function nomeAluno(id) {
  const aluno = alunos.find(a => String(a.id) === String(id));
  return aluno ? aluno.nome : "Aluno não encontrado";
}

function dataHojeISO() {
  const agora = new Date();
  const ano = agora.getFullYear();
  const mes = String(agora.getMonth() + 1).padStart(2, "0");
  const dia = String(agora.getDate()).padStart(2, "0");
  return `${ano}-${mes}-${dia}`;
}

function mostrarNotificacao(mensagem, tipo = "") {
  const notificacao = document.createElement("div");
  notificacao.className = "notificacao " + tipo;
  notificacao.textContent = mensagem;
  document.body.appendChild(notificacao);

  setTimeout(() => {
    notificacao.style.opacity = "0";
    notificacao.style.transform = "translateY(-10px)";
  }, 2500);

  setTimeout(() => {
    notificacao.remove();
  }, 3000);
}

/* ======================================
   COMUNICAÇÃO COM GOOGLE SHEETS
====================================== */

async function chamarAPI(dados) {
  const resposta = await fetch(URL_APPS_SCRIPT, {
    method: "POST",
    headers: {
      "Content-Type": "text/plain;charset=utf-8"
    },
    body: JSON.stringify(dados)
  });

  const texto = await resposta.text();
  try {
    return JSON.parse(texto);
  } catch (erro) {
    console.error(texto);
    throw new Error("Resposta inválida do servidor.");
  }
}

async function carregarTudo() {
  const carregando = document.getElementById("carregando");
  try {
    if (carregando) carregando.style.display = "block";

    const resposta = await fetch(URL_APPS_SCRIPT + "?acao=listar");
    if (!resposta.ok) throw new Error("Erro ao acessar a planilha.");

    const dados = await resposta.json();
    alunos = Array.isArray(dados.alunos) ? dados.alunos : [];
    aulas = Array.isArray(dados.aulas) ? dados.aulas : [];
    pacotes = Array.isArray(dados.pacotes) ? dados.pacotes : [];

    atualizarTela();
  } catch (erro) {
    console.error(erro);
    mostrarNotificacao("Erro ao carregar dados da planilha.", "erro");
  } finally {
    if (carregando) carregando.style.display = "none";
  }
}

/* ======================================
   CABEÇALHO
====================================== */

function atualizarData() {
  const hoje = new Date();

  document.getElementById("dia-semana-hoje").textContent =
    hoje.toLocaleDateString("pt-BR", { weekday: "long" });

  document.getElementById("data-hoje").textContent =
    hoje.toLocaleDateString("pt-BR", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric"
    });

  document.getElementById("mes-ano-hoje").textContent =
    hoje.toLocaleDateString("pt-BR", {
      month: "long",
      year: "numeric"
    });
}

/* ======================================
   NAVEGAÇÃO
====================================== */

document.querySelectorAll(".menu-btn").forEach(botao => {
  botao.addEventListener("click", () => {
    document.querySelectorAll(".menu-btn").forEach(b => b.classList.remove("ativo"));
    document.querySelectorAll(".pagina").forEach(pagina => pagina.classList.remove("ativa"));

    botao.classList.add("ativo");
    document.getElementById("pagina-" + botao.dataset.pagina).classList.add("ativa");

    atualizarTela();
  });
});

/* ======================================
   RESUMO (SOMENTE MÊS VIGENTE)
====================================== */

function atualizarResumo() {
  const mesAtual = chaveMesAtual();

  document.getElementById("totalAlunos").textContent = alunos.length;

  const aulasMesVigente = aulas.filter(a => chaveMes(a.data) === mesAtual);
  const pacotesMesVigente = pacotes.filter(p => chaveMes(p.inicio) === mesAtual);

  document.getElementById("totalAulas").textContent = aulasMesVigente.length;

  const somaAulas = aulasMesVigente.reduce(
    (soma, aula) => soma + Number(aula.valor || 0), 0
  );

  const somaPacotes = pacotesMesVigente.reduce(
    (soma, pacote) => soma + Number(pacote.valor || 0), 0
  );

  document.getElementById("totalValores").textContent =
    moeda(somaAulas + somaPacotes);
}

/* ======================================
   CADASTRO DE ALUNOS
====================================== */

const formAluno = document.getElementById("formAluno");
const btnSalvarAluno = document.getElementById("btnSalvarAluno");

formAluno.addEventListener("submit", async function(e) {
  e.preventDefault();

  const id = document.getElementById("alunoId").value;
  const nome = document.getElementById("nomeAluno").value.trim();

  if (!nome) return;

  try {
    btnSalvarAluno.disabled = true;

    const resultado = await chamarAPI({
      acao: id ? "editar" : "adicionar",
      entidade: "aluno",
      id: id || undefined,
      nome
    });

    if (!resultado.sucesso) {
      throw new Error(resultado.mensagem || "Erro ao salvar aluno.");
    }

    mostrarNotificacao(id ? "Aluno atualizado!" : "Aluno salvo com sucesso!");
    cancelarEdicaoAluno();
    await carregarTudo();
  } catch (erro) {
    console.error(erro);
    mostrarNotificacao(erro.message, "erro");
  } finally {
    btnSalvarAluno.disabled = false;
  }
});

function editarAluno(id) {
  const aluno = alunos.find(a => String(a.id) === String(id));
  if (!aluno) return;

  document.getElementById("alunoId").value = aluno.id;
  document.getElementById("nomeAluno").value = aluno.nome;
  document.getElementById("tituloAluno").textContent = "Editar aluno";
  document.getElementById("btnSalvarAluno").textContent = "💾 Atualizar aluno";
  document.getElementById("btnCancelarAluno").hidden = false;
  document.getElementById("nomeAluno").focus();
}

function cancelarEdicaoAluno() {
  formAluno.reset();
  document.getElementById("alunoId").value = "";
  document.getElementById("tituloAluno").textContent = "Cadastrar aluno";
  document.getElementById("btnSalvarAluno").textContent = "💾 Salvar aluno";
  document.getElementById("btnCancelarAluno").hidden = true;
}

document.getElementById("btnCancelarAluno")
  .addEventListener("click", cancelarEdicaoAluno);

function perguntarExclusaoAluno(nome, totalVinculados) {
  return new Promise(resolve => {
    const overlay = document.createElement("div");
    overlay.className = "modal-overlay";
    overlay.innerHTML = `
      <div class="modal-caixa">
        <h3>Excluir ${escapar(nome)}?</h3>
        <p>Este aluno possui <strong>${totalVinculados} lançamento(s)</strong> vinculado(s). Como deseja prosseguir?</p>
        <div class="modal-acoes">
          <button type="button" class="btn-excluir" id="btnModalApagarTudo">
            🗑️ Apagar tudo (aluno + aulas/pacotes)
          </button>
          <button type="button" class="btn-editar" id="btnModalManterAulas">
            📂 Excluir só o aluno e manter aulas
          </button>
          <button type="button" class="btn-cancelar" id="btnModalCancelar">
            ✖ Cancelar
          </button>
        </div>
      </div>
    `;

    const fechar = (escolha) => {
      overlay.remove();
      resolve(escolha);
    };

    overlay.querySelector("#btnModalApagarTudo").addEventListener("click", () => fechar("tudo"));
    overlay.querySelector("#btnModalManterAulas").addEventListener("click", () => fechar("manter"));
    overlay.querySelector("#btnModalCancelar").addEventListener("click", () => fechar("cancelar"));

    overlay.addEventListener("click", (e) => {
      if (e.target === overlay) fechar("cancelar");
    });

    document.body.appendChild(overlay);
  });
}

async function excluirAluno(id) {
  const aluno = alunos.find(a => String(a.id) === String(id));
  const nome = aluno ? aluno.nome : "este aluno";

  const aulasDoAluno = aulas.filter(a => String(a.alunoId) === String(id));
  const pacotesDoAluno = pacotes.filter(p => String(p.alunoId) === String(id));
  const totalVinculados = aulasDoAluno.length + pacotesDoAluno.length;

  let apagarLancamentos = false;

  if (totalVinculados > 0) {
    const escolha = await perguntarExclusaoAluno(nome, totalVinculados);
    if (escolha === "cancelar") return;
    apagarLancamentos = (escolha === "tudo");
  } else {
    if (!confirm(`Deseja realmente excluir ${nome}?`)) return;
  }

  const carregando = document.getElementById("carregando");

  try {
    if (carregando) {
      carregando.style.display = "block";
      carregando.textContent = "🔄 Excluindo registros na planilha...";
    }

    if (apagarLancamentos) {
      for (const aula of aulasDoAluno) {
        const resAula = await chamarAPI({
          acao: "excluir",
          entidade: "aula",
          id: aula.id
        });
        if (!resAula.sucesso) {
          throw new Error(resAula.mensagem || "Erro ao excluir aula vinculada.");
        }
        itensSelecionadosChaves.delete(chaveSelecaoItem("aula", aula.id));
      }

      for (const pacote of pacotesDoAluno) {
        const resPacote = await chamarAPI({
          acao: "excluir",
          entidade: "pacote",
          id: pacote.id
        });
        if (!resPacote.sucesso) {
          throw new Error(resPacote.mensagem || "Erro ao excluir pacote vinculado.");
        }
        itensSelecionadosChaves.delete(chaveSelecaoItem("pacote", pacote.id));
      }
    }

    const resultado = await chamarAPI({
      acao: "excluir",
      entidade: "aluno",
      id
    });

    if (!resultado.sucesso) {
      throw new Error(resultado.mensagem || "Erro ao excluir aluno.");
    }

    mostrarNotificacao(
      apagarLancamentos
        ? "Aluno e lançamentos vinculados excluídos!"
        : "Aluno excluído e lançamentos mantidos!"
    );
    await carregarTudo();
  } catch (erro) {
    console.error(erro);
    mostrarNotificacao(erro.message, "erro");
  } finally {
    if (carregando) {
      carregando.style.display = "none";
      carregando.textContent = "🔄 Sincronizando com a planilha...";
    }
  }
}

function renderizarAlunos() {
  const lista = document.getElementById("listaAlunos");

  if (!alunos.length) {
    lista.innerHTML = '<div class="vazio">Nenhum aluno cadastrado.</div>';
    return;
  }

  lista.innerHTML = alunos
    .slice()
    .sort((a, b) => String(a.nome).localeCompare(String(b.nome), "pt-BR"))
    .map(aluno => `
      <div class="item-lista">
        <div class="item-info">
          <strong>👤 ${escapar(aluno.nome)}</strong>
          <span>Aluno cadastrado</span>
        </div>

        <div class="item-acoes">
          <button class="btn-editar" onclick="editarAluno('${aluno.id}')">
            ✏️ Editar
          </button>
          <button class="btn-excluir" onclick="excluirAluno('${aluno.id}')">
            🗑️ Excluir
          </button>
        </div>
      </div>
    `).join("");
}

/* ======================================
   ATUALIZAR SELETORES DE ALUNOS
====================================== */

function atualizarSeletores() {
  const campos = [
    document.getElementById("alunoAula"),
    document.getElementById("alunoPacote"),
    document.getElementById("alunoRelatorio")
  ];

  campos.forEach(campo => {
    const valorAtual = campo.value;
    campo.innerHTML = '<option value="">Selecione o aluno</option>';

    alunos
      .slice()
      .sort((a, b) => String(a.nome).localeCompare(String(b.nome), "pt-BR"))
      .forEach(aluno => {
        const opcao = document.createElement("option");
        opcao.value = aluno.id;
        opcao.textContent = aluno.nome;
        campo.appendChild(opcao);
      });

    if (alunos.some(a => String(a.id) === String(valorAtual))) {
      campo.value = valorAtual;
    }
  });
}

/* ======================================
   TIPO DE LANÇAMENTO
====================================== */

function selecionarTipoLancamento(tipo) {
  tipoLancamento = tipo;

  document.querySelectorAll(".tipo-btn").forEach(b => {
    b.classList.toggle("ativo", b.dataset.tipo === tipo);
  });

  document.getElementById("formAula").hidden = tipo !== "aula";
  document.getElementById("formPacote").hidden = tipo !== "pacote";
}

document.querySelectorAll(".tipo-btn").forEach(botao => {
  botao.addEventListener("click", () => {
    cancelarEdicaoAula();
    cancelarEdicaoPacote();
    selecionarTipoLancamento(botao.dataset.tipo);
  });
});

/* ======================================
   LANÇAR / EDITAR AULA AVULSA
====================================== */

document.getElementById("dataAula").value = dataHojeISO();

const formAula = document.getElementById("formAula");
const btnSalvarAula = document.getElementById("btnSalvarAula");

formAula.addEventListener("submit", async function(e) {
  e.preventDefault();

  const id = document.getElementById("aulaId").value;
  const alunoId = document.getElementById("alunoAula").value;
  const data = document.getElementById("dataAula").value;
  const hora = document.getElementById("horaAula").value;
  const valor = Number(document.getElementById("valorAula").value);
  const status = normalizarStatus(document.getElementById("statusAula").value);
  const observacao = document.getElementById("obsAula").value.trim();

  if (!alunoId) {
    mostrarNotificacao("Selecione um aluno.", "erro");
    return;
  }

  if (isNaN(valor) || valor <= 0) {
    mostrarNotificacao("Informe um valor válido para a aula.", "erro");
    return;
  }

  try {
    btnSalvarAula.disabled = true;

    const resultado = await chamarAPI({
      acao: id ? "editar" : "adicionar",
      entidade: "aula",
      id: id || undefined,
      alunoId,
      data,
      hora,
      valor,
      status,
      observacao
    });

    if (!resultado.sucesso) {
      throw new Error(resultado.mensagem || "Erro ao salvar aula.");
    }

    mostrarNotificacao(id ? "Aula atualizada!" : "Aula registrada com sucesso!");
    cancelarEdicaoAula();
    await carregarTudo();
  } catch (erro) {
    console.error(erro);
    mostrarNotificacao(erro.message, "erro");
  } finally {
    btnSalvarAula.disabled = false;
  }
});

function editarAula(id) {
  const aula = aulas.find(a => String(a.id) === String(id));
  if (!aula) return;

  const d = corrigirData(aula.data);
  const dataISO = d
    ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`
    : aula.data;

  const horaFormatada = formatarHora(aula.hora);

  selecionarTipoLancamento("aula");
  document.getElementById("aulaId").value = aula.id;
  document.getElementById("alunoAula").value = aula.alunoId;
  document.getElementById("dataAula").value = dataISO;
  document.getElementById("horaAula").value = /^\d{2}:\d{2}$/.test(horaFormatada) ? horaFormatada : "";
  document.getElementById("valorAula").value = aula.valor;
  document.getElementById("statusAula").value = normalizarStatus(aula.status);
  document.getElementById("obsAula").value = aula.observacao || "";

  document.getElementById("tituloLancamento").textContent = "Editar aula";
  btnSalvarAula.textContent = "💾 Atualizar aula";
  document.getElementById("btnCancelarAula").hidden = false;

  document.getElementById("boxFormLancamento").scrollIntoView({ behavior: "smooth" });
}

function cancelarEdicaoAula() {
  formAula.reset();
  document.getElementById("aulaId").value = "";
  document.getElementById("dataAula").value = dataHojeISO();
  document.getElementById("statusAula").value = "pendente";
  document.getElementById("tituloLancamento").textContent = "Novo lançamento";
  btnSalvarAula.textContent = "💾 Salvar aula";
  document.getElementById("btnCancelarAula").hidden = true;
}

document.getElementById("btnCancelarAula")
  .addEventListener("click", cancelarEdicaoAula);

/* ======================================
   CADASTRAR / EDITAR PACOTE
====================================== */

const formPacote = document.getElementById("formPacote");
const btnSalvarPacote = document.getElementById("btnSalvarPacote");

formPacote.addEventListener("submit", async function(e) {
  e.preventDefault();

  const id = document.getElementById("pacoteId").value;
  const alunoId = document.getElementById("alunoPacote").value;
  const inicio = document.getElementById("inicioPacote").value;
  const fim = document.getElementById("fimPacote").value;
  const valor = Number(document.getElementById("valorPacote").value);
  const status = normalizarStatus(document.getElementById("statusPacote").value);
  const observacao = document.getElementById("obsPacote").value.trim();

  if (!alunoId) {
    mostrarNotificacao("Selecione um aluno.", "erro");
    return;
  }

  if (fim < inicio) {
    mostrarNotificacao("A data final não pode ser anterior à inicial.", "erro");
    return;
  }

  if (isNaN(valor) || valor <= 0) {
    mostrarNotificacao("Informe um valor válido para o pacote.", "erro");
    return;
  }

  try {
    btnSalvarPacote.disabled = true;

    const resultado = await chamarAPI({
      acao: id ? "editar" : "adicionar",
      entidade: "pacote",
      id: id || undefined,
      alunoId,
      inicio,
      fim,
      valor,
      status,
      observacao
    });

    if (!resultado.sucesso) {
      throw new Error(resultado.mensagem || "Erro ao salvar pacote.");
    }

    mostrarNotificacao(id ? "Pacote atualizado!" : "Pacote cadastrado com sucesso!");
    cancelarEdicaoPacote();
    await carregarTudo();
  } catch (erro) {
    console.error(erro);
    mostrarNotificacao(erro.message, "erro");
  } finally {
    btnSalvarPacote.disabled = false;
  }
});

function editarPacote(id) {
  const pacote = pacotes.find(p => String(p.id) === String(id));
  if (!pacote) return;

  const dIni = corrigirData(pacote.inicio);
  const dFim = corrigirData(pacote.fim);
  const iniISO = dIni
    ? `${dIni.getFullYear()}-${String(dIni.getMonth() + 1).padStart(2, "0")}-${String(dIni.getDate()).padStart(2, "0")}`
    : pacote.inicio;
  const fimISO = dFim
    ? `${dFim.getFullYear()}-${String(dFim.getMonth() + 1).padStart(2, "0")}-${String(dFim.getDate()).padStart(2, "0")}`
    : pacote.fim;

  selecionarTipoLancamento("pacote");
  document.getElementById("pacoteId").value = pacote.id;
  document.getElementById("alunoPacote").value = pacote.alunoId;
  document.getElementById("inicioPacote").value = iniISO;
  document.getElementById("fimPacote").value = fimISO;
  document.getElementById("valorPacote").value = pacote.valor;
  document.getElementById("statusPacote").value = normalizarStatus(pacote.status);
  document.getElementById("obsPacote").value = pacote.observacao || "";

  document.getElementById("tituloLancamento").textContent = "Editar pacote";
  btnSalvarPacote.textContent = "💾 Atualizar pacote";
  document.getElementById("btnCancelarPacote").hidden = false;

  document.getElementById("boxFormLancamento").scrollIntoView({ behavior: "smooth" });
}

function cancelarEdicaoPacote() {
  formPacote.reset();
  document.getElementById("pacoteId").value = "";
  document.getElementById("statusPacote").value = "pendente";
  document.getElementById("tituloLancamento").textContent = "Novo lançamento";
  btnSalvarPacote.textContent = "💾 Salvar pacote";
  document.getElementById("btnCancelarPacote").hidden = true;
}

document.getElementById("btnCancelarPacote")
  .addEventListener("click", cancelarEdicaoPacote);

/* ======================================
   STATUS INDIVIDUAL E EM LOTE
====================================== */

function montarPayloadStatus(entidade, item, novoStatus) {
  return entidade === "aula"
    ? {
        acao: "editar",
        entidade: "aula",
        id: item.id,
        alunoId: item.alunoId,
        data: item.data,
        hora: item.hora,
        valor: Number(item.valor || 0),
        status: novoStatus,
        observacao: item.observacao || ""
      }
    : {
        acao: "editar",
        entidade: "pacote",
        id: item.id,
        alunoId: item.alunoId,
        inicio: item.inicio,
        fim: item.fim,
        valor: Number(item.valor || 0),
        status: novoStatus,
        observacao: item.observacao || ""
      };
}

async function alternarStatusLancamento(entidade, id) {
  const lista = entidade === "aula" ? aulas : pacotes;
  const item = lista.find(r => String(r.id) === String(id));
  if (!item) return;

  const novoStatus = normalizarStatus(item.status) === "pago" ? "pendente" : "pago";

  try {
    const resultado = await chamarAPI(montarPayloadStatus(entidade, item, novoStatus));
    if (!resultado.sucesso) {
      throw new Error(resultado.mensagem || "Erro ao atualizar status.");
    }

    mostrarNotificacao(
      novoStatus === "pago" ? "Marcado como Pago!" : "Marcado como Pendente!"
    );
    await carregarTudo();
  } catch (erro) {
    console.error(erro);
    mostrarNotificacao(erro.message, "erro");
  }
}

function alternarModoSelecaoGrupo(grupoChave) {
  if (gruposSelecaoAtivos.has(grupoChave)) {
    gruposSelecaoAtivos.delete(grupoChave);
    const container = document.querySelector(`[data-grupo-selecao="${CSS.escape(grupoChave)}"]`);
    if (container) {
      container.querySelectorAll(".check-lancamento").forEach(chk => {
        itensSelecionadosChaves.delete(chk.dataset.itemChave);
      });
    }
  } else {
    gruposSelecaoAtivos.add(grupoChave);
  }
  renderizarLancamentosPorMes();
}

function alternarSelecaoItem(itemChave) {
  if (itensSelecionadosChaves.has(itemChave)) {
    itensSelecionadosChaves.delete(itemChave);
  } else {
    itensSelecionadosChaves.add(itemChave);
  }
  renderizarLancamentosPorMes();
}

function selecionarTodosDoGrupo(grupoChave, marcar) {
  const container = document.querySelector(`[data-grupo-selecao="${CSS.escape(grupoChave)}"]`);
  if (!container) return;

  container.querySelectorAll(".check-lancamento").forEach(chk => {
    const chave = chk.dataset.itemChave;
    if (marcar) {
      itensSelecionadosChaves.add(chave);
    } else {
      itensSelecionadosChaves.delete(chave);
    }
  });
  renderizarLancamentosPorMes();
}

async function aplicarStatusEmLote(grupoChave, novoStatus) {
  const container = document.querySelector(`[data-grupo-selecao="${CSS.escape(grupoChave)}"]`);
  if (!container) return;

  const checkboxes = Array.from(container.querySelectorAll(".check-lancamento:checked"));
  if (!checkboxes.length) {
    mostrarNotificacao("Selecione pelo menos um lançamento.", "erro");
    return;
  }

  const carregando = document.getElementById("carregando");
  const rotuloAcao = novoStatus === "pago" ? "Pago" : "Pendente";

  if (!confirm(`Deseja marcar ${checkboxes.length} lançamento(s) selecionado(s) como ${rotuloAcao}?`)) {
    return;
  }

  try {
    if (carregando) {
      carregando.style.display = "block";
      carregando.textContent = `🔄 Atualizando ${checkboxes.length} lançamento(s) para ${rotuloAcao}...`;
    }

    for (const chk of checkboxes) {
      const entidade = chk.dataset.entidade;
      const id = chk.dataset.id;
      const lista = entidade === "aula" ? aulas : pacotes;
      const item = lista.find(r => String(r.id) === String(id));
      if (!item) continue;

      const resultado = await chamarAPI(montarPayloadStatus(entidade, item, novoStatus));
      if (!resultado.sucesso) {
        throw new Error(resultado.mensagem || "Erro ao atualizar um dos lançamentos.");
      }
      itensSelecionadosChaves.delete(chk.dataset.itemChave);
    }

    gruposSelecaoAtivos.delete(grupoChave);
    mostrarNotificacao(`${checkboxes.length} lançamento(s) marcado(s) como ${rotuloAcao}!`);
    await carregarTudo();
  } catch (erro) {
    console.error(erro);
    mostrarNotificacao(erro.message, "erro");
  } finally {
    if (carregando) {
      carregando.style.display = "none";
      carregando.textContent = "🔄 Sincronizando com a planilha...";
    }
  }
}

async function excluirLancamento(entidade, id) {
  if (!confirm("Deseja realmente excluir este lançamento?")) return;

  try {
    const resultado = await chamarAPI({
      acao: "excluir",
      entidade,
      id
    });

    if (!resultado.sucesso) {
      throw new Error(resultado.mensagem || "Erro ao excluir.");
    }

    itensSelecionadosChaves.delete(chaveSelecaoItem(entidade, id));
    mostrarNotificacao("Lançamento excluído!");
    await carregarTudo();
  } catch (erro) {
    console.error(erro);
    mostrarNotificacao(erro.message, "erro");
  }
}

async function excluirMesInteiro(mesChave, tituloMes) {
  const aulasDoMes = aulas.filter(a => (chaveMes(a.data) || "sem-data") === mesChave);
  const pacotesDoMes = pacotes.filter(p => (chaveMes(p.inicio) || "sem-data") === mesChave);
  const totalItens = aulasDoMes.length + pacotesDoMes.length;

  if (!totalItens) {
    mostrarNotificacao("Não há lançamentos neste mês para excluir.", "erro");
    return;
  }

  const confirmado = confirm(
    `ATENÇÃO: Deseja excluir TODOS os ${totalItens} lançamento(s) de ${tituloMes}?\n` +
    `Essa ação removerá os registros da planilha e não poderá ser desfeita.`
  );
  if (!confirmado) return;

  const carregando = document.getElementById("carregando");

  try {
    if (carregando) {
      carregando.style.display = "block";
      carregando.textContent = `🔄 Excluindo ${totalItens} lançamento(s) de ${tituloMes}...`;
    }

    for (const aula of aulasDoMes) {
      const resAula = await chamarAPI({
        acao: "excluir",
        entidade: "aula",
        id: aula.id
      });
      if (!resAula.sucesso) {
        throw new Error(resAula.mensagem || "Erro ao excluir aula do mês.");
      }
      itensSelecionadosChaves.delete(chaveSelecaoItem("aula", aula.id));
    }

    for (const pacote of pacotesDoMes) {
      const resPacote = await chamarAPI({
        acao: "excluir",
        entidade: "pacote",
        id: pacote.id
      });
      if (!resPacote.sucesso) {
        throw new Error(resPacote.mensagem || "Erro ao excluir pacote do mês.");
      }
      itensSelecionadosChaves.delete(chaveSelecaoItem("pacote", pacote.id));
    }

    mostrarNotificacao(`Todos os lançamentos de ${tituloMes} foram excluídos!`);
    await carregarTudo();
  } catch (erro) {
    console.error(erro);
    mostrarNotificacao(erro.message, "erro");
  } finally {
    if (carregando) {
      carregando.style.display = "none";
      carregando.textContent = "🔄 Sincronizando com a planilha...";
    }
  }
}

/* ======================================
   LANÇAMENTOS AGRUPADOS POR MÊS / ANO
   E SEPARADOS POR ALUNO (A-Z)
====================================== */

function renderizarLancamentosPorMes() {
  const container = document.getElementById("timelineLancamentos");

  // Preserva quais meses estavam abertos antes de re-renderizar
  const mesesAbertos = new Set(
    Array.from(container.querySelectorAll(".mes-bloco:not(.fechado)"))
      .map(el => el.dataset.mesChave)
      .filter(Boolean)
  );

  container.innerHTML = "";

  const todosRegistros = [
    ...aulas.map(a => ({
      ...a,
      entidade: "aula",
      tipoLabel: "Aula avulsa",
      dataReferencia: a.data,
      statusNormalizado: normalizarStatus(a.status),
      nomeAlunoLabel: nomeAluno(a.alunoId)
    })),
    ...pacotes.map(p => ({
      ...p,
      entidade: "pacote",
      tipoLabel: "Pacote",
      dataReferencia: p.inicio,
      statusNormalizado: normalizarStatus(p.status),
      nomeAlunoLabel: nomeAluno(p.alunoId)
    }))
  ];

  if (!todosRegistros.length) {
    container.innerHTML = `
      <div class="lista-container">
        <div class="vazio">Nenhum lançamento realizado ainda.</div>
      </div>
    `;
    return;
  }

  // 1. Agrupar por YYYY-MM
  const gruposMes = {};
  todosRegistros.forEach(reg => {
    const chave = chaveMes(reg.dataReferencia) || "sem-data";
    if (!gruposMes[chave]) gruposMes[chave] = [];
    gruposMes[chave].push(reg);
  });

  const mesesOrdenados = Object.keys(gruposMes).sort().reverse();

  mesesOrdenados.forEach((mesChave) => {
    const listaMes = gruposMes[mesChave];
    const primeiraData = corrigirData(listaMes[0].dataReferencia);
    const tituloMes = primeiraData
      ? `${nomeMes(primeiraData.getMonth())} de ${primeiraData.getFullYear()}`
      : "Sem data definida";
    const totalMes = listaMes.reduce((acc, item) => acc + Number(item.valor || 0), 0);

    // 2. Dentro do mês, agrupar por aluno
    const gruposAluno = {};
    listaMes.forEach(reg => {
      const chaveAluno = `${reg.nomeAlunoLabel}__${reg.alunoId}`;
      if (!gruposAluno[chaveAluno]) {
        gruposAluno[chaveAluno] = {
          alunoId: reg.alunoId,
          nome: reg.nomeAlunoLabel,
          itens: []
        };
      }
      gruposAluno[chaveAluno].itens.push(reg);
    });

    // Ordenar alunos em ordem alfabética (A -> Z)
    const alunosOrdenados = Object.values(gruposAluno).sort((a, b) =>
      String(a.nome).localeCompare(String(b.nome), "pt-BR")
    );

    const bloco = document.createElement("div");
    const deveAbrir = mesesAbertos.has(mesChave);
    bloco.className = deveAbrir ? "mes-bloco" : "mes-bloco fechado";
    bloco.dataset.mesChave = mesChave;

    const cabecalho = document.createElement("button");
    cabecalho.type = "button";
    cabecalho.className = "mes-cabecalho";
    cabecalho.innerHTML = `
      <span class="mes-esquerda">
        <span>📅</span>
        <span>${tituloMes}</span>
        <span class="mes-badge">${alunosOrdenados.length} ${alunosOrdenados.length === 1 ? "aluno" : "alunos"} • ${listaMes.length} ${listaMes.length === 1 ? "lançamento" : "lançamentos"}</span>
      </span>
      <span class="mes-direita">
        <span class="mes-total-topo">${moeda(totalMes)}</span>
        <span class="mes-seta">⌄</span>
      </span>
    `;

    cabecalho.addEventListener("click", () => {
      bloco.classList.toggle("fechado");
    });

    const conteudoMes = document.createElement("div");
    conteudoMes.className = "mes-conteudo";

    const subgruposHtml = alunosOrdenados.map(grupoAluno => {
      const grupoChave = chaveGrupoAlunoMes(mesChave, grupoAluno.alunoId);
      const selecaoAtiva = gruposSelecaoAtivos.has(grupoChave);

      const itensOrdenados = grupoAluno.itens.slice().sort((a, b) => {
        const da = corrigirData(a.dataReferencia);
        const db = corrigirData(b.dataReferencia);
        if (da && db && da.getTime() !== db.getTime()) {
          return da - db;
        }
        return formatarHora(a.hora).localeCompare(formatarHora(b.hora));
      });

      const totalAlunoMes = itensOrdenados.reduce(
        (acc, item) => acc + Number(item.valor || 0), 0
      );

      let qtdSelecionadosGrupo = 0;
      let valorSelecionadosGrupo = 0;

      const cartoesHtml = itensOrdenados.map(reg => {
        const detalhe = reg.entidade === "aula"
          ? `${formatarData(reg.data)} às ${escapar(formatarHora(reg.hora))}`
          : `${formatarData(reg.inicio)} até ${formatarData(reg.fim)}`;

        const fnEditar = reg.entidade === "aula"
          ? `editarAula('${reg.id}')`
          : `editarPacote('${reg.id}')`;

        const isPago = reg.statusNormalizado === "pago";
        const textoBotaoStatus = isPago ? "⏳ Pendente" : "✅ Pago";
        const itemChave = chaveSelecaoItem(reg.entidade, reg.id);
        const marcado = itensSelecionadosChaves.has(itemChave);

        if (selecaoAtiva && marcado) {
          qtdSelecionadosGrupo += 1;
          valorSelecionadosGrupo += Number(reg.valor || 0);
        }

        return `
          <div class="item-lista item-lancamento ${selecaoAtiva && marcado ? "item-selecionado" : ""}">
            <div class="item-info">
              <div class="linha-titulo-status">
                ${selecaoAtiva ? `
                  <input
                    type="checkbox"
                    class="check-lancamento"
                    data-item-chave="${escapar(itemChave)}"
                    data-entidade="${reg.entidade}"
                    data-id="${escapar(reg.id)}"
                    ${marcado ? "checked" : ""}
                    onchange="alternarSelecaoItem('${escapar(itemChave)}')"
                  >
                ` : ""}
                <strong>
                  ${reg.entidade === "aula" ? "📚" : "📦"}
                  ${reg.tipoLabel}
                </strong>
                <span class="status-badge ${isPago ? "status-pago" : "status-pendente"}">
                  ${rotuloStatus(reg.statusNormalizado)}
                </span>
              </div>
              <span>${detalhe}</span>
              ${reg.observacao ? `<span><em>Obs: ${escapar(reg.observacao)}</em></span>` : ""}
              <span class="valor">${moeda(reg.valor)}</span>
            </div>

            <div class="item-acoes">
              <button class="btn-status" onclick="alternarStatusLancamento('${reg.entidade}', '${reg.id}')">
                ${textoBotaoStatus}
              </button>
              <button class="btn-editar" onclick="${fnEditar}">
                ✏️ Editar
              </button>
              <button class="btn-excluir" onclick="excluirLancamento('${reg.entidade}', '${reg.id}')">
                🗑️ Excluir
              </button>
            </div>
          </div>
        `;
      }).join("");

      const barraLoteHtml = selecaoAtiva ? `
        <div class="barra-lote">
          <div class="barra-lote-info">
            <span><strong>${qtdSelecionadosGrupo}</strong> selecionado(s) • <strong>${moeda(valorSelecionadosGrupo)}</strong></span>
            <div class="barra-lote-atalhos">
              <button type="button" class="btn-link-lote" onclick="selecionarTodosDoGrupo('${escapar(grupoChave)}', true)">
                Marcar todos
              </button>
              <button type="button" class="btn-link-lote" onclick="selecionarTodosDoGrupo('${escapar(grupoChave)}', false)">
                Limpar
              </button>
            </div>
          </div>
          <div class="barra-lote-acoes">
            <button type="button" class="btn-lote-pago" onclick="aplicarStatusEmLote('${escapar(grupoChave)}', 'pago')">
              ✅ Marcar como Pago
            </button>
            <button type="button" class="btn-lote-pendente" onclick="aplicarStatusEmLote('${escapar(grupoChave)}', 'pendente')">
              ⏳ Marcar como Pendente
            </button>
          </div>
        </div>
      ` : "";

      return `
        <div class="aluno-subgrupo" data-grupo-selecao="${escapar(grupoChave)}">
          <div class="aluno-subtitulo">
            <span>👤 ${escapar(grupoAluno.nome)}</span>
            <div class="aluno-subtitulo-direita">
              <span class="aluno-subtotal">${moeda(totalAlunoMes)}</span>
              <button
                type="button"
                class="btn-selecionar-lote ${selecaoAtiva ? "ativo" : ""}"
                onclick="alternarModoSelecaoGrupo('${escapar(grupoChave)}')"
              >
                ${selecaoAtiva ? "✖ Fechar seleção" : "☑️ Selecionar"}
              </button>
            </div>
          </div>
          ${barraLoteHtml}
          ${cartoesHtml}
        </div>
      `;
    }).join("");

    conteudoMes.innerHTML = `
      <div class="mes-lista-itens">
        ${subgruposHtml}
        <div class="saldo-final-mes">
          <span>💰 Total de ${tituloMes}</span>
          <strong>${moeda(totalMes)}</strong>
        </div>
        <div style="margin-top: 14px; display: flex; justify-content: flex-end;">
          <button
            type="button"
            class="btn-excluir"
            onclick="excluirMesInteiro('${escapar(mesChave)}', '${escapar(tituloMes)}')"
          >
            🗑️ Excluir mês todo (${listaMes.length})
          </button>
        </div>
      </div>
    `;

    bloco.appendChild(cabecalho);
    bloco.appendChild(conteudoMes);
    container.appendChild(bloco);
  });
}

/* ======================================
   RELATÓRIO E RECIBO
====================================== */

document.getElementById("formRelatorio")
  .addEventListener("submit", function(e) {
    e.preventDefault();

    const alunoId = document.getElementById("alunoRelatorio").value;
    const inicio = document.getElementById("inicioRelatorio").value;
    const fim = document.getElementById("fimRelatorio").value;

    if (fim < inicio) {
      alert("A data final não pode ser anterior à inicial.");
      return;
    }

    gerarRelatorio(alunoId, inicio, fim);
  });

function gerarRelatorio(alunoId, inicio, fim) {
  const aluno = alunos.find(a => String(a.id) === String(alunoId));
  if (!aluno) return;

  const aulasPeriodo = aulas
    .filter(a => {
      if (String(a.alunoId) !== String(alunoId)) return false;
      const d = corrigirData(a.data);
      const dIni = corrigirData(inicio);
      const dFim = corrigirData(fim);
      if (d && dIni && dFim) {
        return d >= dIni && d <= dFim;
      }
      return a.data >= inicio && a.data <= fim;
    })
    .sort((a, b) => {
      const da = corrigirData(a.data);
      const db = corrigirData(b.data);
      if (da && db && da.getTime() !== db.getTime()) return da - db;
      return formatarHora(a.hora).localeCompare(formatarHora(b.hora));
    });

  const pacotesPeriodo = pacotes
    .filter(p => {
      if (String(p.alunoId) !== String(alunoId)) return false;
      const dIniPac = corrigirData(p.inicio);
      const dFimPac = corrigirData(p.fim);
      const dIni = corrigirData(inicio);
      const dFim = corrigirData(fim);
      if (dIniPac && dFimPac && dIni && dFim) {
        return dIniPac <= dFim && dFimPac >= dIni;
      }
      return p.inicio <= fim && p.fim >= inicio;
    })
    .sort((a, b) => {
      const da = corrigirData(a.inicio);
      const db = corrigirData(b.inicio);
      if (da && db) return da - db;
      return String(a.inicio).localeCompare(String(b.inicio));
    });

  const totalAulas = aulasPeriodo.reduce((soma, aula) => soma + Number(aula.valor || 0), 0);
  const totalPacotes = pacotesPeriodo.reduce((soma, pacote) => soma + Number(pacote.valor || 0), 0);
  const totalGeral = totalAulas + totalPacotes;

  const totalPago = [...aulasPeriodo, ...pacotesPeriodo]
    .filter(item => normalizarStatus(item.status) === "pago")
    .reduce((soma, item) => soma + Number(item.valor || 0), 0);

  const totalPendente = [...aulasPeriodo, ...pacotesPeriodo]
    .filter(item => normalizarStatus(item.status) !== "pago")
    .reduce((soma, item) => soma + Number(item.valor || 0), 0);

  relatorioAtual = {
    alunoId,
    inicio,
    fim,
    aulas: aulasPeriodo,
    pacotes: pacotesPeriodo,
    total: totalGeral
  };

  let linhas = "";

  if (aulasPeriodo.length) {
    linhas += aulasPeriodo.map(aula => {
      const dataFormatada = formatarData(aula.data);
      return `
        <tr>
          <td>${dataFormatada}</td>
          <td>${escapar(formatarHora(aula.hora))}</td>
          <td>Aula avulsa</td>
          <td>${rotuloStatus(aula.status)}</td>
          <td>${moeda(aula.valor)}</td>
        </tr>
        ${aula.observacao ? `
          <tr>
            <td colspan="5">
              <small><strong>Observação aula ${dataFormatada}:</strong> ${escapar(aula.observacao)}</small>
            </td>
          </tr>
        ` : ""}
      `;
    }).join("");
  }

  if (pacotesPeriodo.length) {
    linhas += pacotesPeriodo.map(pacote => {
      const periodoFormatado = `${formatarData(pacote.inicio)} a ${formatarData(pacote.fim)}`;
      return `
        <tr>
          <td>${periodoFormatado}</td>
          <td>—</td>
          <td>Pacote</td>
          <td>${rotuloStatus(pacote.status)}</td>
          <td>${moeda(pacote.valor)}</td>
        </tr>
        ${pacote.observacao ? `
          <tr>
            <td colspan="5">
              <small><strong>Observação pacote ${periodoFormatado}:</strong> ${escapar(pacote.observacao)}</small>
            </td>
          </tr>
        ` : ""}
      `;
    }).join("");
  }

  if (!linhas) {
    linhas = `
      <tr>
        <td colspan="5" style="text-align:center">
          Nenhum lançamento encontrado neste período.
        </td>
      </tr>
    `;
  }

  const resultado = document.getElementById("resultadoRelatorio");

  resultado.innerHTML = `
    <div class="acoes-relatorio">
      <button class="btn-imprimir" onclick="imprimirRelatorio()">
        🖨️ Imprimir / Salvar PDF
      </button>
    </div>

    <div class="relatorio" id="documentoRelatorio">
      <div class="recibo-cabecalho">
        <img src="Ziel_logo.png" alt="Ziel Freitas Personal Trainer" class="logo-recibo">
        <h2>DEMONSTRATIVO DE AULAS</h2>
        <p>Controle de aulas e valores</p>
      </div>

      <div class="recibo-dados">
        <p><strong>Aluno:</strong> ${escapar(aluno.nome)}</p>
        <p><strong>Período consultado:</strong> ${formatarData(inicio)} até ${formatarData(fim)}</p>
        <p><strong>Quantidade de aulas avulsas:</strong> ${aulasPeriodo.length}</p>
        <p><strong>Pacotes registrados:</strong> ${pacotesPeriodo.length}</p>
        <p><strong>Total pago no período:</strong> ${moeda(totalPago)} • <strong>Total pendente:</strong> ${moeda(totalPendente)}</p>
      </div>

      <table class="tabela-relatorio">
        <thead>
          <tr>
            <th>Data / Período</th>
            <th>Horário</th>
            <th>Descrição</th>
            <th>Status</th>
            <th>Valor</th>
          </tr>
        </thead>
        <tbody>
          ${linhas}
        </tbody>
      </table>

      <div class="total-relatorio">
        <span>VALOR TOTAL</span>
        <span>${moeda(totalGeral)}</span>
      </div>
    </div>
  `;

  resultado.scrollIntoView({ behavior: "smooth", block: "start" });
}

function imprimirRelatorio() {
  if (!relatorioAtual) return;
  window.print();
}

/* ======================================
   ATUALIZAR SISTEMA E INICIALIZAR
====================================== */

function atualizarTela() {
  atualizarResumo();
  renderizarAlunos();
  atualizarSeletores();
  renderizarLancamentosPorMes();
}

document.addEventListener("DOMContentLoaded", () => {
  atualizarData();
  carregarTudo();
});