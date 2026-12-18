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
const COMP_FILTROS_VAZIOS = { clube: '', idadeMax: '', faixa: '', minMin: '' };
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
  $('#conteudo').innerHTML = cab + avisoFila + filtroUf + grupos.map(([g, t]) => {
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
  Object.assign(S, { view: 'competicao', compId: id, comp: null, compAba: 'destaques', compFiltros: { ...COMP_FILTROS_VAZIOS } });
  render();
  window.scrollTo(0, 0);
}

async function renderCompeticao() {
  $('#conteudo').innerHTML = '<div class="topo"><div><button type="button" class="link" data-view="competicoes">← Todas as competições</button></div></div><div class="cartao vazio">Calculando os destaques…</div>';
  const p = await api('GET', `/api/competicoes/${encodeURIComponent(S.compId)}`);
  if (S.view !== 'competicao' || S.compId !== p.comp.id) return;
  S.comp = p;
  desenharCompeticao();
}

const ABAS_COMP = [
  ['destaques', 'Destaques'], ['revelacoes', 'Revelações'], ['artilharia', 'Artilharia'], ['utilizadas', 'Mais utilizadas'],
  ['goleiras', 'Goleiras'], ['porclube', 'Destaque de cada clube'], ['clubes', 'Clubes'], ['gf', 'Atletas do portfólio'],
];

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
      <p class="sub">Fonte: ${esc(NOMES_FONTE[c.fonte] || c.fonte)}${c.coletado_em ? `, atualizada em ${R.dataBR(c.coletado_em.slice(0, 10))}` : ''}. O ranking considera quem jogou ao menos ${num(k.minMin)} minutos.</p></div>
      <div class="linha-botoes" style="margin:0"><button class="btn" data-exportar-comp>Exportar lista</button>${SITE ? '' : `<button class="btn" data-atualizar-comp="${esc(c.caminho)}">Atualizar dados</button>`}</div></div>
    <div class="tiles tiles-comp">
      <div><span>Jogos</span><b>${num(k.jogos)}</b></div>
      <div><span>Gols</span><b>${num(k.gols)}</b><small>${k.jogos ? dec(k.gols / k.jogos) : '0'} por jogo</small></div>
      <div><span>Clubes</span><b>${num(k.clubes)}</b></div>
      <div><span>Atletas</span><b>${num(k.atletas)}</b><small>${num(k.elegiveis)} no ranking</small></div>
      <div><span>Idade mediana</span><b>${k.idadeMediana !== null ? dec(k.idadeMediana) : '—'}</b><small>${k.idadeMediana !== null ? 'de quem está no ranking' : 'sem datas de nascimento'}</small></div>
      ${SITE ? '' : `<div><span>Do portfólio</span><b>${p.gf.length}</b></div>`}
    </div>
    <div class="abas abas-comp">${ABAS_COMP.filter(([id]) => !SITE || id !== 'gf').map(([id, nome]) => `<button type="button" class="${S.compAba === id ? 'ativa' : ''}" data-comp-aba="${id}">${rotuloAba(id, nome)}</button>`).join('')}</div>
    <form class="filtros-grade cartao filtros-comp" id="form-comp" ${S.compAba === 'clubes' ? 'hidden' : ''}>
      <label class="largo">Clube<select name="clube">${opcoes(p.clubes.map((x) => [x.id, `${x.nome}${x.uf ? ' · ' + x.uf : ''}`]), S.compFiltros.clube, 'Todos os clubes')}</select></label>
      <label>Idade até<input name="idadeMax" type="number" min="10" max="45" value="${esc(S.compFiltros.idadeMax)}"></label>
      <label>Faixa de idade<select name="faixa">${opcoes(Object.entries(R.ROTULOS_FAIXA), S.compFiltros.faixa, 'Todas')}</select></label>
      <label class="largo">Minutos mínimos<input name="minMin" type="number" min="0" step="45" placeholder="${k.minMin} (padrão da competição)" value="${esc(S.compFiltros.minMin)}"></label>
    </form>
    <p class="explica-aba">${{
      destaques: 'Maiores índices de destaque da competição: uso pelo técnico, titularidade, produção, idade e campanha do time.',
      revelacoes: `Atletas de até ${idadeRev} anos com minutos suficientes, ordenadas pelo índice.`,
      artilharia: 'Quem mais marcou. Empates são desfeitos pelos gols a cada 90 minutos.',
      utilizadas: 'Quem mais jogou em relação aos minutos possíveis do próprio clube.',
      goleiras: `${fem ? 'Goleiras' : 'Goleiros'} com menos gols sofridos a cada 90 minutos em campo (estimativa pelos minutos jogados).`,
      porclube: 'A atleta de maior índice de cada clube: bom ponto de partida para conhecer todas as equipes.',
      clubes: `Campanha dos clubes nesta competição. Clique num clube para ver o elenco${SITE ? '' : ' e as atletas do portfólio que combinam com ele'}.`,
      gf: 'Atletas do portfólio que jogaram esta competição, com a posição de cada uma no ranking de destaques.',
    }[S.compAba]}</p>
    <div id="lista-comp"></div>`;
  desenharListaComp();
}

function desenharListaComp() {
  const p = S.comp;
  const el = $('#lista-comp');
  if (!el) return;
  if (S.compAba === 'clubes') {
    el.innerHTML = `<div class="tabela-caixa"><table>
      <thead><tr><th>#</th><th>Clube</th><th class="dir">Jogos</th><th class="dir">Aprov.</th><th class="dir">Gols feitos</th><th class="dir">Gols sofridos</th><th>Destaque do clube</th></tr></thead>
      <tbody>${p.clubes.map((x, i) => {
        const melhor = p.atletas.find((a) => a.clube_id === x.id && a.elegivel);
        return `<tr data-clube="${esc(x.id)}" data-comp="${esc(p.comp.id)}" tabindex="0"><td class="rank">${i + 1}</td>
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
  const lista = S.compAba === 'clubes' ? [] : listaDaAba();
  const celula = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const colunas = ['Posição', 'Nome', 'Apelido', 'Clube', 'UF', 'Idade', 'Nascimento', 'Naturalidade', 'Jogos', 'Titular', 'Minutos', 'Minutagem %', 'Gols', "Gols sofridos/90'", 'Índice', 'Motivos'];
  const linhas = [colunas.map(celula).join(';')].concat(lista.map((a, i) => [i + 1, a.nome, a.apelido, a.clube, a.uf, a.idade, a.nascimento, a.naturalidade,
    a.jogos, a.titular, a.minutos, a.perc, a.gols, a.gs90 !== null ? dec(a.gs90) : '', a.indice, a.motivos.join(' · ')].map(celula).join(';')));
  const nomeAba = (ABAS_COMP.find(([id]) => id === S.compAba) || [, 'lista'])[1].toLowerCase().replace(/\s+/g, '-');
  const blob = new Blob(['﻿' + linhas.join('\r\n')], { type: 'text/csv;charset=utf-8' });
  const link = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: `${p.comp.nome}-${p.comp.ano}-${nomeAba}.csv`.replace(/\s+/g, '-').toLowerCase() });
  link.click();
  URL.revokeObjectURL(link.href);
  avisar(`Planilha com ${num(lista.length)} atletas gerada.`);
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
    <section class="grade-2">${grupo('masculino', 'Masculino')}${grupo('feminino', 'Feminino')}</section>
    ${!SITE && S.eu?.papel === 'admin' ? cartaoSite() : ''}
    <p class="nota-legal">Cada competição leva de 10 minutos a 1 hora e meia, porque o app espera entre uma página e outra para não sobrecarregar o site da CBF. A coleta só avança com o app aberto. Se parar no meio, a próxima continua de onde parou.</p>`;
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
  if (ev.target.closest('#form-comp')) {
    S.compFiltros[ev.target.name] = ev.target.value;
    clearTimeout(tempoFiltro);
    tempoFiltro = setTimeout(desenharListaComp, 200);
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
    if (t.closest('[data-exportar-comp]')) { exportarCompeticao(); return; }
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
      const n = S.comps.length;
      if (!S.site && S.eu?.papel === 'admin') S.site = await api('GET', '/api/site').catch(() => null);
      const noSite = S.site?.conectado && S.site?.automatico ? '\n\nAo terminar, a base nova vai sozinha para o site dos assinantes.' : '';
      if (!confirm(`Buscar na internet os jogos e as súmulas novos das ${n} competições da base?\n\nO app lê só o que ainda não tem. Pode levar algumas horas, e o app precisa ficar aberto até terminar. Dá para continuar usando enquanto isso.${noSite}`)) return;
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
