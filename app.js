'use strict';
const R = window.Regras;
// No site dos assinantes (window.SITE) as consultas rodam no navegador e as partes internas da equipe
// (acompanhamento, portfólio, coleta, regras e equipe) não aparecem.
const SITE = window.SITE || null;
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const num = (n) => Number(n || 0).toLocaleString('pt-BR');
const dec = (n) => Number(n || 0).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const nomeEtapa = (id) => R.ETAPAS.find((e) => e.id === id)?.nome || id;
const nomeStatus = (id) => R.STATUS_EMPRESARIO.find((e) => e.id === id)?.nome || id;
const NOMES_CONTATO = { responsavel: 'Pai, mãe ou responsável', atleta: 'Atleta', clube: 'Clube', outro: 'Outro' };
const POSICOES = ['Goleiro', 'Zagueiro', 'Lateral', 'Volante', 'Meia', 'Ponta', 'Atacante'];
const ANOS = ['2027', '2026', '2025', '2024'];
const FILTROS_VAZIOS = { q: '', genero: '', nivel: '', comp: '', uf: '', idadeMin: '', idadeMax: '', minMin: '', percMin: '', posicao: '', faixa: '', mostrar: '', ordem: 'pontos' };
const FILTROS_CLUBES = { q: '', genero: '', comp: '', uf: '', ordem: 'aprov' };

const S = {
  view: 'buscar', hoje: '', config: {}, catalogo: [], comps: [], totais: {}, ufs: [], coleta: {},
  filtros: { ...FILTROS_VAZIOS }, filtrosClubes: { ...FILTROS_CLUBES }, resultado: null,
  ficha: null, pilha: [], anoColeta: '2026',
  filtrosAbertos: { 'form-filtros': false, 'form-clubes': false },
};

async function api(metodo, url, corpo) {
  if (SITE) return SITE.api(metodo, url, corpo);
  const r = await fetch(url, {
    method: metodo,
    headers: corpo ? { 'Content-Type': 'application/json' } : {},
    body: corpo ? JSON.stringify(corpo) : undefined,
  });
  const dados = await r.json().catch(() => ({}));
  // Sessão expirada (acesso de fora deste computador): volta para a tela de login.
  if (r.status === 401 && dados.login) { location.href = '/'; throw new Error(dados.erro); }
  if (!r.ok) throw new Error(dados.erro || 'Não foi possível concluir.');
  return dados;
}

async function carregarEstado() {
  Object.assign(S, await api('GET', '/api/estado'));
}

let tempoAviso;
function avisar(texto) {
  const el = $('#aviso');
  el.textContent = texto;
  el.classList.add('ver');
  clearTimeout(tempoAviso);
  tempoAviso = setTimeout(() => el.classList.remove('ver'), 2800);
}

const selo = (faixa) => (faixa ? `<span class="selo ${faixa}">${R.ROTULOS_FAIXA[faixa]}</span>` : '<span class="selo neutro">Sem data</span>');
const barra = (perc) => `<span class="perc"><span class="perc-trilho"><i style="width:${perc}%"></i></span><b>${perc}%</b></span>`;
const nota = (p) => `<span class="nota-pontos ${p >= 70 ? 'alta' : p >= 50 ? 'media' : ''}">${p}</span>`;

function opcoes(lista, atual, vazio) {
  return (vazio !== null ? `<option value="">${vazio}</option>` : '')
    + lista.map(([v, n]) => `<option value="${esc(v)}" ${String(v) === String(atual) ? 'selected' : ''}>${esc(n)}</option>`).join('');
}

function render() {
  const ativa = S.view === 'competicao' ? 'competicoes' : S.view;
  $$('.lateral button').forEach((b) => b.classList.toggle('ativo', b.dataset.view === ativa));
  // "Sair" no menu: quem entra com login (site e acesso remoto). Neste computador não há login.
  $$('[data-so-remoto]').forEach((b) => { b.hidden = !(S.eu && !S.eu.local); });
  if (S.totais) {
    $('#rodape-nav').innerHTML = `<b>${num(S.totais.atletas)}</b> atletas · <b>${num(S.totais.clubes)}</b> clubes<br><b>${num(S.totais.jogos)}</b> jogos com escalação<br>Fontes: CBF e federações estaduais.`
      + (S.eu && !S.eu.local ? `<span class="quem">Conectado como <b>${esc(S.eu.nome)}</b><button type="button" class="link" data-sair>Sair</button></span>` : '');
  }
  renderAtualizar();
  ({
    buscar: renderBuscar, competicoes: renderCompeticoes, competicao: renderCompeticao, clubes: renderClubes,
    portfolio: renderPortfolio, acompanhados: renderAcompanhados, base: renderBase, regras: renderRegras,
    ...(SITE ? SITE.telas : {}),
  })[S.view]();
  gravarRota();
}

// Botão "Atualizar dados" da barra lateral: busca na internet os jogos e súmulas novos de todas as
// competições da base. Enquanto a coleta roda, mostra o andamento; um clique leva à Base de dados.
function quandoFoi(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  const hora = d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  const dia = (x) => x.toLocaleDateString('pt-BR');
  const ontem = new Date(Date.now() - 86400000);
  if (dia(d) === dia(new Date())) return `hoje às ${hora}`;
  if (dia(d) === dia(ontem)) return `ontem às ${hora}`;
  return `em ${d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })} às ${hora}`;
}

function renderAtualizar() {
  const el = $('#atualizar');
  if (!el) return;
  const c = S.coleta || {};
  const icone = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 11a8 8 0 00-14.7-4.4M4 4v4h4M4 13a8 8 0 0014.7 4.4M20 20v-4h-4"/></svg>';
  if (c.rodando) {
    const pct = c.total ? Math.round((c.feitos / c.total) * 100) : 0;
    const fila = c.fila?.length || 0;
    el.innerHTML = `<button type="button" class="atualizar-btn rodando" data-ver-coleta title="Ver o andamento na Base de dados">${icone}<span>Atualizando…</span></button>
      <small><b>${esc(c.competicao?.nome || '')}</b>${c.total > 1 ? `<br>${num(c.feitos)} de ${num(c.total)}` : ''}${fila ? `<br>mais ${fila} na fila` : ''}</small>
      <span class="mini-barra"><i style="width:${pct}%"></i></span>`;
    return;
  }
  const ultima = (S.comps || []).map((x) => x.coletado_em).filter(Boolean).sort().pop();
  el.innerHTML = `<button type="button" class="atualizar-btn" data-atualizar-tudo ${S.comps?.length ? '' : 'disabled'} title="Busca na internet os jogos e súmulas novos de todas as competições da base">${icone}<span>Atualizar dados</span></button>
    <small>${ultima ? `Última atualização ${quandoFoi(ultima)}` : 'Nenhuma competição coletada ainda'}</small>`;
}

function baseVazia(titulo) {
  $('#conteudo').innerHTML = `<div class="topo"><div><p class="olho">Scout Nemo</p><h1>${titulo}</h1></div></div>
    <div class="cartao vazio"><b>A base ainda está vazia.</b><br>${SITE ? 'A base ainda não foi publicada. Volte em breve.' : `Escolha as competições em "Base de dados" para o app coletar atletas, clubes e minutagem nas páginas da CBF.
    <br><button class="btn prim" data-view="base">Ir para Base de dados</button>`}</div>`;
}

// ---------------- Buscar ----------------

function renderBuscar() {
  const f = S.filtros;
  if (!S.totais.atletas) return baseVazia('Buscar atletas');
  const comps = S.comps.filter((c) => !f.genero || c.genero === f.genero).map((c) => [c.id, `${c.nome} ${c.ano}`]);
  $('#conteudo').innerHTML = `
    <div class="topo"><div><p class="olho">Prospecção</p><h1>Buscar atletas</h1>
      <p class="sub">${num(S.totais.atletas)} atletas e ${num(S.totais.jogos)} jogos na base. Clique num atleta para ver a minutagem jogo a jogo e os clubes indicados.</p></div>
      <div class="linha-botoes" style="margin:0"><button class="btn" data-exportar>Exportar planilha</button><button class="btn" data-limpar>Limpar filtros</button></div></div>
    <form class="filtros-grade cartao ${S.filtrosAbertos['form-filtros'] ? '' : 'filtros-recolhidos'}" id="form-filtros">
      <label class="largo">Nome ou clube<input name="q" type="search" value="${esc(f.q)}" placeholder="Ex.: Vitinho, Manaus"></label>
      <label>Gênero<select name="genero">${opcoes([['masculino', 'Masculino'], ['feminino', 'Feminino']], f.genero, 'Todos')}</select></label>
      <label>Nível<select name="nivel">${opcoes([['profissional', 'Profissional'], ['base', 'Base']], f.nivel, 'Todos')}</select></label>
      <label class="largo">Competição<select name="comp">${opcoes(comps, f.comp, 'Todas coletadas')}</select></label>
      <label>Estado do clube<select name="uf">${opcoes(S.ufs.map((u) => [u, u]), f.uf, 'Brasil inteiro')}</select></label>
      <label>Idade de<input name="idadeMin" type="number" min="10" max="45" value="${esc(f.idadeMin)}"></label>
      <label>até<input name="idadeMax" type="number" min="10" max="45" value="${esc(f.idadeMax)}"></label>
      <label>Minutos mínimos<input name="minMin" type="number" min="0" step="90" value="${esc(f.minMin)}"></label>
      <label>Minutagem mínima (%)<input name="percMin" type="number" min="0" max="100" step="5" value="${esc(f.percMin)}"></label>
      <label>Posição<select name="posicao">${opcoes([['linha', 'Jogador de linha'], ['goleiro', 'Goleiro']], f.posicao, 'Todas')}</select></label>
      <label>Faixa de idade<select name="faixa">${opcoes(Object.entries(R.ROTULOS_FAIXA), f.faixa, 'Todas')}</select></label>
      ${SITE ? '' : `<label>Mostrar<select name="mostrar">${opcoes([['nao', 'Só não acompanhados'], ['sim', 'Só acompanhados']], f.mostrar, 'Todos')}</select></label>`}
      <label>Ordenar por<select name="ordem">${opcoes([['pontos', 'Pontuação'], ['minutos', 'Minutos'], ['perc', 'Minutagem %'], ['jovens', 'Mais jovens'], ['gols', 'Gols']], f.ordem, null)}</select></label>
      ${botaoFiltros('form-filtros')}
    </form>
    <div id="resultado"><div class="cartao vazio">Buscando…</div></div>`;
  buscar();
}

const paramsBusca = (extra = {}) => new URLSearchParams(Object.entries({ ...S.filtros, ...extra }).filter(([, v]) => v !== ''));

let ultimaBusca = 0;
async function buscar() {
  const id = ++ultimaBusca;
  const r = await api('GET', '/api/busca?' + paramsBusca());
  if (id !== ultimaBusca) return;
  S.resultado = r;
  renderResultado();
}

function renderResultado() {
  const el = $('#resultado');
  if (!el) return;
  const { total, atletas } = S.resultado;
  if (!total) { el.innerHTML = '<div class="cartao vazio">Nenhum atleta com esses filtros.</div>'; return; }
  el.innerHTML = `<p class="contagem">${num(total)} atletas encontrados${total > atletas.length ? `, mostrando os ${atletas.length} primeiros (a planilha traz todos)` : ''}.</p>
    <div class="tabela-caixa tabela-cartoes"><table>
    <thead><tr><th>Atleta</th><th>Idade</th><th>Competição</th><th class="dir">Jogos</th><th class="dir">Minutos</th><th>Minutagem</th><th class="dir">Gols</th><th class="dir">Pontos</th></tr></thead>
    <tbody>${atletas.map((a) => `<tr data-abrir="${a.id}" tabindex="0">
      <td class="cartao-largo"><b>${esc(a.apelido || a.nome)}</b>${a.acompanhando ? ' <span class="selo azul">Acompanhando</span>' : ''}
        <small>${esc(a.nome)}${a.goleiro ? ' · Goleiro' : ''}</small><small>${esc(a.clube || '')}${a.uf ? ' · ' + esc(a.uf) : ''}</small></td>
      <td class="cartao-largo cartao-idade">${a.idade ?? '—'}${a.idade !== null ? ' anos' : ''}<br>${selo(a.faixa)}</td>
      <td class="cartao-largo"><small class="forte">${esc(a.competicoes.join(', '))}</small></td>
      <td class="dir" data-rotulo="Jogos">${a.jogos}<small>${a.titular} titular</small></td>
      <td class="dir" data-rotulo="Minutos">${num(a.minutos)}</td>
      <td class="cartao-duplo" data-rotulo="Minutagem">${barra(a.perc)}</td>
      <td class="dir" data-rotulo="Gols">${a.gols}</td>
      <td class="dir" data-rotulo="Pontos">${nota(a.pontos)}</td></tr>`).join('')}</tbody></table></div>`;
}

async function exportarPlanilha() {
  const r = await api('GET', '/api/busca?' + paramsBusca({ limite: 5000 }));
  const colunas = [['Nome', 'nome'], ['Apelido', 'apelido'], ['Nascimento', 'nascimento'], ['Idade', 'idade'], ['Clube', 'clube'], ['UF', 'uf'],
    ['Competições', (a) => a.competicoes.join(' / ')], ['Jogos', 'jogos'], ['Titular', 'titular'], ['Minutos', 'minutos'],
    ['Minutagem %', 'perc'], ['Gols', 'gols'], ['Goleiro', (a) => (a.goleiro ? 'sim' : '')], ['Pontos', 'pontos'], ...(SITE ? [] : [['Acompanhando', (a) => (a.acompanhando ? 'sim' : '')]])];
  const celula = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const linhas = [colunas.map(([t]) => celula(t)).join(';')]
    .concat(r.atletas.map((a) => colunas.map(([, c]) => celula(typeof c === 'function' ? c(a) : a[c])).join(';')));
  const blob = new Blob(['﻿' + linhas.join('\r\n')], { type: 'text/csv;charset=utf-8' });
  const link = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: `scout-nemo-atletas-${S.hoje}.csv` });
  link.click();
  URL.revokeObjectURL(link.href);
  avisar(`Planilha com ${num(r.atletas.length)} atletas gerada.`);
}

// ---------------- Fichas (atleta, clube, portfólio) ----------------

async function abrir(tipo, id, extra = {}, empilhar = false) {
  const jaAberta = $('#ficha').open;
  if (empilhar && S.ficha) S.pilha.push(S.ficha.ref);
  if (!empilhar) S.pilha = [];
  const urls = { atleta: `/api/atletas/${id}`, clube: `/api/clubes/${id}${extra.comp ? '?comp=' + encodeURIComponent(extra.comp) : ''}`, portfolio: `/api/portfolio/${id}` };
  const dados = await api('GET', urls[tipo]);
  S.ficha = { ...dados, tipo, ref: { tipo, id, extra } };
  ({ atleta: desenharFicha, clube: desenharClube, portfolio: desenharPortfolio })[tipo]();
  if (!$('#ficha').open) $('#ficha').showModal();
  $('#ficha .ficha-rolagem')?.scrollTo(0, 0);
  if (!aplicandoRota) {
    // Ficha nova entra no histórico (o voltar fecha ou volta à anterior); trocar a ficha aberta só substitui.
    const nivel = history.state?.ficha ? history.state.nivel : 0;
    if (jaAberta && !empilhar) gravarRota('replace', history.state);
    else gravarRota('push', { ficha: true, nivel: jaAberta ? nivel + 1 : 1 });
  }
  if (tipo === 'atleta') carregarIndicacoes(id);
}

async function voltarFicha() {
  const ref = S.pilha.pop();
  if (!ref) { fecharFicha(); return; }
  const pilha = S.pilha;
  await abrir(ref.tipo, ref.id, ref.extra, false);
  S.pilha = pilha;
  atualizarVoltar();
}

// ---------------- Endereço de cada tela ----------------
// O endereço (#/...) acompanha a tela e a ficha aberta: o botão voltar do navegador e do celular volta para a
// tela anterior, recarregar mantém a tela e dá para mandar o link de um atleta ou de um clube. Endereços que não
// começam com "#/" (os links de login por e-mail, por exemplo) são ignorados.
let aplicandoRota = false;
const mesmaFicha = (a, b) => Boolean(a && b && a.tipo === b.tipo && String(a.id) === String(b.id));

function montarRota() {
  const caminho = S.view === 'competicao' && S.compId ? `/competicao/${encodeURIComponent(S.compId)}` : `/${S.view}`;
  const ref = $('#ficha').open ? S.ficha?.ref : null;
  const p = new URLSearchParams();
  if (ref) { p.set(ref.tipo, ref.id); if (ref.extra?.comp) p.set('comp', ref.extra.comp); }
  const q = p.toString();
  return `#${caminho}${q ? '?' + q : ''}`;
}

function gravarRota(modo = 'push', estado = null) {
  if (aplicandoRota) return;
  const nova = montarRota();
  if (location.hash === nova) return;
  // Primeira tela da visita: troca o endereço em vez de criar um passo a mais no histórico.
  const metodo = modo === 'replace' || !location.hash.startsWith('#/') ? 'replaceState' : 'pushState';
  history[metodo](estado, '', nova);
}

function lerRota() {
  const h = location.hash;
  if (!h.startsWith('#/')) return null;
  const [caminho, q = ''] = h.slice(2).split('?');
  const [view, resto] = caminho.split('/');
  const p = new URLSearchParams(q);
  const tipo = ['atleta', 'clube', 'portfolio'].find((t) => p.get(t));
  const ficha = tipo ? { tipo, id: p.get(tipo), extra: p.get('comp') ? { comp: p.get('comp') } : {} } : null;
  if (view === 'competicao') return resto ? { view, compId: decodeURIComponent(resto), ficha } : null;
  return { view: view || 'buscar', ficha };
}

// Só abre pelo endereço uma tela que está no menu desta pessoa (no site, sem assinatura em dia, só a conta).
function viewPermitida(view) {
  if (view === 'competicao') return viewPermitida('competicoes');
  const b = $(`.lateral [data-view="${view}"]`);
  return Boolean(b) && !b.hidden && getComputedStyle(b).display !== 'none';
}

// Fecha a ficha porque a pessoa foi para outra tela (o histórico fica como está).
function fecharFichaNavegando() {
  if ($('#ficha').open) $('#ficha').close();
}

// Fecha a ficha a pedido da pessoa (Fechar, Esc): volta no histórico até a tela de baixo.
function fecharFicha() {
  if (!$('#ficha').open) return;
  $('#ficha').close();
  if (history.state?.ficha) history.go(-history.state.nivel);
  else if (lerRota()?.ficha) gravarRota('replace');
}

async function aplicarRota() {
  const r = lerRota();
  if (!r || !viewPermitida(r.view) || (r.ficha?.tipo === 'portfolio' && !viewPermitida('portfolio'))) {
    gravarRota('replace', history.state);
    return;
  }
  aplicandoRota = true;
  try {
    if (r.view === 'competicao') {
      if (S.view !== 'competicao' || S.compId !== r.compId) abrirCompeticao(r.compId);
    } else if (S.view !== r.view) {
      fecharFichaNavegando();
      S.view = r.view;
      await carregarEstado();
      render();
      window.scrollTo(0, 0);
    }
    const atual = $('#ficha').open ? S.ficha?.ref : null;
    if (r.ficha && !mesmaFicha(atual, r.ficha)) {
      if (atual && mesmaFicha(S.pilha[S.pilha.length - 1], r.ficha)) await voltarFicha();
      else await abrir(r.ficha.tipo, r.ficha.id, r.ficha.extra, false);
    } else if (!r.ficha && atual) fecharFichaNavegando();
  } catch (e) { avisar(e.message); } finally { aplicandoRota = false; }
}

window.addEventListener('popstate', () => { aplicarRota(); });

// Esc com a ficha aberta: fecha pelo mesmo caminho do botão Fechar.
document.addEventListener('keydown', (ev) => {
  if (ev.key === 'Escape' && $('#ficha').open) { ev.preventDefault(); fecharFicha(); }
});

// Celular: os filtros ficam recolhidos (só a busca por nome à vista) até a pessoa abrir.
function botaoFiltros(formId) {
  const [f, vazios] = formId === 'form-filtros' ? [S.filtros, FILTROS_VAZIOS] : [S.filtrosClubes, FILTROS_CLUBES];
  const n = Object.keys(vazios).filter((k) => k !== 'q' && k !== 'ordem' && String(f[k] ?? '') !== String(vazios[k] ?? '')).length;
  const aberto = S.filtrosAbertos[formId];
  return `<button type="button" class="btn filtros-botao" data-filtros="${formId}" aria-expanded="${aberto}" aria-controls="${formId}">${aberto ? 'Esconder filtros' : 'Mais filtros'}${n ? ` · ${n} ${n === 1 ? 'ativo' : 'ativos'}` : ''}</button>`;
}

function topoFicha(olho, titulo, subtitulo) {
  return `<div class="ficha-topo"><div class="ficha-titulo"><button type="button" class="btn" data-voltar ${S.pilha.length ? '' : 'hidden'}>Voltar</button>
    <div><p class="olho">${olho}</p><h2 id="ficha-titulo">${titulo}</h2><p class="sub">${subtitulo}</p></div></div>
    <button type="button" class="btn" data-fechar>Fechar</button></div>`;
}
const atualizarVoltar = () => { const b = $('#ficha [data-voltar]'); if (b) b.hidden = !S.pilha.length; };

function listaIndicacoes(indicados, vazio) {
  if (!indicados.length) return `<p class="sub">${vazio}</p>`;
  return `<ol class="indicacoes">${indicados.map((r) => `<li><button type="button" data-clube="${r.clube.id}" data-comp="${esc(r.clube.competicaoId)}">
    ${nota(r.pontos)}<span><b>${esc(r.clube.nome)}</b>${r.clube.uf ? ' · ' + esc(r.clube.uf) : ''} <small>${esc(r.clube.competicao)}</small>
    <small class="motivos">${esc(r.motivos.join(' · ') || 'Encaixe geral')}</small></span></button></li>`).join('')}</ol>`;
}

function desenharFicha() {
  const { atleta: a, resumo: s, porComp, jogos, acompanhamento: ac, contatos, portfolio } = S.ficha;
  const f = R.faixaEtaria(a.nascimento, S.hoje);
  const faixaTxt = !f && S.ficha.somenteEstadual ? ['neutra', 'Data de nascimento não publicada', 'Atleta só de competição estadual: a federação não publica a data de nascimento na súmula. Confirme a idade com o clube.']
    : !f && a.perfil_em === 'indisponivel' ? ['neutra', 'Data de nascimento indisponível', 'A página deste atleta no site da CBF está com erro. Confirme a idade diretamente com o clube.']
    : !f ? ['neutra', 'Data de nascimento ainda não coletada', SITE ? 'A data de nascimento entra numa próxima atualização da base.' : 'O perfil é lido no fim da coleta da competição. Se a coleta já terminou, clique em "Atualizar" na Base de dados.']
    : f.faixa === 'acompanhar' ? ['acompanhar', `${f.idade} anos: só acompanhar`, `Contato com o atleta ou os pais liberado em ${R.dataBR(f.janelaEm)}.`]
    : f.faixa === 'responsavel' ? ['responsavel', `${f.idade} anos: contato somente via pais`, `Contrato e comissão bloqueados até ${R.dataBR(f.maioridadeEm)}.`]
    : ['adulto', `${f.idade} anos: maior de idade`, 'Todas as etapas liberadas.'];

  $('#ficha').innerHTML = `<div class="ficha-corpo">
    ${topoFicha('Atleta', esc(a.apelido || a.nome), `${esc(a.nome)} · ${a.nascimento ? 'nascimento ' + R.dataBR(a.nascimento) : 'nascimento não coletado'}${a.naturalidade ? ' · natural de ' + esc(a.naturalidade) : ''}${a.clube_atual ? ' · ' + esc(a.clube_atual) + (a.uf_atual ? ' (' + esc(a.uf_atual) + ')' : '') : ''}`)}
    <div class="ficha-rolagem">
      ${portfolio ? `<div class="faixa portfolio"><b>Atleta do portfólio</b><button type="button" class="link" data-portfolio="${esc(portfolio.slug)}">Abrir ficha do portfólio</button></div>` : ''}
      <div class="faixa ${faixaTxt[0]}"><b>${faixaTxt[1]}</b>${faixaTxt[2]}</div>
      ${s ? `<div class="tiles">
        <div><span>Jogos</span><b>${s.jogos}</b></div><div><span>Titular</span><b>${s.titular}</b></div>
        <div><span>Minutos</span><b>${num(s.minutos)}</b></div><div><span>Minutagem</span><b>${s.perc}%</b></div>
        <div><span>Gols</span><b>${s.gols}</b></div><div><span>Pontos</span><b>${s.pontos}</b></div></div>` : ''}
      <section class="cartao"><h2>Por competição</h2><div class="tabela-caixa sem-borda"><table class="mini">
        <thead><tr><th>Competição</th><th>Clube</th><th class="dir">Jogos</th><th class="dir">Tit.</th><th class="dir">Min.</th><th>Minutagem</th><th class="dir">Gols</th></tr></thead>
        <tbody>${porComp.map((c) => `<tr><td><button type="button" class="link" data-competicao="${esc(c.competicaoId)}" title="Ver os destaques desta competição">${esc(c.competicao)}</button></td><td><button type="button" class="link" data-clube="${c.clubeId}" data-comp="${esc(c.competicaoId)}">${esc(c.clube || '')}</button>${c.uf ? ' · ' + esc(c.uf) : ''}</td>
          <td class="dir">${c.jogos}<small>${c.relacionado} relac.</small></td><td class="dir">${c.titular}</td><td class="dir">${num(c.minutos)}</td><td>${barra(c.perc)}</td><td class="dir">${c.gols}</td></tr>`).join('')}</tbody></table></div></section>
      <section class="cartao destaque" id="indicacoes"><h2>Clubes indicados</h2><p class="sub">Calculando…</p></section>
      <section class="cartao"><h2>Jogo a jogo</h2><div class="tabela-caixa sem-borda"><table class="mini">
        <thead><tr><th>Data</th><th>Jogo</th><th>Situação</th><th class="dir">Min.</th><th class="dir">Gols</th></tr></thead>
        <tbody>${jogos.map((j) => `<tr><td>${R.dataBR(j.data)}</td>
          <td>${esc(j.mandante || '')} ${j.gols_mandante} x ${j.gols_visitante} ${esc(j.visitante || '')}<small>${esc(j.competicao)}</small></td>
          <td>${j.minutos === 0 ? 'Não entrou' : j.titular ? (j.saiu < 90 ? `Titular, saiu aos ${j.saiu}'` : 'Titular, jogo inteiro') : `Entrou aos ${j.entrou}'`}${j.vermelhos ? ' · expulso' : ''}${j.amarelos ? ` · ${j.amarelos} amarelo` : ''}</td>
          <td class="dir">${j.minutos}</td><td class="dir">${j.gols || ''}</td></tr>`).join('')}</tbody></table></div></section>
      ${SITE ? '' : ac ? formAcompanhamento(a, ac, contatos) : `<section class="cartao"><h2>Acompanhamento</h2>
        <p class="sub">Coloque o atleta no funil para registrar a posição, a situação do empresário, a etapa e os contatos.</p>
        <button type="button" class="btn prim" data-acompanhar="${a.id}" style="margin-top:10px">Acompanhar este atleta</button></section>`}
    </div></div>`;
  if (ac) atualizarFormAcomp();
}

async function carregarIndicacoes(id) {
  const r = await api('GET', `/api/atletas/${id}/clubes`).catch(() => null);
  const el = $('#indicacoes');
  if (!el || !r || S.ficha?.ref.id !== id) return;
  const p = r.perfil;
  const base = [p.idade !== null ? `${p.idade} anos` : null, p.grupo ? `posição: ${{ goleiro: 'goleiro', defesa: 'defesa', meio: 'meio-campo', ataque: 'ataque' }[p.grupo]}` : 'posição não informada',
    p.nivel ? `joga na ${p.nivel}ª divisão coletada${p.perc !== null ? ` com ${p.perc}% dos minutos` : ''}` : null, p.uf].filter(Boolean).join(' · ');
  el.innerHTML = `<h2>Clubes indicados</h2>
    <p class="sub">Com base em: ${esc(base)}.${p.grupo || SITE ? '' : ' Informe a posição no acompanhamento para indicações mais precisas.'}</p>
    ${r.semDados ? '<p class="sub">Atleta com menos de 15 anos: não há competição nacional coletada para comparar.</p>' : listaIndicacoes(r.indicados, 'Ainda não há clubes suficientes na base para indicar. Colete mais competições.')}
    <p class="nota-legal">A nota combina divisão, espaço para jovens, necessidade do clube na posição (gols feitos e sofridos), aproveitamento e proximidade. A CBF não publica assistências, então elas não entram na conta.</p>`;
}

function campo(rotulo, nome, valor, tipo = 'text', extra = '') {
  return `<label>${rotulo}<input name="${nome}" type="${tipo}" value="${esc(valor)}" ${extra}></label>`;
}

function formAcompanhamento(a, ac, contatos) {
  const sel = (nome, lista, atual, vazio) => `<select name="${nome}">${vazio ? `<option value="">${vazio}</option>` : ''}${lista.map(([v, n]) => `<option value="${v}" ${v === atual ? 'selected' : ''}>${n}</option>`).join('')}</select>`;
  return `<form class="cartao" id="form-acomp" novalidate><h2>Acompanhamento</h2>
    <div id="erro-acomp" class="erro" role="alert" hidden></div>
    <div class="campos">
      <label>Posição${sel('posicao', POSICOES.map((p) => [p, p]), ac.posicao, 'Não informada')}</label>
      <label>Situação do empresário${sel('empresario_status', R.STATUS_EMPRESARIO.map((s) => [s.id, s.nome]), ac.empresario_status)}</label>
      ${campo('Nome do empresário', 'empresario_nome', ac.empresario_nome)}
      ${campo('Como foi confirmado', 'empresario_fonte', ac.empresario_fonte)}
      ${campo('Data da confirmação', 'empresario_data', ac.empresario_data, 'date', `max="${S.hoje}"`)}
      <label>Etapa<select name="etapa">${R.ETAPAS.map((e) => `<option value="${e.id}" ${e.id === ac.etapa ? 'selected' : ''}>${e.nome}</option>`).join('')}</select></label>
      ${campo('Nota interna (0 a 5)', 'nota', ac.nota ?? 0, 'number', 'min="0" max="5"')}
    </div>
    <p id="dica-etapa" class="dica" hidden></p>
    <div class="campos" id="bloco-responsavel" hidden style="margin-top:10px">
      ${campo('Pai, mãe ou responsável', 'responsavel_nome', ac.responsavel_nome)}
      ${campo('Telefone ou e-mail do responsável', 'responsavel_contato', ac.responsavel_contato)}
      ${campo('Data do consentimento escrito', 'consentimento_data', ac.consentimento_data, 'date', `max="${S.hoje}"`)}
      ${campo('Onde está o documento', 'consentimento_ref', ac.consentimento_ref)}
    </div>
    <div id="bloco-atleta" hidden style="margin-top:10px">${campo('Telefone ou e-mail do atleta', 'atleta_contato', ac.atleta_contato)}</div>
    <label style="margin-top:10px">Observações<textarea name="observacoes">${esc(ac.observacoes)}</textarea></label>
    <div class="linha-botoes"><button class="btn prim">Salvar acompanhamento</button>
      <button type="button" class="btn perigo" data-desacompanhar="${a.id}">Parar de acompanhar</button></div>
    <h2 style="margin-top:18px">Histórico de contatos</h2>
    <div class="campos">
      <label>Data<input id="ct-data" type="date" value="${S.hoje}" max="${S.hoje}"></label>
      <label>Com quem<select id="ct-com">${Object.entries(NOMES_CONTATO).map(([v, n]) => `<option value="${v}">${n}</option>`).join('')}</select></label>
      <label>Canal<input id="ct-canal" placeholder="WhatsApp, telefone, presencial"></label>
      <label>Resumo<input id="ct-resumo"></label>
    </div>
    <p id="ct-erro" class="dica" hidden></p>
    <button type="button" class="btn" id="ct-add" style="margin-top:10px">Registrar contato</button>
    <div style="margin-top:10px">${contatos.length ? contatos.map((c) => `<div class="contato"><small>${R.dataBR(c.data)} · ${NOMES_CONTATO[c.com]}${c.canal ? ' · ' + esc(c.canal) : ''}${c.autor ? ' · registrado por ' + esc(c.autor) : ''}</small>${esc(c.resumo)}</div>`).join('') : '<p class="sub">Nenhum contato registrado.</p>'}</div>
  </form>`;
}

function atualizarFormAcomp() {
  const form = $('#form-acomp');
  if (!form) return;
  const d = { ...Object.fromEntries(new FormData(form).entries()), nascimento: S.ficha.atleta.nascimento };
  const f = R.faixaEtaria(d.nascimento, S.hoje);
  $('#bloco-responsavel').hidden = f?.faixa !== 'responsavel';
  $('#bloco-atleta').hidden = f?.faixa !== 'adulto';
  const select = form.etapa;
  const salva = S.ficha.acompanhamento.etapa;
  for (const o of select.options) {
    const v = R.validarEtapa(d, o.value, S.config, S.hoje);
    o.disabled = !v.ok && o.value !== salva;
    o.textContent = nomeEtapa(o.value) + (v.ok ? '' : ' (bloqueado)');
  }
  const atual = R.validarEtapa(d, select.value, S.config, S.hoje);
  const proxima = R.ETAPAS.filter((e) => e.id !== 'descartado').map((e) => R.validarEtapa(d, e.id, S.config, S.hoje)).find((v) => !v.ok);
  const texto = !atual.ok ? atual.motivo : atual.aviso || proxima?.motivo;
  const dica = $('#dica-etapa');
  dica.hidden = !texto;
  dica.textContent = texto || '';
}

function necessidade(valor, rotuloAlto) {
  const p = Math.round((valor ?? 0.5) * 100);
  return `<span class="perc"><span class="perc-trilho alerta"><i style="width:${p}%"></i></span><b>${p >= 60 ? rotuloAlto : p >= 40 ? 'média' : 'baixa'}</b></span>`;
}

function desenharClube() {
  const { clube: c, competicoes, combinam } = S.ficha;
  const fem = c.genero === 'feminino';
  $('#ficha').innerHTML = `<div class="ficha-corpo">
    ${topoFicha('Clube', esc(c.nome), `${c.uf ? esc(c.uf) + ' · ' : ''}${esc(c.competicao)}${competicoes.length > 1 ? ` · também em ${competicoes.filter((x) => x.competicaoId !== c.competicaoId).map((x) => esc(x.competicao)).join(', ')}` : ''}`)}
    <div class="ficha-rolagem">
      ${competicoes.length > 1 ? `<div class="abas">${competicoes.map((x) => `<button type="button" class="${x.competicaoId === c.competicaoId ? 'ativa' : ''}" data-clube-comp="${esc(x.competicaoId)}">${esc(x.competicao)}</button>`).join('')}</div>` : ''}
      <div class="tiles">
        <div><span>Jogos</span><b>${c.jogos}</b><small>${c.v}V ${c.e}E ${c.d}D</small></div>
        <div><span>Aproveitamento</span><b>${c.aprov}%</b></div>
        <div><span>Gols feitos/jogo</span><b>${dec(c.gpj)}</b></div>
        <div><span>Gols sofridos/jogo</span><b>${dec(c.gcj)}</b></div>
        <div><span>Minutos p/ até 21</span><b>${c.pctJovens ?? '—'}${c.pctJovens !== null ? '%' : ''}</b></div>
        <div><span>Idade média</span><b>${c.idadeMedia !== null ? dec(c.idadeMedia) : '—'}</b></div>
      </div>
      <section class="cartao"><h2>Onde o clube precisa</h2>
        <div class="necessidades">
          <div><span>Ataque</span>${necessidade(c.necAtaque, 'alta')}<small>${dec(c.gpj)} gols feitos por jogo</small></div>
          <div><span>Defesa</span>${necessidade(c.necDefesa, 'alta')}<small>${dec(c.gcj)} gols sofridos por jogo</small></div>
          <div><span>${fem ? 'Goleira' : 'Goleiro'}</span><b class="forte">${c.goleiro ? `${esc(c.goleiro.nome)}${c.goleiro.idade !== null ? `, ${c.goleiro.idade} anos` : ''}` : '—'}</b>
            <small>${c.goleiro ? `${c.goleiro.perc}% dos minutos · ${c.goleirosUsados} ${fem ? 'goleira' : 'goleiro'}${c.goleirosUsados === 1 ? ' usad' + (fem ? 'a' : 'o') : 's usad' + (fem ? 'as' : 'os')}` : ''}</small></div>
        </div>
        <p class="nota-legal">Necessidade medida contra os outros ${c.clubesNaCompeticao - 1} clubes da mesma competição. ${c.titularesFixos} atletas com 70% ou mais dos minutos; ${c.jovensRegulares} atletas de até 21 anos com 40% ou mais.</p>
      </section>
      ${SITE ? '' : `<section class="cartao destaque"><h2>Atletas do portfólio que combinam com o clube</h2>
        ${combinam.length ? `<ol class="indicacoes">${combinam.map((p) => `<li><button type="button" data-portfolio="${esc(p.slug)}">${nota(p.pontos)}<span><b>${esc(p.nome)}</b> · ${esc(p.posicao || 'posição não informada')} · ${p.idade} anos
          <small class="motivos">${esc(p.motivos.join(' · ') || 'Encaixe geral')}</small></span></button></li>`).join('')}</ol>`
          : '<p class="sub">Nenhuma atleta do portfólio com nota 45 ou mais para este clube.</p>'}
      </section>`}
      <section class="cartao"><h2>Elenco utilizado</h2>${c.artilheiros.length ? `<p class="sub">Artilharia: ${c.artilheiros.map((a) => `${esc(a.nome)} (${a.gols})`).join(', ')}</p>` : ''}
        <div class="tabela-caixa sem-borda"><table class="mini">
        <thead><tr><th>Atleta</th><th class="dir">Idade</th><th class="dir">Jogos</th><th class="dir">Tit.</th><th class="dir">Min.</th><th>Minutagem</th><th class="dir">Gols</th></tr></thead>
        <tbody>${c.elenco.map((a) => `<tr class="clicavel" data-atleta="${a.id}"><td><b>${esc(a.nome)}</b>${a.goleiro ? ` <small>${fem ? 'Goleira' : 'Goleiro'}</small>` : ''}</td><td class="dir">${a.idade ?? '—'}</td>
          <td class="dir">${a.jogos}</td><td class="dir">${a.titular}</td><td class="dir">${num(a.minutos)}</td><td>${barra(a.perc)}</td><td class="dir">${a.gols || ''}</td></tr>`).join('')}</tbody></table></div></section>
    </div></div>`;
}

function desenharPortfolio() {
  const { atleta: p, porComp, comparacao, indicados, semDados } = S.ficha;
  const f = R.faixaEtaria(p.nascimento, S.hoje);
  $('#ficha').innerHTML = `<div class="ficha-corpo">
    ${topoFicha('Portfólio', esc(p.nome), `${esc(p.posicao || 'Posição não informada')}${p.posicaoSecundaria ? ' / ' + esc(p.posicaoSecundaria) : ''} · ${f ? f.idade + ' anos' : 'idade não informada'} · ${esc(p.clubeAtual || 'sem clube informado')}`)}
    <div class="ficha-rolagem">
      <div class="faixa portfolio"><b>${esc(p.situacao || 'Situação não informada')}</b>${esc(p.categoria || '')}${p.nacionalidade ? ' · ' + esc(p.nacionalidade) : ''}
        · <a href="${esc(p.url)}" target="_blank" rel="noopener">abrir perfil público</a>${p.baseId ? ` · <button type="button" class="link" data-atleta="${p.baseId}">abrir na base oficial</button>` : ''}</div>
      ${f && f.faixa !== 'adulto' ? `<div class="faixa ${f.faixa}"><b>${f.idade} anos: ${R.ROTULOS_FAIXA[f.faixa].toLowerCase()}</b>Contrato e comissão bloqueados até ${R.dataBR(f.maioridadeEm)} pelas regras de representação de menores.</div>` : ''}
      <section class="cartao destaque"><h2>Clubes indicados</h2>
        ${semDados ? '<p class="sub">Atleta com menos de 15 anos: não há competição nacional coletada para comparar.</p>'
          : `<p class="sub">${p.baseId ? 'Baseado na minutagem oficial das súmulas (CBF e federações)' : 'Baseado na minutagem informada no portfólio (a atleta não aparece nas competições já coletadas)'}, na posição do portfólio${p.perfil.uf ? ` e na região (${esc(p.perfil.uf)})` : ''}.</p>
            ${listaIndicacoes(indicados, 'Ainda não há clubes do mesmo gênero na base. Colete as competições femininas em "Base de dados".')}`}
      </section>
      ${comparacao.length ? `<section class="cartao"><h2>Minutagem: portfólio x CBF</h2><div class="tabela-caixa sem-borda"><table class="mini">
        <thead><tr><th>Competição</th><th class="dir">Portfólio</th><th class="dir">CBF</th><th class="dir">Diferença</th></tr></thead>
        <tbody>${comparacao.map((c) => `<tr><td>${esc(c.competicao)}${c.ano ? ' ' + esc(c.ano) : ''}</td><td class="dir">${num(c.portfolio.minutos)} min<small>${c.portfolio.jogos} jogos</small></td>
          <td class="dir">${num(c.cbf.minutos)} min<small>${c.cbf.jogos} jogos · ${c.cbf.perc}%</small></td>
          <td class="dir ${c.diferenca === 0 ? '' : 'difere'}">${c.diferenca === 0 ? 'igual' : (c.diferenca > 0 ? '+' : '') + num(c.diferenca)}</td></tr>`).join('')}</tbody></table></div>
        <p class="nota-legal">Diferenças indicam que a ficha do portfólio pode estar desatualizada ou que a contagem de minutos foi feita de outro jeito.</p></section>` : ''}
      ${porComp.length ? `<section class="cartao"><h2>Na base da CBF</h2><div class="tabela-caixa sem-borda"><table class="mini">
        <thead><tr><th>Competição</th><th>Clube</th><th class="dir">Jogos</th><th class="dir">Min.</th><th>Minutagem</th><th class="dir">Gols</th></tr></thead>
        <tbody>${porComp.map((c) => `<tr><td>${esc(c.competicao)}</td><td>${esc(c.clube || '')}</td><td class="dir">${c.jogos}</td><td class="dir">${num(c.minutos)}</td><td>${barra(c.perc)}</td><td class="dir">${c.gols}</td></tr>`).join('')}</tbody></table></div></section>` : ''}
      ${p.minutagem.length ? `<section class="cartao"><h2>Minutagem informada no portfólio</h2><div class="tabela-caixa sem-borda"><table class="mini">
        <thead><tr><th>Competição</th><th>Time</th><th class="dir">Jogos</th><th class="dir">Tit.</th><th class="dir">Min.</th></tr></thead>
        <tbody>${p.minutagem.map((c) => `<tr><td>${esc(c.competicao)}${c.ano ? ' ' + esc(c.ano) : ''}</td><td>${esc(c.time || '')}</td><td class="dir">${c.jogos}</td><td class="dir">${c.titular}</td><td class="dir">${num(c.minutos)}</td></tr>`).join('')}</tbody></table></div>
        ${p.minutagemAtualizada ? `<p class="nota-legal">Atualizada em ${R.dataBR(p.minutagemAtualizada)}.</p>` : ''}</section>` : ''}
    </div></div>`;
}

// ---------------- Clubes ----------------

async function renderClubes() {
  if (!S.totais.jogos) return baseVazia('Clubes');
  const f = S.filtrosClubes;
  const comps = S.comps.filter((c) => !f.genero || c.genero === f.genero).map((c) => [c.id, `${c.nome} ${c.ano}`]);
  $('#conteudo').innerHTML = `
    <div class="topo"><div><p class="olho">Mercado</p><h1>Clubes</h1><p class="sub">Resultados, gols, uso de jovens e necessidade de cada clube nas competições coletadas. Clique num clube para ver o elenco${SITE ? '' : ' e as atletas do portfólio que combinam com ele'}.</p></div></div>
    <form class="filtros-grade cartao ${S.filtrosAbertos['form-clubes'] ? '' : 'filtros-recolhidos'}" id="form-clubes">
      <label class="largo">Nome<input name="q" type="search" value="${esc(f.q)}"></label>
      <label>Gênero<select name="genero">${opcoes([['masculino', 'Masculino'], ['feminino', 'Feminino']], f.genero, 'Todos')}</select></label>
      <label class="largo">Competição<select name="comp">${opcoes(comps, f.comp, 'Todas coletadas')}</select></label>
      <label>Estado<select name="uf">${opcoes(S.ufs.map((u) => [u, u]), f.uf, 'Brasil inteiro')}</select></label>
      <label class="largo">Ordenar por<select name="ordem">${opcoes([['aprov', 'Melhor aproveitamento'], ['jovens', 'Mais minutos para jovens'], ['ataque', 'Mais precisa de ataque'], ['defesa', 'Mais precisa de defesa'], ['nome', 'Nome']], f.ordem, null)}</select></label>
      ${botaoFiltros('form-clubes')}
    </form>
    <div id="lista-clubes"><div class="cartao vazio">Carregando…</div></div>`;
  listarClubes();
}

let ultimaClubes = 0;
async function listarClubes() {
  const id = ++ultimaClubes;
  const lista = await api('GET', '/api/clubes?' + new URLSearchParams(Object.entries(S.filtrosClubes).filter(([, v]) => v !== '')));
  if (id !== ultimaClubes) return;
  const el = $('#lista-clubes');
  if (!el) return;
  if (!lista.length) { el.innerHTML = '<div class="cartao vazio">Nenhum clube com esses filtros.</div>'; return; }
  el.innerHTML = `<p class="contagem">${num(lista.length)} clubes.</p><div class="tabela-caixa tabela-cartoes"><table>
    <thead><tr><th>Clube</th><th>Competição</th><th class="dir">Jogos</th><th class="dir">Aprov.</th><th class="dir">Gols feitos</th><th class="dir">Gols sofridos</th><th>Minutos p/ até 21</th><th class="dir">Idade média</th><th>Goleiro(a)</th></tr></thead>
    <tbody>${lista.map((c) => `<tr data-clube="${c.id}" data-comp="${esc(c.competicaoId)}" tabindex="0">
      <td class="cartao-largo"><b>${esc(c.nome)}</b><small>${esc(c.uf || '')}</small></td><td class="cartao-largo"><small class="forte">${esc(c.competicao)}</small></td>
      <td class="dir" data-rotulo="Jogos">${c.jogos}<small>${c.v}V ${c.e}E ${c.d}D</small></td><td class="dir num" data-rotulo="Aprov.">${c.aprov}%</td>
      <td class="dir" data-rotulo="Gols feitos">${dec(c.gpj)}<small>por jogo</small></td><td class="dir" data-rotulo="Gols sofridos">${dec(c.gcj)}<small>por jogo</small></td>
      <td class="cartao-duplo" data-rotulo="Minutos p/ até 21">${c.pctJovens !== null ? barra(c.pctJovens) : '—'}</td><td class="dir" data-rotulo="Idade média">${c.idadeMedia !== null ? dec(c.idadeMedia) : '—'}</td>
      <td class="cartao-largo" data-rotulo="Goleiro(a)">${c.goleiro ? `${esc(c.goleiro.nome)}<small>${c.goleiro.idade ?? '—'} anos · ${c.goleiro.perc}%</small>` : '—'}</td></tr>`).join('')}</tbody></table></div>`;
}

// ---------------- Portfólio ----------------

async function renderPortfolio() {
  $('#conteudo').innerHTML = '<div class="topo"><div><p class="olho">Carteira de atletas</p><h1>Portfólio</h1></div></div><div class="cartao vazio">Lendo o portfólio…</div>';
  const r = await api('GET', '/api/portfolio');
  if (S.view !== 'portfolio') return;
  const grupos = [['feminino', 'Feminino'], ['masculino', 'Masculino']];
  const cartao = (p) => `<button type="button" class="cartao atleta-gf" data-portfolio="${esc(p.slug)}">
    <span class="posicao-gf">${esc(p.posicao || 'Posição não informada')}</span>
    <span class="topo-cartao"><b>${esc(p.nome)}</b>${p.faixa ? selo(p.faixa) : ''}</span>
    <small>${p.idade ?? '—'} anos · ${esc(p.clubeAtual || 'sem clube')}</small>
    <small>${esc(p.situacao || '')}</small>
    <span class="dados-base">${p.base ? `<b>${num(p.base.minutos)} min oficiais</b> · ${p.base.perc}% · ${esc(p.base.competicoes.join(', '))}` : p.minutosPortfolio ? `${num(p.minutosPortfolio)} min informados no portfólio · fora das competições coletadas` : 'Sem minutagem registrada'}</span>
    ${p.semDados ? '<span class="sub">Menos de 15 anos: sem comparação nacional</span>' : p.indicados.length ? `<span class="mini-indicados">${p.indicados.map((i) => `<span>${nota(i.pontos)} ${esc(i.clube.nome)}</span>`).join('')}</span>` : '<span class="sub">Sem clubes do mesmo gênero na base</span>'}
  </button>`;
  $('#conteudo').innerHTML = `
    <div class="topo"><div><p class="olho">Carteira de atletas</p><h1>Portfólio</h1><p class="sub">${r.atletas.length} atletas lidos do site do portfólio. Cada cartão mostra os três clubes mais indicados. Clique para ver a lista completa, os motivos e a minutagem comparada com a CBF.</p></div></div>
    ${r.erro ? `<div class="erro">${esc(r.erro)}</div>` : ''}
    ${grupos.map(([g, t]) => {
      const lista = r.atletas.filter((p) => p.genero === g);
      return lista.length ? `<h2 class="secao">${t}</h2><div class="grade-cartoes">${lista.map(cartao).join('')}</div>` : '';
    }).join('')}
    <p class="nota-legal">Fonte: ${esc(r.pasta)}. O app só lê essas fichas, sem alterá-las.</p>`;
}

// ---------------- Competições ----------------

const NOMES_FONTE = { cbf: 'CBF', fmf: 'Federação Mineira', fpf: 'Federação Paulista', fes: 'Federação Capixaba', fbf: 'Federação Bahiana', fgf: 'Federação Gaúcha', fcf: 'Federação Catarinense', fpr: 'Federação Paranaense (PR)', fpa: 'Federação Paraense (PA)' };
// Regiões das competições: nacionais (CBF) e cada estado com estadual coletado.
const REGIOES_COMP = [['', 'Nacionais (CBF)'], ['MG', 'Minas Gerais'], ['SP', 'São Paulo'], ['ES', 'Espírito Santo'], ['BA', 'Bahia'], ['RS', 'Rio Grande do Sul'], ['SC', 'Santa Catarina'], ['PR', 'Paraná'], ['PA', 'Pará']];
const nomeRegiao = (uf) => (REGIOES_COMP.find(([u]) => u === (uf || '')) || [uf, uf])[1];
const ordemRegiao = (uf) => { const i = REGIOES_COMP.findIndex(([u]) => u === (uf || '')); return i < 0 ? 99 : i; };
const COMP_FILTROS_VAZIOS = { clube: '', idadeMax: '', faixa: '', minMin: '', uf: '', nomeClube: '', nomeAtleta: '', anoNasc: '', clubeExato: null };
Object.assign(S, { generoComps: '', ufComps: '*', compId: null, comp: null, compAba: 'destaques', compFiltros: { ...COMP_FILTROS_VAZIOS } });

async function renderCompeticoes() {
  const cab = `<div class="topo"><div><p class="olho">Vitrine</p><h1>Competições</h1>
    <p class="sub">Entre numa competição para ver quem está se destacando nela. O índice de destaque compara cada atleta só com quem jogou a mesma competição.</p></div>
    <div class="chips">${[['', 'Todas'], ['feminino', 'Feminino'], ['masculino', 'Masculino']].map(([v, n]) => `<button type="button" class="${S.generoComps === v ? 'ativa' : ''}" data-comp-genero="${v}">${n}</button>`).join('')}</div></div>`;
  $('#conteudo').innerHTML = cab + '<div class="cartao vazio">Carregando as competições…</div>';
  const [lista, situacao] = await Promise.all([api('GET', '/api/competicoes'), api('GET', '/api/coleta').catch(() => null)]);
  if (S.view !== 'competicoes') return;
  if (!lista.length) { baseVazia('Competições'); return; }
  // Competições ainda na fila não têm jogos: avisa que vão aparecer aqui quando a coleta delas terminar.
  const col = situacao && situacao.coleta;
  const nomeDaFila = (id) => { const x = (S.catalogo || []).find((k) => `${k.caminho}/${String(id).split('/').pop()}` === id); return x ? x.nome : id; };
  const avisoFila = col && col.rodando ? `<div class="faixa neutra aviso-fila"><b>Coleta em andamento: ${esc(col.competicao?.nome || '')}</b>
    ${col.fila.length ? `Na fila, ${col.fila.length} ${col.fila.length === 1 ? 'competição' : 'competições'}: ${esc(col.fila.map(nomeDaFila).join(', '))}. ` : ''}Cada uma aparece aqui quando a coleta dela termina. O app precisa ficar aberto.</div>` : '';
  const cartao = (c) => `<button type="button" class="cartao comp-cartao" data-competicao="${esc(c.id)}">
    <span class="posicao-gf">${c.grupo === 'Base' ? 'Base' : 'Profissional'}${c.uf ? ` · Estadual ${esc(c.uf)}` : c.nivel ? ` · ${c.nivel}ª divisão` : ''}</span>
    <span class="comp-nome">${esc(c.nome)} <small>${esc(c.ano)}</small></span>
    <span class="comp-numeros"><span><b>${num(c.jogos)}</b> jogos</span><span><b>${num(c.clubes)}</b> clubes</span><span><b>${num(c.atletas)}</b> atletas</span></span>
    ${c.destaques.length ? `<span class="comp-destaques"><span class="meta-rot">Em destaque</span>${c.destaques.map((d) => `<span>${nota(d.indice)}<span><b>${esc(d.nome)}</b><small>${esc(d.clube || '')}${d.idade !== null ? ` · ${d.idade} anos` : ''}</small></span></span>`).join('')}</span>`
      : '<span class="sub">Ainda sem atletas com minutos suficientes para o ranking.</span>'}
    <span class="comp-rodape">${esc(NOMES_FONTE[c.fonte] || c.fonte)}${c.coletado_em ? ` · atualizada em ${R.dataBR(c.coletado_em.slice(0, 10))}` : ''}${c.status !== 'pronta' ? ' · coleta em andamento ou incompleta' : ''}<span class="seta">Ver destaques →</span></span>
  </button>`;
  const grupos = [['feminino', 'Feminino'], ['masculino', 'Masculino']].filter(([g]) => !S.generoComps || S.generoComps === g);
  // Filtro por estado (só os que têm competição coletada no gênero escolhido).
  const visiveis = lista.filter((c) => !S.generoComps || c.genero === S.generoComps);
  const regioes = REGIOES_COMP.filter(([uf]) => visiveis.some((c) => (c.uf || '') === uf));
  if (S.ufComps !== '*' && !regioes.some(([uf]) => uf === S.ufComps)) S.ufComps = '*';
  const filtroUf = regioes.length > 1 ? `<div class="chips chips-uf">${[['*', 'Todos']].concat(regioes.map(([uf, n]) => [uf, uf ? uf : 'Nacionais'])).map(([v, n]) => `<button type="button" class="${S.ufComps === v ? 'ativa' : ''}" data-comp-uf="${v}" title="${esc(v === '*' ? 'Todas as regiões' : nomeRegiao(v))}">${n}</button>`).join('')}</div>` : '';
  const marcadas = Object.values(EDICOES).filter((e) => edicaoMarcada(e.id) && !lista.some((c) => c.id === e.id)
    && (!S.generoComps || S.generoComps === e.genero) && (S.ufComps === '*' || S.ufComps === e.uf));
  const emBreve = marcadas.length ? `<h2 class="secao">Próxima competição</h2><div class="grade-cartoes comp-grade">${marcadas.map(cartaoEdicao).join('')}</div>` : '';
  $('#conteudo').innerHTML = cab + avisoFila + filtroUf + emBreve + grupos.map(([g, t]) => {
    const doGenero = lista.filter((c) => c.genero === g && (S.ufComps === '*' || (c.uf || '') === S.ufComps))
      .sort((a, b) => ordemRegiao(a.uf) - ordemRegiao(b.uf) || (a.grupo === 'Base') - (b.grupo === 'Base') || (a.nivel ?? 9) - (b.nivel ?? 9) || a.nome.localeCompare(b.nome));
    if (!doGenero.length) return '';
    const porRegiao = [...new Set(doGenero.map((c) => c.uf || ''))];
    return `<h2 class="secao">${t}</h2>` + porRegiao.map((uf) => `${porRegiao.length > 1 || uf ? `<h3 class="subsecao">${esc(nomeRegiao(uf))}</h3>` : ''}
      <div class="grade-cartoes comp-grade">${doGenero.filter((c) => (c.uf || '') === uf).map(cartao).join('')}</div>`).join('');
  }).join('') + '<p class="nota-legal">Para incluir mais competições, use "Base de dados".</p>';
}

function abrirCompeticao(id) {
  fecharFichaNavegando();
  Object.assign(S, { view: 'competicao', compId: id, comp: null, compAba: null, compRank: 'linha', compFiltros: { ...COMP_FILTROS_VAZIOS } });
  render();
  window.scrollTo(0, 0);
}

async function renderCompeticao() {
  $('#conteudo').innerHTML = '<div class="topo"><div><button type="button" class="link" data-view="competicoes">← Todas as competições</button></div></div><div class="cartao vazio">Calculando os destaques…</div>';
  if (edicaoMarcada(S.compId)) { await renderEdicao(EDICOES[S.compId]); return; }
  const p = await api('GET', `/api/competicoes/${encodeURIComponent(S.compId)}`);
  if (S.view !== 'competicao' || S.compId !== p.comp.id) return;
  S.comp = p;
  Object.assign(S, { clubesDaBase: null, inscritosDe: null });
  if (!S.compAba) S.compAba = p.kpis.ranking && p.kpis.ranking.linha + p.kpis.ranking.goleiros ? 'ranking' : 'destaques';
  desenharCompeticao();
}

const ABAS_COMP = [
  ['ranking', 'Ranking'],
  ['destaques', 'Destaques'], ['revelacoes', 'Revelações'], ['artilharia', 'Artilharia'], ['utilizadas', 'Mais utilizadas'],
  ['goleiras', 'Goleiras'], ['porclube', 'Destaque de cada clube'], ['clubes', 'Clubes'], ['grupos', 'Grupos e jogos'], ['inscritos', 'Atletas inscritos'], ['gf', 'Atletas do portfólio'],
];

// Abas do painel que mostram a edição marcada (grupos da primeira fase e inscritos).
const daEdicao = (aba) => aba === 'grupos' || aba === 'inscritos';

function listaDaAba(aba = S.compAba) {
  const p = S.comp;
  const f = S.compFiltros;
  const min = f.minMin !== '' ? Number(f.minMin) : p.kpis.minMin;
  const base = p.atletas.filter((a) => (!f.clube || a.clube_id === f.clube)
    && (f.idadeMax === '' || (a.idade !== null && a.idade <= Number(f.idadeMax)))
    && (!f.faixa || a.faixa === f.faixa));
  const comMinutos = base.filter((a) => a.minutos >= min);
  const porIndice = (x, y) => y.indice - x.indice || y.minutos - x.minutos;
  const idadeRevelacao = p.comp.idadeMax ? p.comp.idadeMax - 2 : 21;
  switch (aba) {
    case 'ranking': return base.filter((a) => a.rank && Boolean(a.rank.goleiro) === (S.compRank === 'goleiros') && (f.minMin === '' || a.minutos >= min))
      .sort((x, y) => x.rank.posicao - y.rank.posicao);
    case 'destaques': return comMinutos.sort(porIndice);
    case 'revelacoes': return comMinutos.filter((a) => a.idade !== null && a.idade <= idadeRevelacao).sort(porIndice);
    case 'artilharia': return base.filter((a) => a.gols > 0).sort((x, y) => y.gols - x.gols || y.g90 - x.g90);
    case 'utilizadas': return comMinutos.sort((x, y) => y.perc - x.perc || y.minutos - x.minutos);
    case 'goleiras': return comMinutos.filter((a) => a.goleiro).sort((x, y) => (x.gs90 ?? 99) - (y.gs90 ?? 99) || y.minutos - x.minutos);
    case 'porclube': {
      const melhor = new Map();
      for (const a of comMinutos.sort(porIndice)) if (!melhor.has(a.clube_id)) melhor.set(a.clube_id, a);
      return [...melhor.values()];
    }
    case 'gf': return p.gf.filter((a) => base.some((b) => b.id === a.id)).sort(porIndice);
    default: return [];
  }
}

function desenharCompeticao() {
  const p = S.comp;
  const c = p.comp;
  const k = p.kpis;
  const fem = c.genero === 'feminino';
  const rotuloAba = (id, nome) => (id === 'goleiras' && !fem ? 'Goleiros' : id === 'gf' ? `${nome} (${p.gf.length})` : nome);
  const idadeRev = c.idadeMax ? c.idadeMax - 2 : 21;
  $('#conteudo').innerHTML = `
    <div class="topo"><div><button type="button" class="link" data-view="competicoes">← Todas as competições</button>
      <p class="olho" style="margin-top:14px">${c.genero === 'feminino' ? 'Feminino' : 'Masculino'} · ${c.grupo === 'Base' ? 'Base' : 'Profissional'}${c.uf ? ` · Estadual ${esc(c.uf)}` : c.nivel ? ` · ${c.nivel}ª divisão` : ''}</p>
      <h1>${esc(c.nome)} ${esc(c.ano)}</h1>
      <p class="sub">Fonte: ${esc(NOMES_FONTE[c.fonte] || c.fonte)}${c.coletado_em ? `, atualizada em ${R.dataBR(c.coletado_em.slice(0, 10))}` : ''}. ${k.ranking ? `O ranking considera quem jogou ao menos ${num(k.ranking.minimo)} minutos; os destaques, ${num(k.minMin)}.` : `O ranking considera quem jogou ao menos ${num(k.minMin)} minutos.`}</p></div>
      <div class="linha-botoes" style="margin:0"><button class="btn" data-exportar-comp>Exportar lista</button>${SITE ? '' : `<button class="btn" data-atualizar-comp="${esc(c.caminho)}">Atualizar dados</button>`}</div></div>
    <div class="tiles tiles-comp">
      <div><span>Jogos</span><b>${num(k.jogos)}</b></div>
      <div><span>Gols</span><b>${num(k.gols)}</b><small>${k.jogos ? dec(k.gols / k.jogos) : '0'} por jogo</small></div>
      <div><span>Clubes</span><b>${num(k.clubes)}</b></div>
      <div><span>Atletas</span><b>${num(k.atletas)}</b><small>${num(k.ranking ? k.ranking.linha + k.ranking.goleiros : k.elegiveis)} no ranking</small></div>
      <div><span>Idade mediana</span><b>${k.idadeMediana !== null ? dec(k.idadeMediana) : '—'}</b><small>${k.idadeMediana !== null ? 'de quem está no ranking' : 'sem datas de nascimento'}</small></div>
      ${SITE ? '' : `<div><span>Do portfólio</span><b>${p.gf.length}</b></div>`}
    </div>
    <div class="abas abas-comp">${ABAS_COMP.filter(([id]) => (!SITE || id !== 'gf') && (id !== 'ranking' || k.ranking) && (!daEdicao(id) || EDICOES[c.id])).map(([id, nome]) => `<button type="button" class="${S.compAba === id ? 'ativa' : ''}" data-comp-aba="${id}">${rotuloAba(id, nome)}</button>`).join('')}</div>
    <form class="filtros-grade cartao filtros-comp" id="form-comp" ${S.compAba === 'clubes' || daEdicao(S.compAba) ? 'hidden' : ''}>
      <label class="largo">Clube<select name="clube">${opcoes(p.clubes.map((x) => [x.id, `${x.nome}${x.uf ? ' · ' + x.uf : ''}`]), S.compFiltros.clube, 'Todos os clubes')}</select></label>
      <label>Idade até<input name="idadeMax" type="number" min="10" max="45" value="${esc(S.compFiltros.idadeMax)}"></label>
      <label>Faixa de idade<select name="faixa">${opcoes(Object.entries(R.ROTULOS_FAIXA), S.compFiltros.faixa, 'Todas')}</select></label>
      <label class="largo">Minutos mínimos<input name="minMin" type="number" min="0" step="45" placeholder="${S.compAba === 'ranking' ? k.ranking.minimo : k.minMin} (padrão ${S.compAba === 'ranking' ? 'do ranking' : 'da competição'})" value="${esc(S.compFiltros.minMin)}"></label>
    </form>
    ${S.compAba === 'clubes' && filtraClubes(c) ? formClubesComp(p) : ''}
    ${daEdicao(S.compAba) ? formEdicao(EDICOES[c.id]) : ''}
    ${S.compAba === 'ranking' ? `<div class="chips chips-rank">${[['linha', 'Jogadores de linha'], ['goleiros', 'Goleiros']].map(([v, n]) => `<button type="button" class="${S.compRank === v ? 'ativa' : ''}" data-comp-rank="${v}">${n}</button>`).join('')}</div>` : ''}
    <p class="explica-aba">${{
      ranking: !k.ranking ? '' : k.ranking.linha + k.ranking.goleiros ? explicaRanking(k.ranking) : `O ranking aparece quando os primeiros atletas chegarem a ${num(k.ranking.minimo)} minutos, na segunda rodada. Até lá, veja a aba Destaques.`,
      destaques: 'Maiores índices de destaque da competição: uso pelo técnico, titularidade, produção, idade e campanha do time.',
      revelacoes: `Atletas de até ${idadeRev} anos com minutos suficientes, ordenadas pelo índice.`,
      artilharia: 'Quem mais marcou. Empates são desfeitos pelos gols a cada 90 minutos.',
      utilizadas: 'Quem mais jogou em relação aos minutos possíveis do próprio clube.',
      goleiras: `${fem ? 'Goleiras' : 'Goleiros'} com menos gols sofridos a cada 90 minutos em campo (estimativa pelos minutos jogados).`,
      porclube: 'A atleta de maior índice de cada clube: bom ponto de partida para conhecer todas as equipes.',
      clubes: `Campanha dos clubes nesta competição. Clique num clube para ver o elenco${SITE ? '' : ' e as atletas do portfólio que combinam com ele'}.`,
      grupos: 'Grupos, sedes e tabela da primeira fase, como a FPF divulgou antes do início.',
      inscritos: 'Quem cada clube inscreveu, pela lista preliminar da FPF.',
      gf: 'Atletas do portfólio que jogaram esta competição, com a posição de cada uma no ranking de destaques.',
    }[S.compAba]}</p>
    <div id="${daEdicao(S.compAba) ? 'lista-edicao' : 'lista-comp'}"></div>`;
  if (daEdicao(S.compAba)) carregarClubesDaEdicao().then(desenharListaEdicao).catch((e) => avisar(e.message)); else desenharListaComp();
}

// Clubes por estado: só na Copinha, que reúne clubes do país inteiro.
const filtraClubes = (c) => c.caminho === 'fpf/copinha';
const NOMES_UF = { AC: 'Acre', AL: 'Alagoas', AM: 'Amazonas', AP: 'Amapá', BA: 'Bahia', CE: 'Ceará', DF: 'Distrito Federal', ES: 'Espírito Santo', GO: 'Goiás', MA: 'Maranhão', MG: 'Minas Gerais', MS: 'Mato Grosso do Sul', MT: 'Mato Grosso', PA: 'Pará', PB: 'Paraíba', PE: 'Pernambuco', PI: 'Piauí', PR: 'Paraná', RJ: 'Rio de Janeiro', RN: 'Rio Grande do Norte', RO: 'Rondônia', RR: 'Roraima', RS: 'Rio Grande do Sul', SC: 'Santa Catarina', SE: 'Sergipe', SP: 'São Paulo', TO: 'Tocantins' };
const semAcento = (v) => String(v || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

function formClubesComp(p) {
  const porUf = new Map();
  for (const x of p.clubes) if (x.uf) porUf.set(x.uf, (porUf.get(x.uf) || 0) + 1);
  const estados = [...porUf].map(([uf, n]) => [uf, `${NOMES_UF[uf] || uf} (${n})`]).sort((a, b) => a[1].localeCompare(b[1]));
  return `<form class="filtros-grade cartao filtros-comp" id="form-clubes-comp">
      <label class="largo">Estado<select name="uf">${opcoes(estados, S.compFiltros.uf, `Todos os estados (${p.clubes.length})`)}</select></label>
      <label class="largo">Nome do clube<input name="nomeClube" type="search" value="${esc(S.compFiltros.nomeClube)}"></label>
    </form>`;
}

// A posição (#) é sempre a da competição inteira, mesmo com o filtro ligado.
function clubesDaAba() {
  const f = S.compFiltros;
  const nome = semAcento(f.nomeClube).trim();
  return S.comp.clubes.map((x, i) => ({ ...x, posicao: i + 1 }))
    .filter((x) => (!f.uf || x.uf === f.uf) && (!nome || semAcento(x.nome).includes(nome)));
}

function explicaRanking(r) {
  const comum = `Nota de 0 a 100, só com números das súmulas, para quem jogou ao menos ${num(r.minimo)} minutos.`;
  return S.compRank === 'goleiros'
    ? `${comum} Conta gols sofridos com o goleiro em campo (45), jogos sem sofrer gol (25), presença nos jogos do time (15) e minutos de mata-mata (15).`
    : `${comum} Conta gols (35), gols decisivos, que empataram ou abriram vantagem (15), saldo do time com o atleta em campo (20), presença (15) e minutos de mata-mata (15). Pênalti vale 0,75 gol. A súmula não informa assistências nem posição: zagueiros e laterais aparecem menos aqui.`;
}

function desenharRanking(el, lista) {
  const gol = S.compRank === 'goleiros';
  const mostrar = lista.slice(0, 100);
  const sinal = (n) => (n > 0 ? `+${n}` : String(n));
  el.innerHTML = `<p class="contagem">${num(lista.length)} ${gol ? 'goleiros' : 'atletas'}${lista.length > mostrar.length ? `, mostrando os ${mostrar.length} primeiros (a planilha traz todos)` : ''}.</p>
    <div class="tabela-caixa tabela-cartoes"><table class="tabela-destaques">
    <thead><tr><th>#</th><th>Atleta</th><th>Idade</th><th class="dir">Jogos</th><th class="dir">Minutos</th>${gol
      ? '<th class="dir">Sofridos</th><th class="dir">Sem sofrer</th>' : '<th class="dir">Gols</th><th class="dir">Decisivos</th><th class="dir">Saldo em campo</th>'}<th class="dir">Nota</th></tr></thead>
    <tbody>${mostrar.map((a) => `<tr data-abrir="${esc(a.id)}" tabindex="0">
      <td class="rank">${a.rank.posicao}</td>
      <td class="cartao-duplo"><b>${esc(a.apelido || a.nome)}</b>${a.acompanhando ? ' <span class="selo azul">Acompanhando</span>' : ''}
        <small>${esc(a.nome)}</small><small>${esc(a.clube || '')}${a.uf ? ' · ' + esc(a.uf) : ''}</small></td>
      <td class="cartao-largo cartao-idade">${a.idade ?? '—'}${a.idade !== null ? ' anos' : ''}<br>${selo(a.faixa)}</td>
      <td class="dir" data-rotulo="Jogos">${a.jogos}<small>${a.titular} titular</small></td>
      <td class="dir" data-rotulo="Minutos">${num(a.minutos)}<small>${num(a.rank.mataMata)} mata-mata</small></td>
      ${gol ? `<td class="dir" data-rotulo="Sofridos">${a.rank.contra}<small>${dec(a.rank.sofridos90)} por 90'</small></td><td class="dir" data-rotulo="Sem sofrer">${a.rank.semSofrer}<small>${a.rank.semSofrer === 1 ? 'jogo' : 'jogos'}</small></td>`
        : `<td class="dir" data-rotulo="Gols">${a.gols}${a.rank.penaltis ? `<small>${a.rank.penaltis} de pênalti</small>` : ''}</td><td class="dir" data-rotulo="Decisivos">${a.rank.decisivos}</td>
        <td class="dir" data-rotulo="Saldo">${sinal(a.rank.saldo)}<small>${a.rank.pro} fez, ${a.rank.contra} sofreu</small></td>`}
      <td class="dir" data-rotulo="Nota">${nota(a.rank.nota)}</td></tr>`).join('')}</tbody></table></div>`;
}

function desenharListaComp() {
  const p = S.comp;
  const el = $('#lista-comp');
  if (!el) return;
  if (S.compAba === 'clubes') {
    const clubes = clubesDaAba();
    if (!clubes.length) { el.innerHTML = '<div class="cartao vazio">Nenhum clube com esses filtros.</div>'; return; }
    const contagem = filtraClubes(p.comp) ? `<p class="contagem">${num(clubes.length)} ${clubes.length === 1 ? 'clube' : 'clubes'}${S.compFiltros.uf ? ` · ${esc(NOMES_UF[S.compFiltros.uf] || S.compFiltros.uf)}` : ''}.</p>` : '';
    el.innerHTML = `${contagem}<div class="tabela-caixa"><table>
      <thead><tr><th>#</th><th>Clube</th><th class="dir">Jogos</th><th class="dir">Aprov.</th><th class="dir">Gols feitos</th><th class="dir">Gols sofridos</th><th>Destaque do clube</th></tr></thead>
      <tbody>${clubes.map((x) => {
        const melhor = p.atletas.find((a) => a.clube_id === x.id && a.elegivel);
        return `<tr data-clube="${esc(x.id)}" data-comp="${esc(p.comp.id)}" tabindex="0"><td class="rank">${x.posicao}</td>
          <td><b>${esc(x.nome)}</b><small>${esc(x.uf || '')}</small></td><td class="dir">${x.jogos}<small>${x.v}V ${x.e}E ${x.d}D</small></td>
          <td class="dir num">${x.aprov}%</td><td class="dir">${dec(x.gpj)}<small>por jogo</small></td><td class="dir">${dec(x.gcj)}<small>por jogo</small></td>
          <td>${melhor ? `${nota(melhor.indice)} <span class="inline-nome">${esc(melhor.apelido || melhor.nome)}</span>` : '—'}</td></tr>`;
      }).join('')}</tbody></table></div>`;
    return;
  }
  const lista = listaDaAba();
  if (!lista.length) {
    el.innerHTML = `<div class="cartao vazio">${S.compAba === 'gf' ? 'Nenhuma atleta do portfólio jogou esta competição (ou ela ainda não foi ligada à base).' : 'Nenhuma atleta com esses filtros.'}</div>`;
    return;
  }
  if (S.compAba === 'ranking') { desenharRanking(el, lista); return; }
  const goleiras = S.compAba === 'goleiras';
  const mostrar = lista.slice(0, 100);
  el.innerHTML = `<p class="contagem">${num(lista.length)} atletas${lista.length > mostrar.length ? `, mostrando as ${mostrar.length} primeiras (a planilha traz todas)` : ''}.</p>
    <div class="tabela-caixa"><table class="tabela-destaques">
    <thead><tr><th>#</th><th>Atleta</th><th>Idade</th><th class="dir">Jogos</th><th class="dir">Minutos</th><th>Minutagem</th><th class="dir">${goleiras ? "Sofridos/90'" : 'Gols'}</th><th class="dir">Índice</th><th>Por quê</th></tr></thead>
    <tbody>${mostrar.map((a, i) => `<tr ${S.compAba === 'gf' ? `data-portfolio="${esc(a.slug)}"` : `data-abrir="${esc(a.id)}"`} tabindex="0">
      <td class="rank">${i + 1}</td>
      <td><b>${esc(S.compAba === 'gf' ? a.nome : a.apelido || a.nome)}</b>${a.acompanhando ? ' <span class="selo azul">Acompanhando</span>' : ''}
        <small>${esc(S.compAba === 'gf' ? (a.posicaoCampo || '') : a.nome)}</small><small>${esc(a.clube || '')}${a.uf ? ' · ' + esc(a.uf) : ''}${a.naturalidade ? ' · natural de ' + esc(a.naturalidade) : ''}</small></td>
      <td>${a.idade ?? '—'}${a.idade !== null ? ' anos' : ''}<br>${selo(a.faixa)}</td>
      <td class="dir">${a.jogos}<small>${a.titular} titular</small></td>
      <td class="dir">${num(a.minutos)}</td><td>${barra(a.perc)}</td>
      <td class="dir">${goleiras ? (a.gs90 !== null ? dec(a.gs90) : '—') : a.gols || ''}</td>
      <td class="dir">${nota(a.indice)}${S.compAba === 'gf' && a.posicao ? `<small>${a.posicao}º de ${num(p.kpis.elegiveis)}</small>` : ''}</td>
      <td class="motivos-celula">${esc(a.motivos.join(' · ')) || '<span class="sub">—</span>'}</td></tr>`).join('')}</tbody></table></div>`;
}

function exportarCompeticao() {
  const p = S.comp;
  const clubes = S.compAba === 'clubes';
  const lista = clubes ? clubesDaAba() : listaDaAba();
  const celula = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const colunas = ['Posição', 'Nome', 'Apelido', 'Clube', 'UF', 'Idade', 'Nascimento', 'Naturalidade', 'Jogos', 'Titular', 'Minutos', 'Minutagem %', 'Gols', "Gols sofridos/90'", 'Índice', 'Motivos'];
  const linhas = [colunas.map(celula).join(';')].concat(lista.map((a, i) => [i + 1, a.nome, a.apelido, a.clube, a.uf, a.idade, a.nascimento, a.naturalidade,
    a.jogos, a.titular, a.minutos, a.perc, a.gols, a.gs90 !== null ? dec(a.gs90) : '', a.indice, a.motivos.join(' · ')].map(celula).join(';')));
  if (clubes) {
    linhas.splice(0, linhas.length, ['Posição', 'Clube', 'UF', 'Jogos', 'Vitórias', 'Empates', 'Derrotas', 'Aproveitamento %', 'Gols por jogo', 'Sofridos por jogo'].map(celula).join(';'),
      ...lista.map((x) => [x.posicao, x.nome, x.uf, x.jogos, x.v, x.e, x.d, x.aprov, dec(x.gpj), dec(x.gcj)].map(celula).join(';')));
  } else if (S.compAba === 'ranking') {
    linhas.splice(0, linhas.length, ['Posição', 'Nome', 'Apelido', 'Clube', 'UF', 'Idade', 'Nascimento', 'Jogos', 'Titular', 'Minutos', 'Minutos de mata-mata', 'Gols', 'De pênalti', 'Decisivos',
      'Gols do time em campo', 'Sofridos em campo', "Sofridos/90'", 'Jogos sem sofrer', 'Nota'].map(celula).join(';'),
    ...lista.map((a) => [a.rank.posicao, a.nome, a.apelido, a.clube, a.uf, a.idade, a.nascimento, a.jogos, a.titular, a.minutos, a.rank.mataMata, a.gols, a.rank.penaltis, a.rank.decisivos,
      a.rank.pro, a.rank.contra, dec(a.rank.sofridos90), a.rank.semSofrer, a.rank.nota].map(celula).join(';')));
  }
  const nomeAba = (ABAS_COMP.find(([id]) => id === S.compAba) || [, 'lista'])[1].toLowerCase().replace(/\s+/g, '-');
  const blob = new Blob(['﻿' + linhas.join('\r\n')], { type: 'text/csv;charset=utf-8' });
  const link = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: `${p.comp.nome}-${p.comp.ano}-${nomeAba}.csv`.replace(/\s+/g, '-').toLowerCase() });
  link.click();
  URL.revokeObjectURL(link.href);
  avisar(`Planilha com ${num(lista.length)} ${clubes ? 'clubes' : 'atletas'} gerada.`);
}

// ---------------- Edição marcada (Copinha 2027) ----------------
// Clubes, grupos e tabela da primeira fase de uma competição que ainda não tem súmulas. Enquanto a base não
// tem jogos dela, esta tela ocupa o lugar do painel; depois, vira a aba "Grupos e jogos" do painel normal.
// Conferido em 23/12/2026: tabela da FPF republicada por dois sites e duas listas independentes de grupos.
// Revisto em 28/12/2026: o Grupo 12 saiu de Tietê (estádio alagado) para Santana de Parnaíba, com novos horários.
// Revisto em 02/01/2027: horários da tabela oficial da FPF, com os jogos mudados em 30/12 por causa do calor.
// Cada grupo: [sede, estádio, ['nome|UF|E se estreante|códigos do clube na base|código no censo da FPF'], 'dia hora mandante+visitante', nota opcional].
const EDICOES = {
  'fpf/copinha/2027': {
    caminho: 'fpf/copinha', ano: '2027', nome: 'Copinha (Copa São Paulo Júnior)', genero: 'masculino', uf: 'SP',
    inicio: '2027-01-02', fim: '2027-01-25', nascidos: [2006, 2011], inscritos: 30, avancam: 2,
    grupos: [
      ['Votuporanga', 'Arena Plínio Marin', ['Votuporanguense|SP||sp-votuporanguense|votuporanguense', 'Fortaleza|CE||63238 ce-fortaleza-ce ce-fortaleza-ec-saf-ce|fortaleza-ec-saf-ce', 'Mirassol|SP||sp-mirassol|mirassol', 'Paulistano|MT|E||paulistano-mt'], '03 16:00 03, 03 18:15 12, 06 18:45 02, 06 21:00 31, 09 16:00 23, 09 18:15 01'],
      ['José Bonifácio', 'Estádio Municipal Antônio Pereira Braga', ['José Bonifácio|SP||sp-jose-bonifacio|jose-bonifacio', 'América|RJ||20046 rj-america-rj|america-rj', 'Guarani|SP||sp-guarani|guarani', 'Olímpico|SE||se-olimpico-ec-se|olimpico-ec-se'], '03 08:45 03, 03 15:00 12, 06 08:45 02, 06 15:00 31, 09 08:45 23, 09 15:00 01'],
      ['São José do Rio Preto', 'Benedito Teixeira', ['América|SP||sp-america|america', 'Grêmio|RS||20013 rs-gremio rs-gremio-rs|gremio-rs', 'Araucária|PR|E|pr-araucaria|araucaria-saf-pr', 'Athletic|MG||59896 mg-athletic mg-athletic-club-saf-mg|athletic-club-saf-mg'], '02 08:45 03, 02 15:00 12, 05 08:45 02, 05 15:00 31, 08 08:45 23, 08 15:00 01'],
      ['Olímpia', 'Maria Tereza Breda', ['Olímpia|SP|E|sp-olimpia|olimpia', 'Goiás|GO||20028 go-goias-go|goias-go', 'Red Bull Bragantino|SP||20007 sp-red-bull-bragantino|red-bull-bragantino', 'Juventude Samas|MA||ma-juventude-samas-ma|juventude-samas-ma'], '03 17:45 03, 03 20:00 12, 06 16:45 31, 06 19:00 02, 09 18:45 23, 09 21:00 01'],
      ['Assis', 'Estádio Municipal Antônio Silva Viana', ['VOCEM|SP|||vocem', 'Vitória|BA||20018 ba-vitoria ba-vitoria-ba|vitoria-ba', 'CSA|AL||20045 al-csa-al|csa-al', 'Fluminense|PI||35775|fluminense-pi'], '03 16:00 12, 03 18:15 03, 06 21:00 02, 06 18:45 31, 09 16:00 23, 09 18:15 01'],
      ['Presidente Prudente', 'Paulo Constantino', ['Grêmio Prudente|SP||sp-gremio-prudente|gremio-prudente', 'Chapecoense|SC||20086 sc-chapecoense sc-chapecoense-sc|chapecoense-sc', 'Bangu|RJ||rj-bangu-rj|bangu-rj', 'Rio Branco|ES||62546 es-rio-branco-a-c-saf es-rio-branco-saf-es|rio-branco-saf-es'], '03 15:00 12, 03 17:15 03, 06 18:45 02, 06 21:00 31, 09 15:00 23, 09 17:15 01'],
      ['Embu das Artes', 'Estádio Municipal Hermínio Espósito', ['Referência|SP||sp-referencia-fc|referencia-fc', 'América|RN||62025 rn-america-fc-saf-rn|america-fc-saf-rn', 'Sertãozinho|SP|||sertaozinho', 'Monte Roraima|RR||62190 rr-monte-roraima-rr|monte-roraima-rr'], '03 15:00 03, 03 17:15 12, 06 16:45 02, 06 19:00 31, 09 15:00 23, 09 17:15 01'],
      ['Sorocaba', 'Walter Ribeiro', ['Real Soccer|SP||sp-real-soccer|real-soccer', 'Corinthians|SP||20001 sp-corinthians|corinthians', 'Cerrado|GO|E||cerrado-ec-go', 'Tirol|CE||62217 ce-saf-tirol-ce|saf-tirol-ce'], '03 08:45 03, 03 11:00 12, 06 18:45 02, 06 21:00 31, 09 10:00 01, 09 15:00 23'],
      ['Franca', 'Estádio Municipal Dr. Lancha Filho', ['Francana|SP||sp-francana|francana', 'Atlético Mineiro|MG||62194 mg-atletico-saf mg-atletico-mineiro-saf-mg|atletico-mineiro-saf-mg', 'Ponte Preta|SP||20037 sp-ponte-preta|ponte-preta', 'União Atlético Clube|TO||20389 to-uniao-atletica-araguainense-to|uniao-ac-to'], '02 19:00 12, 02 21:15 03, 05 18:45 31, 05 21:00 02, 08 18:00 23, 08 20:15 01'],
      ['Patrocínio Paulista', 'Estádio Municipal Galileu de Andrade Lopes', ['Meia Noite|SP||sp-meia-noite-saf|meia-noite-saf', 'Cuiabá|MT||20800 mt-cuiaba-saf-mt|cuiaba-saf-mt', 'Coimbra|MG||mg-coimbra-saf mg-coimbra-ec-saf-mg|coimbra-ec-saf-mg', 'CSE|AL||35522 al-cse-al|cse-al'], '03 08:45 03, 03 15:00 12, 06 08:45 02, 06 15:00 31, 09 08:45 23, 09 15:00 01'],
      ['Jaú', 'Zezinho Magalhães', ['XV de Jaú|SP||sp-xv-jau|xv-jau', 'Bahia|BA||61377 ba-bahia ba-bahia-saf-ba|bahia-saf-ba', 'Novorizontino|SP||31514 sp-gremio-novorizontino|gremio-novorizontino', 'Ji-Paraná|RO|||ji-parana-ro'], '04 18:45 03, 04 21:00 12, 07 16:45 31, 07 19:00 02, 10 15:00 23, 10 17:15 01'],
      ['Santana de Parnaíba', 'Prefeito Gabriel Marques da Silva', ['Comercial de Tietê|SP||sp-comercial-fc-tiete|comercial-fc-tiete', 'Náutico|PE||20023 pe-nautico-pe|nautico-pe', 'Ituano|SP||sp-ituano sp-ituano-saf|ituano-saf', 'Macapá|AP||20401|ec-macapa-ap'], '03 15:00 03, 03 17:15 12, 06 15:00 02, 06 17:15 31, 09 15:00 23, 09 17:15 01',
        'Mudou de sede: os jogos seriam em Tietê, mas a FPF transferiu o grupo porque o estádio alagou. As datas continuam as mesmas, e os horários passaram de 12h45 e 15h para 15h e 17h15 (atualizado em 28/12).'],
      ['Ribeirão Preto', 'Dr. Francisco de Palma Travassos', ['Comercial de Ribeirão Preto|SP||sp-comercial-rp|comercial-rp', 'Botafogo|RJ||60175 rj-saf-botafogo-rj|saf-botafogo-rj', 'Capivariano|SP||sp-capivariano|capivariano', 'QFC|RN||62340 rn-qfc-saf-rn|qfc-saf-rn'], '03 18:45 03, 03 21:00 12, 06 16:45 02, 06 19:00 31, 09 10:00 01, 09 15:00 23'],
      ['Cravinhos', 'Estádio Municipal José Vessi', ['I9|SP||sp-i9-futebol-clube|i9-futebol-clube', 'Coritiba|PR||61590 pr-coritiba-saf pr-coritiba-saf-pr pr-coritiba|coritiba-saf-pr', 'Botafogo|SP||56654 sp-botafogo|botafogo', 'União/ABC|MS|||uniao-abc-ms'], '03 16:45 12, 03 19:00 03, 06 18:45 02, 06 21:00 31, 09 16:45 23, 09 19:00 01'],
      ['São Carlos', 'Prof. Luís Augusto de Oliveira', ['Grêmio São-Carlense|SP||sp-gremio-sao-carlense|gremio-sao-carlense', 'São Paulo|SP||20005 sp-sao-paulo|sao-paulo', 'Quixadá|CE||ce-quixada-fc-ce|quixada-fc-ce', 'Capitão Poço|PA||pa-capitao-poco-pa|capitao-poco-pa'], '04 16:45 03, 04 19:00 12, 07 17:00 31, 07 19:15 02, 10 08:45 23, 10 11:00 01'],
      ['Paulínia', 'Estádio Municipal Luís Perissinotto', ['Paulinense|SP|E|sp-sc-paulinense|sc-paulinense', 'Avaí|SC||20058 sc-avai sc-avai-sc|avai-sc', 'Noroeste|SP||20082 sp-noroeste|noroeste', 'São José|RS||20319 rs-sao-jose-rs|sao-jose-rs'], '03 08:45 03, 03 15:00 12, 06 08:45 02, 06 15:00 31, 09 08:45 23, 09 15:00 01'],
      ['Cosmópolis', 'Thelmo de Almeida', ['Cosmopolitano|SP||sp-cosmopolitano|cosmopolitano', 'Remo|PA||pa-remo pa-remo-pa|remo-pa', 'Água Santa|SP||31399 sp-agua-santa|agua-santa', 'Madureira|RJ||20249 rj-madureira-rj|madureira-rj'], '04 08:45 03, 04 15:00 12, 07 08:45 02, 07 15:00 31, 10 08:45 23, 10 15:00 01'],
      ['Araras', 'Dr. Hermínio Ometto', ['União São João|SP|||uniao-sao-joao', 'Santos|SP||20008 sp-santos|santos', 'Olímpica de Itabaiana|SE|||itabaiana-se', 'Porto Vitória|ES||53162 es-porto-vitoria-f-c es-porto-vitoria-fc-es|porto-vitoria-fc-es'], '03 19:00 12, 03 21:15 03, 06 15:15 02, 06 17:30 31, 09 16:45 23, 09 19:00 01'],
      ['Guarulhos', 'Antônio Soares de Oliveira', ['Flamengo de Guarulhos|SP||sp-aa-flamengo|aa-flamengo', 'Ceará|CE||20031 ce-ceara-ce|ceara-ce', 'XV de Piracicaba|SP||20072 sp-xv-piracicaba|xv-piracicaba', 'Campo Grande|MS|E||ec-campo-grande-ms'], '04 16:30 03, 04 14:15 12, 07 16:30 31, 07 14:15 02, 10 14:15 23, 10 16:30 01'],
      ['São Paulo · Terceiro Milênio', 'CDC Maria Felizarda', ['Terceiro Milênio|SP|E|sp-terceiro-milenio-saf|terceiro-milenio-saf', 'Retrô|PE||55531 pe-retro-pe|retro-pe', 'Portuguesa|SP||63521 sp-portuguesa-saf sp-portuguesa-desp|portuguesa-saf', 'Tailândia|PA|E||tailandia-fc-pa'], '04 16:45 03, 04 19:00 12, 07 16:45 02, 07 19:00 31, 10 15:00 23, 10 17:15 01'],
      ['Mogi das Cruzes', 'Prefeito Francisco Ribeiro Nogueira', ['União Mogi|SP||sp-uniao-mogi|uniao-mogi', 'Vasco da Gama|RJ||60646 rj-vasco-da-gama-saf-rj|vasco-da-gama-saf-rj', 'Camaçariense|BA||ba-sport-clube-camacariense|camacariense-ba', 'Barra|SC||40387 sc-barra sc-barra-futebol-clube sc-barra-fc-sc|barra-fc-sc'], '03 08:45 03, 03 11:00 12, 06 08:45 02, 06 15:00 31, 09 15:00 01, 09 08:45 23'],
      ['Itaquaquecetuba', 'Estádio Municipal Ildeu Silvestre do Carmo', ['Itaquaquecetuba|SP||sp-itaquaquecetuba-ac|itaquaquecetuba-ac', 'América|MG||59897 mg-america-saf mg-america-fc-saf-mg|america-fc-saf-mg', 'Ferroviária|SP||sp-ferroviaria|ferroviaria', 'Sobradinho|DF||20124 df-sobradinho-ec-df|sobradinho-ec-df'], '04 08:45 03, 04 15:00 12, 07 08:45 31, 07 15:00 02, 10 08:45 23, 10 15:00 01'],
      ['Taubaté', 'Joaquim de Morais Filho', ['Taubaté|SP||sp-taubate|taubate', 'Internacional|RS||20011 rs-internacional rs-internacional-rs|internacional-rs', 'Independência|AC||20380|independencia-ac', 'GA Sampaio|RR||20353|ga-sampaio-rr'], '04 17:15 12, 04 19:30 03, 07 18:45 02, 07 21:00 31, 10 16:45 23, 10 19:00 01'],
      ['Guaratinguetá', 'Prof. Dário Rodrigues Leite', ['Atlético Guaratinguetá|SP||sp-atletico-guaratingueta-saf|atletico-guaratingueta-saf', 'Vila Nova|GO||20079 go-vila-nova-go|vila-nova-go', 'São José|SP||sp-sao-jose-ec-saf|sao-jose-ec-saf', 'Rio Grande|RN|E||rio-grande-saf-rn'], '04 08:45 03, 04 15:00 12, 07 08:45 31, 07 15:00 02, 10 08:45 23, 10 15:00 01'],
      ['Barueri', 'Arena Crefisa Barueri', ['Palmeiras|SP||20002 sp-palmeiras|palmeiras', 'Santa Cruz|PE||20039 pe-santa-cruz-pe|santa-cruz-pe', 'Cascavel|PR||21922 pr-futebol-clube-cascavel-pr pr-futebol-clube-cascavel|fc-cascavel-pr', 'Pinheiro|MA|||pinheiro-ma'], '05 18:45 12, 05 21:00 03, 08 18:45 31, 08 21:00 02, 11 16:45 23, 11 19:00 01'],
      ['Santana de Parnaíba', 'Prefeito Gabriel Marques da Silva', ['Sfera|SP||60441 sp-sfera-fc|sfera-fc', 'Juventude|RS||20027 rs-juventude rs-juventude-rs|juventude-rs', 'Fluminense de Feira|BA||ba-fluminense-de-feira|fluminense-ba', 'São Paulo do Amapá|AP||32795|sao-paulo-ap'], '04 16:45 12, 04 19:00 03, 07 16:45 31, 07 19:00 02, 10 15:00 23, 10 17:15 01'],
      ['Osasco', 'Estádio Municipal Pref. José Liberatti', ['Osasco Sporting|SP||sp-osasco-sporting|osasco-sporting', 'Fluminense|RJ||20014 rj-fluminense-rj|fluminense-rj', 'Fast Clube|AM||20073 am-fast-clube-am|fast-clube-am', 'Batalhão|TO||38083 to-batalhao-fc-to|batalhao-fc-to'], '04 18:45 03, 04 21:00 12, 07 19:00 31, 07 21:15 02, 10 08:45 23, 10 11:00 01'],
      ['São Paulo · Centro Olímpico', 'CERET', ['Centro Olímpico|SP||sp-ad-centro-olimpico|ad-centro-olimpico', 'CRB|AL||20032 al-crb-al|crb-al', 'Portuguesa Santista|SP||sp-aa-portuguesa|aa-portuguesa', 'Sampaio Corrêa|RJ|E|32387|sampaio-correa-rj'], '04 16:45 03, 04 19:00 12, 07 18:45 31, 07 21:00 02, 10 15:00 23, 10 17:15 01'],
      ['São Paulo · Nacional', 'Nicolau Alayon', ['Nacional|SP||sp-nacional|nacional', 'Sport|PE||20010 pe-sport-recife-pe|sport-recife-pe', 'São Bernardo FC|SP||31790 sp-sao-bernardo-fc|sao-bernardo-fc', 'Patriotas|PR|||patriotas-fc-pr'], '04 15:00 03, 04 08:45 12, 07 08:45 02, 07 15:00 31, 10 08:45 23, 10 15:00 01'],
      ['São Paulo · Juventus', 'Conde Rodolfo Crespi', ['Juventus|SP||sp-juventus sp-juventus-saf|juventus-saf', 'Criciúma|SC||20019 sc-criciuma sc-criciuma-sc|criciuma-sc', 'EC São Bernardo|SP||sp-ec-sao-bernardo|ec-sao-bernardo', 'Canaã|DF||df-canaa-ec-df|canaa-ec-df'], '03 08:45 03, 03 15:00 12, 06 08:45 31, 06 15:00 02, 09 08:45 23, 09 15:00 01'],
      ['Santo André', 'Bruno José Daniel', ['Santo André|SP||sp-santo-andre|santo-andre', 'Cruzeiro|MG||59849 mg-cruzeiro-saf mg-cruzeiro-saf-mg|cruzeiro-saf-mg', 'Treze|PB||20071|treze-pb', 'Amadense|SE|E||amadense-ec-se'], '05 15:00 12, 05 17:15 03, 08 16:45 02, 08 19:00 31, 11 18:45 23, 11 21:00 01'],
      ['São Paulo · Ibrachina', 'Ibrachina Arena', ['Ibrachina|SP||59238 sp-ibrachina-fc|ibrachina-fc', 'Atlético Goianiense|GO||62261 go-atletico-goianiense-saf-go|atletico-goianiense-saf-go', 'Brasiliense|DF||62652 df-brasiliense-saf-df|brasiliense-saf-df', 'Paysandu|PA||20017 pa-paysandu|paysandu-pa'], '04 15:00 03, 04 08:45 12, 07 08:45 31, 07 15:00 02, 10 08:45 23, 10 15:00 01'],
    ],
  },
};

for (const e of Object.values(EDICOES)) {
  e.id = `${e.caminho}/${e.ano}`;
  e.clubes = [];
  e.jogos = [];
  e.grupos = e.grupos.map(([sede, estadio, clubes, jogos, nota], i) => {
    const g = { n: i + 1, sede, estadio, nota };
    g.clubes = clubes.map((t) => {
      const [nome, uf, estreia, ids, slug] = t.split('|');
      // Nas súmulas da FPF o código do clube é o estado mais o mesmo nome usado no censo.
      return { nome, uf, slug, estreante: estreia === 'E', ids: [...new Set([...(ids ? ids.split(' ') : []), `${uf.toLowerCase()}-${slug}`])], grupo: g };
    });
    g.jogos = jogos.split(', ').map((t) => {
      const [dia, hora, par] = t.split(' ');
      return { data: `${e.inicio.slice(0, 8)}${dia}`, hora, mandante: g.clubes[par[0]], visitante: g.clubes[par[1]], grupo: g };
    });
    e.clubes.push(...g.clubes);
    e.jogos.push(...g.jogos);
    return g;
  });
  e.clubes.sort((a, b) => a.nome.localeCompare(b.nome) || a.uf.localeCompare(b.uf));
  e.jogos.sort((a, b) => (a.data + a.hora).localeCompare(b.data + b.hora) || a.grupo.n - b.grupo.n);
}

const temJogosNaBase = (id) => (S.comps || []).some((c) => c.id === id && c.jogos > 0);
const edicaoMarcada = (id) => (EDICOES[id] && !temJogosNaBase(id) ? EDICOES[id] : null);
const diaMes = (d) => `${d.slice(8)}/${d.slice(5, 7)}`;
const diaDaSemana = (d) => new Date(`${d}T12:00`).toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' });

// "Começa em 10 dias", "Começa hoje", "Em andamento".
function quandoComeca(e) {
  const dias = Math.round((new Date(`${e.inicio}T12:00`) - new Date(`${S.hoje}T12:00`)) / 86400000);
  if (S.hoje > e.fim) return 'Encerrada';
  return dias > 1 ? `Começa em ${dias} dias` : dias === 1 ? 'Começa amanhã' : dias === 0 ? 'Começa hoje' : 'Em andamento';
}

function cartaoEdicao(e) {
  const abre = e.jogos[0];
  return `<button type="button" class="cartao comp-cartao" data-competicao="${esc(e.id)}">
    <span class="posicao-gf">${quandoComeca(e)}</span>
    <span class="comp-nome">${esc(e.nome)} <small>${esc(e.ano)}</small></span>
    <span class="comp-numeros"><span><b>${num(e.clubes.length)}</b> clubes</span><span><b>${num(e.grupos.length)}</b> grupos</span><span><b>${num(e.jogos.length)}</b> jogos</span></span>
    <span class="sub">Abertura em ${diaMes(abre.data)}, às ${abre.hora}: ${esc(abre.mandante.nome)} x ${esc(abre.visitante.nome)}, em ${esc(abre.grupo.sede)}.</span>
    <span class="comp-rodape">Federação Paulista<span class="seta">Ver clubes e grupos →</span></span>
  </button>`;
}

// O que a base já tem de cada clube, das competições que mais dizem sobre o elenco da Copinha para as demais.
const pesoComp = (c) => (/copinha/i.test(c.competicao) ? 0 : c.idadeMax === 20 ? 1 : c.idadeMax === 17 ? 2 : !c.base ? 3 : 4) * 10 + (2030 - Number(c.competicao.slice(-4)));
const nomeCurtoComp = (nome) => nome.replace(/ \(.*?\)/, '');

async function carregarClubesDaEdicao() {
  const id = S.compId;
  if (S.inscritosDe !== id) {
    const lista = await api('GET', `/api/inscritos/${encodeURIComponent(id)}`);
    const porClube = new Map();
    for (const a of lista) {
      if (!porClube.has(a.clube)) porClube.set(a.clube, []);
      porClube.get(a.clube).push(a);
    }
    Object.assign(S, { inscritos: porClube, inscritosDe: id });
  }
  if (S.clubesDaBase) return;
  const porId = new Map();
  for (const c of await api('GET', '/api/clubes?genero=masculino')) {
    if (!porId.has(c.id)) porId.set(c.id, []);
    porId.get(c.id).push(c);
  }
  S.clubesDaBase = porId;
}
const naBase = (clube) => clube.ids.flatMap((id) => S.clubesDaBase?.get(id) || []).sort((a, b) => pesoComp(a) - pesoComp(b) || b.jogos - a.jogos);

function filtroEdicao() {
  const f = S.compFiltros;
  const nome = semAcento(f.nomeClube).trim();
  const ligado = Boolean(f.uf || nome);
  // Clube escolhido num botão vale por inteiro ("Portuguesa" não traz a Portuguesa Santista), até o nome ser editado.
  const exato = f.clubeExato && f.clubeExato.nome === f.nomeClube ? f.clubeExato.slug : null;
  return { ligado, passa: (c) => (!f.uf || c.uf === f.uf) && (exato ? c.slug === exato : !nome || semAcento(c.nome).includes(nome)) };
}

function formEdicao(e) {
  const porUf = new Map();
  for (const c of e.clubes) porUf.set(c.uf, (porUf.get(c.uf) || 0) + 1);
  const estados = [...porUf].map(([uf, n]) => [uf, `${NOMES_UF[uf] || uf} (${n})`]).sort((a, b) => a[1].localeCompare(b[1]));
  return `<form class="filtros-grade cartao filtros-comp" id="form-edicao">
      <label class="largo">Estado<select name="uf">${opcoes(estados, S.compFiltros.uf, `Todos os estados (${e.clubes.length})`)}</select></label>
      <label class="largo">Nome do clube<input name="nomeClube" type="search" value="${esc(S.compFiltros.nomeClube)}"></label>
      <label class="largo" data-so-inscritos ${S.compAba === 'inscritos' ? '' : 'hidden'}>Nome do atleta<input name="nomeAtleta" type="search" value="${esc(S.compFiltros.nomeAtleta)}"></label>
      <label data-so-inscritos ${S.compAba === 'inscritos' ? '' : 'hidden'}>Nascido em<select name="anoNasc">${opcoes(Array.from({ length: e.nascidos[1] - e.nascidos[0] + 1 }, (_, i) => [String(e.nascidos[0] + i), String(e.nascidos[0] + i)]), S.compFiltros.anoNasc, 'Todos')}</select></label>
    </form>`;
}

const inscritosDe = (c) => S.inscritos?.get(c.slug) || [];
const botaoInscritos = (c) => (inscritosDe(c).length ? `<button type="button" class="link" data-inscritos="${esc(c.slug)}">${num(inscritosDe(c).length)} inscritos</button>` : '');

// Clube com dados na base abre a ficha (elenco e números); sem dados, fica só o nome.
function clubeDaEdicao(c, marcar) {
  const [melhor] = naBase(c);
  const nome = `<b>${esc(c.nome)}</b> <small>${esc(c.uf)}${c.estreante ? ' · estreante' : ''}</small>`;
  return `<li class="${marcar ? 'marcado' : ''}">${melhor
    ? `<button type="button" data-clube="${esc(melhor.id)}" data-comp="${esc(melhor.competicaoId)}" title="Ver o elenco na base (${esc(melhor.competicao)})">${nome}<span class="seta" aria-hidden="true">→</span></button>`
    : inscritosDe(c).length ? `<button type="button" data-inscritos="${esc(c.slug)}" title="Ver os inscritos">${nome}<small class="seta">${num(inscritosDe(c).length)} inscritos →</small></button>`
      : `<span class="sem-ficha">${nome}<small>sem dados</small></span>`}</li>`;
}

const linhaJogo = (j, comGrupo) => `<li><time datetime="${j.data}T${j.hora}">${comGrupo ? j.hora : `${diaMes(j.data)} ${j.hora}`}</time>
  <span>${esc(j.mandante.nome)}-${j.mandante.uf} x ${esc(j.visitante.nome)}-${j.visitante.uf}${comGrupo ? `<small>Grupo ${j.grupo.n} · ${esc(j.grupo.sede)}</small>` : ''}</span></li>`;

function gradeGrupos(e) {
  const f = filtroEdicao();
  const grupos = e.grupos.filter((g) => !f.ligado || g.clubes.some(f.passa));
  if (!grupos.length) return '<div class="cartao vazio">Nenhum clube com esses filtros.</div>';
  return `<p class="contagem">${num(grupos.length)} ${grupos.length === 1 ? 'grupo' : 'grupos'}. Os ${e.avancam} primeiros de cada um avançam. Clique num clube para ver o elenco que a base já tem.</p>
    <div class="grade-cartoes comp-grade">${grupos.map((g) => `<section class="cartao grupo-cartao">
      <h3>Grupo ${g.n} <small>${esc(g.sede)}</small></h3>
      ${g.nota ? `<p class="grupo-nota">${esc(g.nota)}</p>` : ''}
      <ul class="grupo-clubes">${g.clubes.map((c) => clubeDaEdicao(c, f.ligado && f.passa(c))).join('')}</ul>
      <details><summary>Jogos do grupo</summary><p class="sub">${esc(g.estadio)}</p><ul class="lista-jogos">${g.jogos.map((j) => linhaJogo(j, false)).join('')}</ul></details>
    </section>`).join('')}</div>`;
}

function listaJogosEdicao(e) {
  const f = filtroEdicao();
  const jogos = e.jogos.filter((j) => f.passa(j.mandante) || f.passa(j.visitante));
  if (!jogos.length) return '<div class="cartao vazio">Nenhum jogo com esses filtros.</div>';
  const dias = [...new Set(jogos.map((j) => j.data))];
  return `<p class="contagem">${num(jogos.length)} jogos marcados da primeira fase. Horários de Brasília.</p>
    <div class="grade-cartoes comp-grade">${dias.map((d) => {
      const doDia = jogos.filter((j) => j.data === d);
      return `<section class="cartao grupo-cartao"><h3>${esc(diaDaSemana(d))} <small>${doDia.length} ${doDia.length === 1 ? 'jogo' : 'jogos'}</small></h3><ul class="lista-jogos">${doDia.map((j) => linhaJogo(j, true)).join('')}</ul></section>`;
    }).join('')}</div>`;
}

const estreiaDe = (e, c) => e.jogos.find((j) => j.mandante === c || j.visitante === c);

function tabelaClubesEdicao(e) {
  const f = filtroEdicao();
  const clubes = e.clubes.filter(f.passa);
  if (!clubes.length) return '<div class="cartao vazio">Nenhum clube com esses filtros.</div>';
  return `<p class="contagem">${num(clubes.length)} ${clubes.length === 1 ? 'clube' : 'clubes'}${S.compFiltros.uf ? ` · ${esc(NOMES_UF[S.compFiltros.uf] || S.compFiltros.uf)}` : ''}.</p>
    <div class="tabela-caixa tabela-cartoes"><table><thead><tr><th>Clube</th><th>Grupo</th><th>Estreia</th><th>Inscritos</th><th>Elenco na base</th></tr></thead>
    <tbody>${clubes.map((c) => {
      const j = estreiaDe(e, c);
      const rival = j.mandante === c ? j.visitante : j.mandante;
      const comps = naBase(c);
      return `<tr><td class="cartao-largo"><b>${esc(c.nome)}</b><small>${esc(NOMES_UF[c.uf] || c.uf)}${c.estreante ? ' · estreante' : ''}</small></td>
        <td data-rotulo="Grupo">${c.grupo.n}<small>${esc(c.grupo.sede)}</small></td>
        <td class="cartao-duplo" data-rotulo="Estreia">${diaMes(j.data)}, ${j.hora}<small>contra ${esc(rival.nome)}-${rival.uf}</small></td>
        <td data-rotulo="Inscritos">${botaoInscritos(c) || '—'}</td>
        <td class="cartao-largo elenco-base">${comps.length ? comps.slice(0, 4).map((x) => `<button type="button" class="link" data-clube="${esc(x.id)}" data-comp="${esc(x.competicaoId)}">${esc(nomeCurtoComp(x.competicao))}</button>`).join('') : '<span class="sub">Sem dados na base</span>'}</td></tr>`;
    }).join('')}</tbody></table></div>`;
}

// Idade completa na data de hoje.
function idadeEm(nascimento, hoje) {
  return Number(hoje.slice(0, 4)) - Number(nascimento.slice(0, 4)) - (hoje.slice(5) < nascimento.slice(5) ? 1 : 0);
}

function filtrarInscritos(e) {
  const f = filtroEdicao();
  const nome = semAcento(S.compFiltros.nomeAtleta).trim();
  return e.clubes.filter(f.passa).flatMap((c) => inscritosDe(c)
    .filter((a) => (!nome || semAcento(`${a.nome} ${a.apelido || ''}`).includes(nome)) && (!S.compFiltros.anoNasc || a.nascimento.startsWith(S.compFiltros.anoNasc)))
    .map((a) => ({ ...a, c })));
}

const MAX_INSCRITOS = 300;
function tabelaInscritos(e) {
  if (!S.inscritos?.size) return `<div class="cartao vazio">${SITE ? 'A lista de inscritos chega na próxima atualização da base.' : 'A lista de inscritos ainda não foi lida. Use "Atualizar dados".'}</div>`;
  const lista = filtrarInscritos(e);
  if (!lista.length) return '<div class="cartao vazio">Nenhum inscrito com esses filtros.</div>';
  const clubes = new Set(lista.map((a) => a.clube)).size;
  return `<p class="contagem">${num(lista.length)} ${lista.length === 1 ? 'inscrito' : 'inscritos'} de ${num(clubes)} ${clubes === 1 ? 'clube' : 'clubes'}${lista.length > MAX_INSCRITOS ? `. Aparecem os ${MAX_INSCRITOS} primeiros: use os filtros ou exporte a planilha` : ''}. Lista preliminar da FPF, com até 40 por clube, lida em ${R.dataBR(lista[0].lido_em.slice(0, 10))}. A final tem até ${e.inscritos}.</p>
    <div class="tabela-caixa tabela-cartoes"><table><thead><tr><th>Atleta</th><th>Clube</th><th>Nascimento</th><th>Natural de</th><th>Na base</th></tr></thead>
    <tbody>${lista.slice(0, MAX_INSCRITOS).map((a) => `<tr>
        <td class="cartao-largo"><b>${esc(a.nome)}</b><small>${esc([a.apelido, a.vinculo === 'P' ? 'profissional' : a.vinculo === 'A' ? 'amador' : ''].filter(Boolean).join(' · '))}</small></td>
        <td data-rotulo="Clube">${esc(a.c.nome)}-${a.c.uf}<small>Grupo ${a.c.grupo.n}</small></td>
        <td data-rotulo="Nascimento">${R.dataBR(a.nascimento)}<small>${idadeEm(a.nascimento, S.hoje)} anos</small></td>
        <td data-rotulo="Natural de">${esc(a.naturalidade || '—')}</td>
        <td data-rotulo="Na base">${a.atleta_id ? `<button type="button" class="link" data-atleta="${esc(a.atleta_id)}">Ver ficha</button><small>${num(a.jogos)} jogos, ${num(a.minutos)} min, ${num(a.gols)} gols</small>` : '<span class="sub">Sem jogos</span>'}</td></tr>`).join('')}</tbody></table></div>`;
}

const ABAS_EDICAO = [['grupos', 'Grupos', gradeGrupos], ['inscritos', 'Atletas inscritos', tabelaInscritos], ['jogos', 'Jogos por dia', listaJogosEdicao], ['clubes', 'Clubes', tabelaClubesEdicao]];

async function renderEdicao(e) {
  S.comp = null;
  if (!ABAS_EDICAO.some(([id]) => id === S.compAba)) S.compAba = 'grupos';
  Object.assign(S, { clubesDaBase: null, inscritosDe: null });
  await carregarClubesDaEdicao();
  if (S.view !== 'competicao' || S.compId !== e.id) return;
  const inscritos = e.clubes.reduce((n, c) => n + inscritosDe(c).length, 0);
  const comDados = e.clubes.filter((c) => naBase(c).length).length;
  const comecou = S.hoje >= e.inicio;
  $('#conteudo').innerHTML = `
    <div class="topo"><div><button type="button" class="link" data-view="competicoes">← Todas as competições</button>
      <p class="olho" style="margin-top:14px">Masculino · Base · ${quandoComeca(e)}</p>
      <h1>${esc(e.nome)} ${esc(e.ano)}</h1>
      <p class="sub">De ${diaMes(e.inicio)} a ${R.dataBR(e.fim)}, para nascidos entre ${e.nascidos[0]} e ${e.nascidos[1]}. Cada clube fecha ${e.inscritos} inscritos até ${diaMes(e.inicio)}. ${inscritos
        ? 'Os inscritos são da lista preliminar da FPF; minutos e gols entram com as súmulas.' : 'Os atletas aparecem aqui conforme as súmulas são lidas.'}</p></div>
      <div class="linha-botoes" style="margin:0"><button class="btn" data-exportar-edicao>Exportar planilha</button>${comecou && !SITE ? `<button class="btn prim" data-coletar-edicao="${esc(e.id)}">Buscar súmulas</button>` : ''}</div></div>
    <div class="tiles tiles-comp">
      <div><span>Clubes</span><b>${num(e.clubes.length)}</b><small>${e.clubes.filter((c) => c.estreante).length} estreantes</small></div>
      <div><span>Inscritos</span><b>${num(inscritos)}</b><small>lista preliminar</small></div>
      <div><span>Estados</span><b>${new Set(e.clubes.map((c) => c.uf)).size}</b><small>com o Distrito Federal</small></div>
      <div><span>Grupos</span><b>${num(e.grupos.length)}</b><small>de 4 clubes</small></div>
      <div><span>Jogos marcados</span><b>${num(e.jogos.length)}</b><small>da primeira fase</small></div>
      <div><span>Já na base</span><b>${num(comDados)}</b><small>clubes com elenco</small></div>
    </div>
    <div class="abas abas-comp">${ABAS_EDICAO.map(([id, nome]) => `<button type="button" class="${S.compAba === id ? 'ativa' : ''}" data-edicao-aba="${id}">${nome}</button>`).join('')}</div>
    ${formEdicao(e)}<div id="lista-edicao"></div>`;
  desenharListaEdicao();
}

function desenharListaEdicao() {
  const e = EDICOES[S.compId];
  const el = $('#lista-edicao');
  if (!e || !el) return;
  const aba = ABAS_EDICAO.find(([id]) => id === S.compAba) || ABAS_EDICAO[0];
  $$('[data-so-inscritos]').forEach((l) => { l.hidden = aba[0] !== 'inscritos'; });
  el.innerHTML = aba[2](e);
}

function exportarEdicao() {
  const e = EDICOES[S.compId];
  const f = filtroEdicao();
  const jogos = S.compAba === 'jogos';
  const inscritos = S.compAba === 'inscritos';
  const linhas = inscritos
    ? [['Atleta', 'Apelido', 'Clube', 'UF', 'Grupo', 'Nascimento', 'Idade', 'Natural de', 'Vínculo', 'Jogos na base', 'Minutos na base', 'Gols na base'], ...filtrarInscritos(e)
      .map((a) => [a.nome, a.apelido, a.c.nome, a.c.uf, a.c.grupo.n, R.dataBR(a.nascimento), idadeEm(a.nascimento, S.hoje), a.naturalidade, a.vinculo === 'P' ? 'Profissional' : a.vinculo === 'A' ? 'Amador' : '', a.jogos, a.minutos, a.gols])]
    : jogos
    ? [['Data', 'Hora', 'Mandante', 'UF', 'Visitante', 'UF', 'Grupo', 'Sede', 'Estádio'], ...e.jogos.filter((j) => f.passa(j.mandante) || f.passa(j.visitante))
      .map((j) => [R.dataBR(j.data), j.hora, j.mandante.nome, j.mandante.uf, j.visitante.nome, j.visitante.uf, j.grupo.n, j.grupo.sede, j.grupo.estadio])]
    : [['Clube', 'UF', 'Grupo', 'Sede', 'Estádio', 'Estreante', 'Estreia', 'Hora', 'Adversário da estreia', 'Elenco na base'], ...e.clubes.filter(f.passa).map((c) => {
      const j = estreiaDe(e, c);
      const rival = j.mandante === c ? j.visitante : j.mandante;
      return [c.nome, c.uf, c.grupo.n, c.grupo.sede, c.grupo.estadio, c.estreante ? 'Sim' : '', R.dataBR(j.data), j.hora, `${rival.nome}-${rival.uf}`, naBase(c).map((x) => nomeCurtoComp(x.competicao)).join(', ')];
    })];
  const csv = linhas.map((l) => l.map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`).join(';')).join('\r\n');
  const tipo = inscritos ? 'inscritos' : jogos ? 'jogos' : 'clubes';
  const link = Object.assign(document.createElement('a'), { href: URL.createObjectURL(new Blob([`\ufeff${csv}`], { type: 'text/csv;charset=utf-8' })), download: `copinha-${e.ano}-${tipo}.csv` });
  link.click();
  URL.revokeObjectURL(link.href);
  avisar(`Planilha com ${num(linhas.length - 1)} ${tipo} gerada.`);
}

// ---------------- Acompanhados ----------------

async function renderAcompanhados() {
  const lista = await api('GET', '/api/acompanhados');
  const livres = lista.filter((x) => x.empresario_status === 'livre').length;
  const conversando = lista.filter((x) => ['conversando', 'assinado'].includes(x.etapa)).length;
  const metas = [['Atletas acompanhados', lista.length, 50], ['Livres confirmados', livres, 10], ['Aceitaram conversar', conversando, 3]];
  const porEtapa = R.ETAPAS.map((e) => ({ ...e, n: lista.filter((x) => x.etapa === e.id).length }));
  const maior = Math.max(1, ...porEtapa.map((e) => e.n));
  const alertas = R.alertas(lista, S.hoje).slice(0, 7);
  lista.sort((x, y) => (y.pontos || 0) - (x.pontos || 0));
  $('#conteudo').innerHTML = `
    <div class="topo"><div><p class="olho">Funil de captação</p><h1>Acompanhados</h1><p class="sub">Atletas colocados no funil. Para incluir, abra um atleta na busca e clique em "Acompanhar".</p></div></div>
    <section class="grade-3">${metas.map(([rot, n, meta]) => `<div class="cartao"><div class="meta-rot">${rot}</div>
      <div class="meta-num">${n} <small>de ${meta}</small></div><div class="barra"><i style="width:${Math.min(100, (n / meta) * 100)}%"></i></div></div>`).join('')}</section>
    <section class="grade-2">
      <div class="cartao"><h2>Funil</h2>${porEtapa.map((e) => `<div class="funil-linha"><span>${e.nome}</span>
        <span class="trilho"><i style="width:${(e.n / maior) * 100}%"></i></span><b>${e.n}</b></div>`).join('')}</div>
      <div class="cartao"><h2>Próximas ações</h2>${alertas.length ? `<ul class="lista-alertas">${alertas.map((x) => `<li><button data-abrir="${x.id}">${esc(x.nome)}<span>${esc(x.texto)}</span></button></li>`).join('')}</ul>`
        : '<p class="sub">Aqui aparecem atletas que entram na idade de contato ou completam 18 anos nos próximos 30 dias.</p>'}</div>
    </section>
    <div class="tabela-caixa" style="margin-top:14px">${lista.length ? `<table>
      <thead><tr><th>Atleta</th><th>Idade</th><th>Posição</th><th>Empresário</th><th>Etapa</th><th class="dir">Minutos</th><th>Minutagem</th><th class="dir">Pontos</th></tr></thead>
      <tbody>${lista.map((a) => `<tr data-abrir="${a.id}" tabindex="0"><td><b>${esc(a.apelido || a.nome)}</b><small>${esc(a.clube || '')}${a.uf ? ' · ' + esc(a.uf) : ''}</small></td>
        <td>${a.idade ?? '—'}<br>${selo(a.faixa)}</td><td>${esc(a.posicao || '—')}</td><td>${nomeStatus(a.empresario_status)}</td><td>${nomeEtapa(a.etapa)}</td>
        <td class="dir">${num(a.minutos)}</td><td>${barra(a.perc || 0)}</td><td class="dir">${a.pontos !== undefined ? nota(a.pontos) : ''}</td></tr>`).join('')}</tbody></table>`
      : '<div class="vazio">Nenhum atleta acompanhado ainda.</div>'}</div>`;
}

// ---------------- Base de dados ----------------

function renderBase() {
  // Durante a coleta esta tela se redesenha a cada 3 s. Quem está preenchendo o cartão do site não pode perder o
  // que digitou: o cartão antigo (com os campos e o cursor) volta para o lugar do novo.
  const cartaoAntigo = $('#cartao-site');
  const preenchendo = Boolean(cartaoAntigo?.querySelector('#form-site'))
    && (cartaoAntigo.contains(document.activeElement) || [...cartaoAntigo.querySelectorAll('input')].some((i) => i.value));
  const foco = preenchendo && cartaoAntigo.contains(document.activeElement) ? document.activeElement : null;
  let selecao = null;
  try { if (foco) selecao = [foco.selectionStart, foco.selectionEnd]; } catch { /* campo de e-mail não tem seleção */ }
  const c = S.coleta;
  const porId = new Map(S.comps.map((x) => [x.id, x]));
  const linha = (item) => {
    const id = `${item.caminho}/${S.anoColeta}`;
    const b = porId.get(id);
    const naFila = c.fila?.includes(id) || c.competicao?.id === id;
    const situacao = naFila ? `<span class="selo azul">${c.competicao?.id === id ? 'Coletando' : 'Na fila'}</span>`
      : b?.status === 'pronta' ? `<span class="selo adulto">${num(b.atletas)} atletas · ${num(b.jogos)} jogos</span>`
      : b ? '<span class="selo responsavel">Incompleta</span>' : '<span class="selo neutro">Não coletada</span>';
    return `<tr><td><b>${esc(item.nome)}</b><small>${item.fonte ? `Estadual ${item.uf} · ` : ''}${item.grupo}${item.nivel ? ` · ${item.nivel}ª divisão` : ''}${b?.coletado_em ? ` · atualizada em ${R.dataBR(b.coletado_em.slice(0, 10))}` : ''}</small></td><td>${situacao}</td>
      <td class="dir"><button class="btn" data-coletar="${esc(item.caminho)}" ${naFila ? 'disabled' : ''}>${b ? 'Atualizar' : 'Coletar'}</button></td></tr>`;
  };
  const grupo = (genero, titulo) => {
    const itens = S.catalogo.filter((x) => x.genero === genero);
    const regioes = [...new Set(itens.map((x) => x.uf || ''))].sort((a, b) => ordemRegiao(a) - ordemRegiao(b));
    return `<div class="cartao"><h2>${titulo}</h2><div class="tabela-caixa sem-borda"><table class="mini"><tbody>
    ${regioes.map((uf) => {
      const daRegiao = itens.filter((x) => (x.uf || '') === uf);
      const faltam = daRegiao.filter((x) => !porId.has(`${x.caminho}/${S.anoColeta}`)).length;
      return `<tr class="linha-regiao"><td colspan="2">${esc(nomeRegiao(uf))}<small>${uf ? esc(NOMES_FONTE[daRegiao[0].fonte] || '') : 'CBF'} · ${daRegiao.length} ${daRegiao.length === 1 ? 'competição' : 'competições'}</small></td>
        <td class="dir"><button class="btn sec" data-coletar-grupo="${genero}|${uf}" title="Coloca na fila todas as competições deste grupo">${faltam ? 'Coletar todas' : 'Atualizar todas'}</button></td></tr>`
        + daRegiao.map(linha).join('');
    }).join('')}</tbody></table></div></div>`;
  };
  const pct = c.total ? Math.round((c.feitos / c.total) * 100) : 0;
  $('#conteudo').innerHTML = `
    <div class="topo"><div><p class="olho">Fontes oficiais</p><h1>Base de dados</h1>
      <p class="sub">O app lê as páginas públicas da CBF e as súmulas das federações, uma por vez, e calcula a minutagem de cada atleta pelas escalações e substituições.</p></div>
      <div class="linha-botoes" style="margin:0"><label class="ano">Temporada<select id="ano-coleta">${ANOS.map((a) => `<option ${a === S.anoColeta ? 'selected' : ''}>${a}</option>`).join('')}</select></label>
      <button class="btn" data-atualizar-todas ${S.comps.length ? '' : 'disabled'}>Atualizar todas</button></div></div>
    <section class="grade-4">
      <div class="cartao"><div class="meta-rot">Atletas na base</div><div class="meta-num">${num(S.totais.atletas)}</div></div>
      <div class="cartao"><div class="meta-rot">Clubes</div><div class="meta-num">${num(S.totais.clubes)}</div></div>
      <div class="cartao"><div class="meta-rot">Jogos com escalação</div><div class="meta-num">${num(S.totais.jogos)}</div></div>
      <div class="cartao"><div class="meta-rot">Com data de nascimento</div><div class="meta-num">${num(S.totais.perfis)}</div></div>
    </section>
    <section class="cartao progresso" ${c.rodando || c.mensagens?.length ? '' : 'hidden'}>
      <div class="topo" style="margin:0"><div><h2 style="margin:0">${c.rodando ? `Coletando ${esc(c.competicao?.nome || '')}` : 'Última coleta'}</h2>
        <p class="sub">${c.rodando ? `${esc(c.etapa || '')}: ${num(c.feitos)} de ${num(c.total)}${c.fila?.length ? ` · ${c.fila.length} na fila` : ''}` : ''}</p></div>
        ${c.rodando ? '<button class="btn perigo" data-parar>Parar</button>' : ''}</div>
      ${c.rodando ? `<div class="barra"><i style="width:${pct}%"></i></div>` : ''}
      ${c.erro ? `<p class="erro" style="margin-top:10px">${esc(c.erro)}</p>` : ''}
      <ul class="log">${(c.mensagens || []).slice(0, 6).map((m) => `<li>${esc(m)}</li>`).join('')}</ul>
    </section>
    ${!SITE && S.eu?.papel === 'admin' ? cartaoSite() : ''}
    <section class="grade-2">${grupo('masculino', 'Masculino')}${grupo('feminino', 'Feminino')}</section>
    <p class="nota-legal">Cada competição leva de 10 minutos a 1 hora e meia, porque o app espera entre uma página e outra para não sobrecarregar o site da CBF. A coleta só avança com o app aberto. Se parar no meio, a próxima continua de onde parou.</p>`;
  if (preenchendo) {
    $('#cartao-site')?.replaceWith(cartaoAntigo);
    if (foco) {
      foco.focus();
      try { if (selecao?.[0] != null) foco.setSelectionRange(...selecao); } catch { /* idem */ }
    }
  }
}

// ---------------- Site dos assinantes (publicação) ----------------
// Publica no site uma cópia da base sem acompanhamentos, contatos, anotações, portfólio e usuários.

function cartaoSite() {
  const st = S.site;
  if (!st) { if (!S.siteBuscando) buscarSite(); return '<section class="cartao" id="cartao-site"><h2>Site dos assinantes</h2><p class="sub">Carregando…</p></section>'; }
  const u = st.ultima;
  const quando = u ? new Date(u.publicado_em).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : null;
  return `<section class="cartao" id="cartao-site"><div class="topo" style="margin:0"><div><h2 style="margin:0">Site dos assinantes</h2>
      <p class="sub">Publica no site uma cópia da base <b>sem</b> acompanhamentos, contatos, anotações, portfólio, usuários e configurações. <a href="${esc(st.endereco)}" target="_blank" rel="noopener">Abrir o site</a></p></div>
      ${st.conectado ? `<button class="btn prim" data-publicar-site ${st.rodando ? 'disabled' : ''}>${st.rodando ? 'Publicando…' : 'Publicar no site'}</button>` : ''}</div>
    ${st.rodando ? `<p class="sub" style="margin-top:10px">${esc(st.etapa || '')}…</p><div class="barra"><i style="width:60%"></i></div>` : ''}
    ${st.erro ? `<p class="erro" style="margin-top:10px">${esc(st.erro)}</p>` : ''}
    ${st.conectado ? `<p class="sub" style="margin-top:10px">${u ? `Última publicação: <b>${quando}</b>${st.automatica && st.terminou_em && !st.erro ? ' (automática, ao fim da coleta)' : ''}, com ${num(u.totais?.atletas)} atletas e ${num(u.totais?.jogos)} jogos.` : 'Nada publicado ainda.'}
        Conta: ${esc(st.email)} · <button type="button" class="link" data-desconectar-site>Desconectar</button></p>
      <label class="check" style="display:flex;gap:8px;align-items:center;margin-top:10px;text-transform:none;letter-spacing:0;font-weight:500"><input type="checkbox" data-site-automatico ${st.automatico ? 'checked' : ''} style="width:auto">
        Publicar sozinho no site sempre que uma atualização ou coleta de dados terminar</label>`
      : `<form id="form-site" class="linha-form" style="display:flex;gap:10px;align-items:flex-end;flex-wrap:wrap;margin-top:12px">
        <label style="flex:1;min-width:200px">E-mail da conta de administração do site<input name="email" type="email" autocomplete="username"></label>
        <label style="flex:1;min-width:160px">Senha<input name="senha" type="password" autocomplete="current-password"></label>
        <button class="btn prim">Conectar</button></form>
        <p class="sub" style="margin-top:8px">A senha não fica guardada: o app guarda só a conexão, que pode ser desfeita a qualquer momento.</p>`}
  </section>`;
}

async function buscarSite() {
  S.siteBuscando = true;
  try { S.site = await api('GET', '/api/site'); } catch { S.site = null; }
  S.siteBuscando = false;
  const el = $('#cartao-site');
  if (el && S.site) el.outerHTML = cartaoSite();
  if (S.site?.rodando) setTimeout(acompanharSite, 2000);
}

async function acompanharSite() {
  const antes = S.site?.rodando;
  try { S.site = await api('GET', '/api/site'); } catch { return; }
  const el = $('#cartao-site');
  if (el) el.outerHTML = cartaoSite();
  if (S.site.rodando) setTimeout(acompanharSite, 2000);
  else if (antes) avisar(S.site.erro ? 'A publicação não terminou.' : 'Base publicada no site.');
}

let relogioColeta = null;
function acompanharColeta() {
  clearInterval(relogioColeta);
  relogioColeta = setInterval(async () => {
    const r = await api('GET', '/api/coleta').catch(() => null);
    if (!r) return;
    const terminou = S.coleta.rodando && !r.coleta.rodando;
    S.coleta = r.coleta; S.comps = r.comps; S.totais = r.totais; S.ufs = r.ufs;
    if (S.view === 'base') renderBase();
    renderAtualizar();
    if (!r.coleta.rodando) { clearInterval(relogioColeta); relogioColeta = null; }
    if (terminou) avisar('Coleta concluída.');
  }, 3000);
}

// Coleta iniciada por outra pessoa da equipe (ou retomada pelo app): a barra lateral percebe em até 1 minuto.
// No site não há coleta.
if (!SITE) setInterval(async () => {
  if (relogioColeta || document.hidden) return;
  const r = await api('GET', '/api/coleta').catch(() => null);
  if (!r) return;
  const mudou = r.coleta.rodando !== Boolean(S.coleta.rodando);
  S.coleta = r.coleta; S.comps = r.comps; S.totais = r.totais;
  renderAtualizar();
  if (r.coleta.rodando) acompanharColeta();
  else if (mudou && S.view === 'base') renderBase();
}, 60000);

// ---------------- Regras ----------------

function renderRegras() {
  const c = S.config;
  $('#conteudo').innerHTML = `
    <div class="topo"><div><p class="olho">Conformidade</p><h1>Regras e credencial</h1><p class="sub">O app libera cada etapa conforme a idade do atleta e a credencial de quem faz o contato.</p></div></div>
    <div class="config-grade">
      <form class="cartao" id="form-config">
        <h2>Credencial de intermediário</h2>
        <label>Tipo<select name="credencial">${opcoes(R.CREDENCIAIS.map((x) => [x.id, x.nome]), c.credencial, 'Nenhuma registrada')}</select></label>
        <label style="margin-top:10px">Número<input name="numero" value="${esc(c.numero)}" maxlength="40"></label>
        <label class="check" ${c.credencial === 'agente_fifa' ? '' : 'hidden'} id="linha-curso"><input type="checkbox" name="cursoMenores" ${c.cursoMenores ? 'checked' : ''}> Concluiu o curso de representação de menores da FIFA</label>
        <h2 style="margin-top:18px">Portfólio</h2>
        <label>Pasta das fichas de atletas<input name="portfolio" value="${esc(c.portfolio)}"></label>
        <button class="btn prim" style="margin-top:12px">Salvar</button>
      </form>
      <section class="cartao">
        <h2>Como o app trata cada idade</h2>
        <div class="regra"><span><span class="selo acompanhar">Só acompanhar</span></span><p><b>Até 15 anos e 6 meses.</b> Aparece na busca com a minutagem. O app não guarda contato da família e bloqueia a abordagem.</p></div>
        <div class="regra"><span><span class="selo responsavel">Contato via pais</span></span><p><b>De 15 anos e 6 meses até 18 anos.</b> Contato só com o responsável, com credencial registrada. Conversar com o atleta exige consentimento por escrito. Contrato e comissão ficam bloqueados.</p></div>
        <div class="regra"><span><span class="selo adulto">Maior de idade</span></span><p><b>A partir de 18 anos.</b> Todas as etapas liberadas.</p></div>
        <p class="nota-legal">Baseado na Lei Pelé (art. 27-C, VI), no Regulamento de Intermediários da CBF e no Regulamento de Agentes da FIFA. Confirme com advogado esportivo antes do uso real.</p>
      </section>
    </div>
    <div id="equipe"></div>`;
  if (S.eu?.papel === 'admin') renderEquipe();
  else $('#form-config').querySelectorAll('input, select, button').forEach((el) => { el.disabled = true; });
}

// ---------------- Equipe e acesso remoto ----------------

async function renderEquipe() {
  const [usuarios, ac] = await Promise.all([api('GET', '/api/usuarios'), api('GET', '/api/acesso')]);
  const el = $('#equipe');
  if (!el) return;
  const quando = (iso) => (iso ? new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : 'nunca');
  el.innerHTML = `
    <h2 class="secao">Equipe e acesso remoto</h2>
    <div class="config-grade">
      <section class="cartao">
        <h2>Endereço para a equipe</h2>
        ${ac.url ? `<p class="endereco-remoto"><b>${esc(ac.url)}</b><button type="button" class="btn" data-copiar="${esc(ac.url)}">Copiar</button></p>
            <p class="sub">${ac.tailscale ? 'Detectado automaticamente pelo Tailscale deste computador.' : 'Informado manualmente.'} Envie este endereço para quem você cadastrar ao lado.</p>`
          : `<p class="sub">O Tailscale ainda não está ativo neste computador. Depois de instalar e entrar, o endereço aparece aqui sozinho. Se preferir, informe-o abaixo.</p>`}
        <form id="form-endereco" class="linha-form"><label>Endereço do Tailscale (opcional)<input name="enderecoRemoto" placeholder="ex.: computador-gf.exemplo.ts.net" value="${esc(S.config.enderecoRemoto || '')}"></label><button class="btn">Salvar</button></form>
        <p class="nota-legal">Este computador precisa estar ligado, com o Scout Nemo aberto, para a equipe acessar. Quem entra por esse endereço sempre precisa de usuário e senha; aqui neste computador a entrada é direta.</p>
      </section>
      <section class="cartao">
        <h2>Pessoas com acesso</h2>
        ${usuarios.length ? `<div class="tabela-caixa sem-borda"><table class="mini"><thead><tr><th>Pessoa</th><th>Acesso</th><th>Último acesso</th><th></th></tr></thead><tbody>
          ${usuarios.map((u) => `<tr><td><b>${esc(u.nome)}</b><small>usuário: ${esc(u.login)}</small></td>
            <td>${u.ativo ? `<span class="selo adulto">${u.papel === 'admin' ? 'Administração' : 'Equipe'}</span>` : '<span class="selo neutro">Bloqueado</span>'}</td>
            <td><small>${quando(u.ultimo_acesso)}</small></td>
            <td class="dir"><button type="button" class="link" data-usuario-senha="${u.id}">Nova senha</button> ·
              <button type="button" class="link" data-usuario-ativo="${u.id}" data-ativo="${u.ativo ? 0 : 1}">${u.ativo ? 'Bloquear' : 'Liberar'}</button> ·
              <button type="button" class="link" data-usuario-remover="${u.id}" data-nome="${esc(u.nome)}">Remover</button></td></tr>`).join('')}
          </tbody></table></div>` : '<p class="sub">Ninguém cadastrado ainda.</p>'}
        <form id="form-usuario" class="campos" style="margin-top:16px" autocomplete="off">
          <label>Nome<input name="nome" required maxlength="80"></label>
          <label>Usuário<input name="login" required placeholder="ex.: maria.silva" autocapitalize="none"></label>
          <label>Senha inicial<input name="senha" type="password" required autocomplete="new-password" placeholder="mín. 8, com letras e números"></label>
          <label>Acesso<select name="papel"><option value="equipe">Equipe (busca, funil e contatos)</option><option value="admin">Administração (tudo, inclusive esta tela)</option></select></label>
          <div class="inteiro"><p id="erro-usuario" class="erro" hidden></p><button class="btn prim" style="margin-top:4px">Cadastrar pessoa</button></div>
        </form>
        <p class="nota-legal">Cada pessoa tem a própria senha: não compartilhe. Para tirar o acesso de alguém, use "Bloquear" ou "Remover"; a sessão dela é encerrada na hora.</p>
      </section>
    </div>`;
}

// ---------------- Eventos ----------------

let tempoFiltro;
document.addEventListener('input', (ev) => {
  if (ev.target.closest('#form-comp, #form-clubes-comp, #form-edicao')) {
    S.compFiltros[ev.target.name] = ev.target.value;
    clearTimeout(tempoFiltro);
    tempoFiltro = setTimeout(ev.target.closest('#form-edicao') ? desenharListaEdicao : desenharListaComp, 200);
    return;
  }
  const form = ev.target.closest('#form-filtros, #form-clubes');
  if (form) {
    const alvo = form.id === 'form-filtros' ? S.filtros : S.filtrosClubes;
    alvo[ev.target.name] = ev.target.value;
    const botao = form.querySelector('[data-filtros]');
    if (botao) botao.outerHTML = botaoFiltros(form.id);
    if (ev.target.name === 'genero') { alvo.comp = ''; (form.id === 'form-filtros' ? renderBuscar : renderClubes)(); return; }
    clearTimeout(tempoFiltro);
    tempoFiltro = setTimeout(form.id === 'form-filtros' ? buscar : listarClubes, 250);
    return;
  }
  if (ev.target.closest('#form-acomp') && !ev.target.id.startsWith('ct-')) atualizarFormAcomp();
});

document.addEventListener('change', (ev) => {
  if (ev.target.id === 'ano-coleta') { S.anoColeta = ev.target.value; renderBase(); }
  if (ev.target.name === 'credencial') $('#linha-curso').hidden = ev.target.value !== 'agente_fifa';
});

document.addEventListener('click', async (ev) => {
  const t = ev.target;
  try {
    if (t.closest('[data-inicio]')) {
      ev.preventDefault();
      S.view = SITE && document.body.classList.contains('sem-base') ? 'assinatura' : 'buscar';
      fecharFichaNavegando();
      await carregarEstado(); render(); window.scrollTo(0, 0);
      return;
    }
    const nav = t.closest('[data-view]');
    if (nav) { S.view = nav.dataset.view; fecharFichaNavegando(); await carregarEstado(); render(); return; }
    const filtros = t.closest('[data-filtros]');
    if (filtros) {
      const id = filtros.dataset.filtros;
      S.filtrosAbertos[id] = !S.filtrosAbertos[id];
      $('#' + id)?.classList.toggle('filtros-recolhidos', !S.filtrosAbertos[id]);
      filtros.outerHTML = botaoFiltros(id);
      return;
    }
    if (t.closest('[data-sair]')) { if (SITE) { await SITE.sair(); return; } await api('POST', '/api/sair', {}); location.href = '/'; return; }
    const copiar = t.closest('[data-copiar]');
    if (copiar) { await navigator.clipboard.writeText(copiar.dataset.copiar).catch(() => null); avisar('Endereço copiado.'); return; }
    const novaSenha = t.closest('[data-usuario-senha]');
    if (novaSenha) {
      const senha = prompt('Nova senha (mínimo 8 caracteres, com letras e números):');
      if (!senha) return;
      await api('PUT', `/api/usuarios/${novaSenha.dataset.usuarioSenha}`, { senha });
      avisar('Senha trocada. As sessões abertas dessa pessoa foram encerradas.');
      renderEquipe();
      return;
    }
    const ativo = t.closest('[data-usuario-ativo]');
    if (ativo) { await api('PUT', `/api/usuarios/${ativo.dataset.usuarioAtivo}`, { ativo: ativo.dataset.ativo === '1' }); renderEquipe(); return; }
    const remover = t.closest('[data-usuario-remover]');
    if (remover) {
      if (!confirm(`Remover o acesso de ${remover.dataset.nome}? Os contatos que essa pessoa registrou continuam no histórico.`)) return;
      await api('DELETE', `/api/usuarios/${remover.dataset.usuarioRemover}`);
      avisar('Acesso removido.');
      renderEquipe();
      return;
    }
    const competicao = t.closest('[data-competicao]');
    if (competicao) { abrirCompeticao(competicao.dataset.competicao); return; }
    const generoComp = t.closest('[data-comp-genero]');
    if (generoComp) { S.generoComps = generoComp.dataset.compGenero; renderCompeticoes(); return; }
    const ufComp = t.closest('[data-comp-uf]');
    if (ufComp) { S.ufComps = ufComp.dataset.compUf; renderCompeticoes(); return; }
    const abaComp = t.closest('[data-comp-aba]');
    if (abaComp) { S.compAba = abaComp.dataset.compAba; desenharCompeticao(); return; }
    const rankComp = t.closest('[data-comp-rank]');
    if (rankComp) { S.compRank = rankComp.dataset.compRank; desenharCompeticao(); return; }
    if (t.closest('[data-exportar-comp]')) { if (daEdicao(S.compAba)) exportarEdicao(); else exportarCompeticao(); return; }
    const inscritosClube = t.closest('[data-inscritos]');
    if (inscritosClube) {
      const c = EDICOES[S.compId].clubes.find((x) => x.slug === inscritosClube.dataset.inscritos);
      Object.assign(S.compFiltros, { uf: c.uf, nomeClube: c.nome, clubeExato: { nome: c.nome, slug: c.slug }, nomeAtleta: '', anoNasc: '' });
      S.compAba = 'inscritos';
      if (edicaoMarcada(S.compId)) await renderEdicao(EDICOES[S.compId]); else desenharCompeticao();
      return;
    }
    const abaEdicao = t.closest('[data-edicao-aba]');
    if (abaEdicao) { S.compAba = abaEdicao.dataset.edicaoAba; $$('[data-edicao-aba]').forEach((b) => b.classList.toggle('ativa', b === abaEdicao)); desenharListaEdicao(); return; }
    if (t.closest('[data-exportar-edicao]')) { exportarEdicao(); return; }
    const coletarEdicao = t.closest('[data-coletar-edicao]');
    if (coletarEdicao) {
      const e = EDICOES[coletarEdicao.dataset.coletarEdicao];
      S.coleta = await api('POST', '/api/coleta', { caminho: e.caminho, ano: e.ano });
      acompanharColeta();
      avisar('Leitura das súmulas colocada na fila. Acompanhe em "Base de dados".');
      return;
    }
    const atualizarComp = t.closest('[data-atualizar-comp]');
    if (atualizarComp) {
      S.coleta = await api('POST', '/api/coleta', { caminho: atualizarComp.dataset.atualizarComp, ano: S.comp.comp.ano });
      acompanharColeta();
      avisar('Atualização colocada na fila. Acompanhe em "Base de dados".');
      return;
    }
    if (t.closest('[data-limpar]')) { S.filtros = { ...FILTROS_VAZIOS }; renderBuscar(); return; }
    if (t.closest('[data-exportar]')) { await exportarPlanilha(); return; }
    if (t.closest('[data-fechar]')) { fecharFicha(); return; }
    if (t.closest('[data-voltar]')) {
      // Ficha aberta por cima de outra: o voltar da ficha usa o histórico, igual ao botão voltar do celular.
      if (history.state?.ficha && history.state.nivel > 1 && S.pilha.length) history.back(); else await voltarFicha();
      return;
    }
    const naFicha = Boolean(t.closest('#ficha'));
    const abrirAtleta = t.closest('[data-abrir], [data-atleta]');
    if (abrirAtleta) { await abrir('atleta', abrirAtleta.dataset.abrir || abrirAtleta.dataset.atleta, {}, naFicha); return; }
    const clubeComp = t.closest('[data-clube-comp]');
    if (clubeComp) { const pilha = S.pilha; await abrir('clube', S.ficha.clube.id, { comp: clubeComp.dataset.clubeComp }, false); S.pilha = pilha; atualizarVoltar(); return; }
    const clube = t.closest('[data-clube]');
    if (clube) { await abrir('clube', clube.dataset.clube, { comp: clube.dataset.comp }, naFicha); return; }
    const port = t.closest('[data-portfolio]');
    if (port) { await abrir('portfolio', port.dataset.portfolio, {}, naFicha); return; }
    const coletar = t.closest('[data-coletar]');
    if (coletar) {
      S.coleta = await api('POST', '/api/coleta', { caminho: coletar.dataset.coletar, ano: S.anoColeta });
      renderBase(); acompanharColeta(); avisar('Coleta colocada na fila.');
      return;
    }
    const coletarGrupo = t.closest('[data-coletar-grupo]');
    if (coletarGrupo) {
      const [genero, uf] = coletarGrupo.dataset.coletarGrupo.split('|');
      const itens = S.catalogo.filter((x) => x.genero === genero && (x.uf || '') === uf);
      for (const x of itens) S.coleta = await api('POST', '/api/coleta', { caminho: x.caminho, ano: S.anoColeta });
      renderBase(); acompanharColeta(); avisar(`${itens.length} competições colocadas na fila.`);
      return;
    }
    if (t.closest('[data-atualizar-todas]')) {
      S.coleta = await api('POST', '/api/coleta/todas');
      renderBase(); acompanharColeta(); avisar('Todas as competições coletadas foram colocadas na fila.');
      return;
    }
    if (t.closest('[data-atualizar-tudo]')) {
      const novas = Object.values(EDICOES).filter((e) => S.hoje >= e.inicio && S.hoje <= e.fim && !S.comps.some((c) => c.id === e.id));
      const n = S.comps.length + novas.length;
      if (!S.site && S.eu?.papel === 'admin') S.site = await api('GET', '/api/site').catch(() => null);
      const noSite = S.site?.conectado && S.site?.automatico ? '\n\nAo terminar, a base nova vai sozinha para o site dos assinantes.' : '';
      if (!confirm(`Buscar na internet os jogos e as súmulas novos das ${n} competições da base?\n\nO app lê só o que ainda não tem. Pode levar algumas horas, e o app precisa ficar aberto até terminar. Dá para continuar usando enquanto isso.${noSite}`)) return;
      for (const e of novas) S.coleta = await api('POST', '/api/coleta', { caminho: e.caminho, ano: e.ano });
      S.coleta = await api('POST', '/api/coleta/todas');
      renderAtualizar(); acompanharColeta();
      if (S.view === 'base') renderBase();
      avisar(`Atualização iniciada: ${n} competições na fila.`);
      return;
    }
    if (t.closest('[data-ver-coleta]')) {
      S.view = 'base'; fecharFichaNavegando();
      await carregarEstado(); render();
      $('.progresso')?.scrollIntoView({ block: 'nearest' });
      return;
    }
    if (t.closest('[data-publicar-site]')) {
      if (!confirm('Publicar a base atual no site dos assinantes?\n\nVai uma cópia sem acompanhamentos, contatos, anotações, portfólio e usuários. Leva cerca de 1 minuto.')) return;
      S.site = await api('POST', '/api/site/publicar');
      $('#cartao-site').outerHTML = cartaoSite();
      setTimeout(acompanharSite, 1500);
      return;
    }
    const auto = t.closest('[data-site-automatico]');
    if (auto) {
      S.site = await api('POST', '/api/site/automatico', { ligado: auto.checked });
      avisar(S.site.automatico ? 'O site vai receber a base nova sempre que a atualização terminar.' : 'Publicação automática desligada: use o botão "Publicar no site".');
      return;
    }
    if (t.closest('[data-desconectar-site]')) {
      if (!confirm('Desconectar a conta do site? Para publicar de novo será preciso entrar com e-mail e senha.')) return;
      S.site = await api('POST', '/api/site/desconectar');
      $('#cartao-site').outerHTML = cartaoSite();
      return;
    }
    if (t.closest('[data-parar]')) { S.coleta = await api('POST', '/api/coleta/parar'); avisar('Parando a coleta…'); return; }
    const acomp = t.closest('[data-acompanhar]');
    if (acomp) {
      await api('POST', `/api/atletas/${acomp.dataset.acompanhar}/acompanhar`);
      const pilha = S.pilha;
      await abrir('atleta', acomp.dataset.acompanhar, {}, false);
      S.pilha = pilha; atualizarVoltar();
      avisar('Atleta incluído nos acompanhados.');
      if (S.view === 'buscar') buscar();
      return;
    }
    const desacomp = t.closest('[data-desacompanhar]');
    if (desacomp) {
      if (!confirm('Parar de acompanhar? A situação do empresário e o histórico de contatos serão apagados.')) return;
      await api('DELETE', `/api/atletas/${desacomp.dataset.desacompanhar}/acompanhamento`);
      const pilha = S.pilha;
      await abrir('atleta', desacomp.dataset.desacompanhar, {}, false);
      S.pilha = pilha; atualizarVoltar();
      if (S.view === 'acompanhados') renderAcompanhados(); else if (S.view === 'buscar') buscar();
      return;
    }
    if (t.closest('#ct-add')) {
      const erro = $('#ct-erro');
      try {
        await api('POST', `/api/atletas/${S.ficha.atleta.id}/contatos`, {
          data: $('#ct-data').value, com: $('#ct-com').value, canal: $('#ct-canal').value, resumo: $('#ct-resumo').value,
        });
        const pilha = S.pilha;
        await abrir('atleta', S.ficha.atleta.id, {}, false);
        S.pilha = pilha; atualizarVoltar();
        avisar('Contato registrado.');
      } catch (e) { erro.textContent = e.message; erro.hidden = false; }
    }
  } catch (e) { avisar(e.message); }
});

document.addEventListener('keydown', (ev) => {
  if (ev.key !== 'Enter') return;
  const linha = ev.target.closest('tr[data-abrir], tr[data-clube], tr[data-portfolio]');
  if (linha) linha.click();
});

document.addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const f = ev.target;
  if (f.id === 'form-config') {
    S.config = await api('PUT', '/api/config', { credencial: f.credencial.value, numero: f.numero.value, cursoMenores: f.cursoMenores.checked, portfolio: f.portfolio.value });
    renderRegras();
    avisar('Configuração salva.');
  }
  if (f.id === 'form-usuario') {
    const erro = $('#erro-usuario');
    try {
      await api('POST', '/api/usuarios', Object.fromEntries(new FormData(f).entries()));
      avisar('Pessoa cadastrada. Envie a ela o endereço, o usuário e a senha inicial.');
      renderEquipe();
    } catch (e) { erro.textContent = e.message; erro.hidden = false; }
  }
  if (f.id === 'form-site') {
    try {
      S.site = await api('POST', '/api/site/conectar', { email: f.email.value, senha: f.senha.value });
      $('#cartao-site').outerHTML = cartaoSite();
      avisar('Conta do site conectada.');
    } catch (e) { avisar(e.message); }
  }
  if (f.id === 'form-endereco') {
    try {
      S.config = await api('PUT', '/api/config', { ...S.config, enderecoRemoto: f.enderecoRemoto.value });
      avisar('Endereço salvo.');
      renderEquipe();
    } catch (e) { avisar(e.message); }
  }
  if (f.id === 'form-acomp') {
    const erro = $('#erro-acomp');
    try {
      await api('PUT', `/api/atletas/${S.ficha.atleta.id}/acompanhamento`, Object.fromEntries(new FormData(f).entries()));
      const pilha = S.pilha;
      await abrir('atleta', S.ficha.atleta.id, {}, false);
      S.pilha = pilha; atualizarVoltar();
      avisar('Acompanhamento salvo.');
      if (S.view === 'acompanhados') renderAcompanhados();
    } catch (e) { erro.textContent = e.message; erro.hidden = false; erro.scrollIntoView({ block: 'nearest' }); }
  }
});

function iniciarApp() {
  return carregarEstado().then(async () => {
    aplicandoRota = true;
    try { render(); } finally { aplicandoRota = false; }
    if (lerRota()) await aplicarRota(); else gravarRota('replace');
    if (S.coleta.rodando) acompanharColeta();
  }).catch(() => {
    $('#conteudo').innerHTML = `<div class="cartao vazio">Não foi possível abrir os dados. ${SITE ? 'Recarregue a página.' : 'Feche e abra o Scout Nemo novamente.'}</div>`;
  });
}
if (SITE) SITE.conectarApp({ S, render, iniciarApp, avisar, esc, num }); else iniciarApp();
