'use strict';
// Site dos assinantes do Scout Nemo (GitHub Pages + Supabase).
// Conta por e-mail e senha; assinatura paga por Pix e liberada à mão pela administração;
// a base de atletas só é baixada por quem está com o acesso em dia (regras no Supabase).
/* global supabase, qrcode */
(function () {
  const CFG = window.SCOUT_CONFIG;
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const real = (centavos) => (Number(centavos || 0) / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  const dataBR = (iso) => (iso ? new Date(iso).toLocaleDateString('pt-BR') : '—');
  const dataHora = (iso) => (iso ? new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—');
  const num = (n) => Number(n || 0).toLocaleString('pt-BR');
  const hojeLocal = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  const diasAte = (iso) => Math.ceil((new Date(iso) - new Date()) / 86400000);

  const STATUS = {
    aguardando_pagamento: ['Aguardando pagamento', 'responsavel'], em_conferencia: ['Em conferência', 'azul'],
    aprovado: ['Aprovado', 'adulto'], recusado: ['Recusado', 'acompanhar'], cancelado: ['Cancelado', 'neutro'],
  };
  const selo = (status) => `<span class="selo ${STATUS[status]?.[1] || 'neutro'}">${STATUS[status]?.[0] || esc(status)}</span>`;

  // Teste neste computador (localhost): abre uma base local sem conta, só para conferir as telas.
  const TESTE_LOCAL = ['localhost', '127.0.0.1'].includes(location.hostname) && new URLSearchParams(location.search).has('base-local');
  const sb = window.supabase.createClient(CFG.supabaseUrl, CFG.chave, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true } });

  const E = { usuario: null, assinante: null, admin: false, planos: [], ajustes: null, pedidos: [], resumo: {}, baseAberta: false, publicacao: null, app: null };

  async function q(promessa) {
    const { data, error } = await promessa;
    if (error) throw new Error(traduzirErro(error.message));
    return data;
  }

  // Site de teste aberto neste computador: os links dos e-mails apontam para cá e não abrem no celular.
  const NESTE_PC = ['localhost', '127.0.0.1'].includes(location.hostname);
  const AVISO_PC = '<p class="aviso-entrada">Teste neste computador: abra o e-mail aqui mesmo. No celular, o link do teste não abre.</p>';

  function traduzirErro(m) {
    const t = String(m || '');
    if (/Invalid login credentials/i.test(t)) return 'E-mail ou senha incorretos.';
    if (/Email not confirmed/i.test(t)) return 'Confirme seu e-mail pelo link que enviamos antes de entrar.';
    if (/User already registered/i.test(t)) return 'Já existe uma conta com este e-mail. Use "Entrar" ou "Esqueci a senha".';
    if (/Password should be at least/i.test(t)) return 'A senha precisa ter pelo menos 8 caracteres.';
    if (/email rate limit/i.test(t)) return 'O site já enviou o máximo de e-mails permitido nesta hora. Tente de novo daqui a uma hora.';
    if (/security purposes|only request this after/i.test(t)) return 'Por segurança, espere um minuto antes de pedir outro e-mail.';
    if (/rate limit|too many/i.test(t)) return 'Muitas tentativas seguidas. Espere alguns minutos e tente de novo.';
    if (/Failed to fetch|NetworkError/i.test(t)) return 'Sem conexão com o servidor. Confira a internet e tente de novo.';
    if (/missing email or phone|missing email|missing password/i.test(t)) return 'Informe o e-mail e a senha.';
    if (/Unable to validate email|invalid format|email address .* is invalid|invalid email/i.test(t)) return 'E-mail inválido. Confira se digitou certo.';
    if (/New password should be different/i.test(t)) return 'A senha nova precisa ser diferente da atual.';
    if (/Signups not allowed|signup is disabled/i.test(t)) return 'O cadastro de contas novas está fechado no momento.';
    if (/User not found/i.test(t)) return 'Não encontramos uma conta com este e-mail.';
    if (/expired|invalid.*(token|link)|otp/i.test(t)) return 'Este link expirou ou já foi usado. Peça um novo em "Esqueci a senha".';
    return t || 'Não foi possível concluir.';
  }

  // Confere o formato antes de mandar ao servidor (o aviso sai em português e não gasta tentativa).
  const emailValido = (v) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(v || '').trim());

  // ---------------- Consultas em segundo plano (worker) ----------------

  let worker = null;
  let seq = 0;
  const pendentes = new Map();
  function chamarWorker(msg, transferir = []) {
    if (!worker) {
      worker = new Worker(`consultas-worker.js?v=${CFG.versao || ''}`);
      worker.onmessage = (ev) => {
        const p = pendentes.get(ev.data.id);
        if (!p) return;
        pendentes.delete(ev.data.id);
        if (ev.data.ok) p.ok(ev.data.dados); else p.falha(new Error(ev.data.erro));
      };
      worker.onerror = (ev) => { for (const p of pendentes.values()) p.falha(new Error(ev.message || 'Falha ao consultar a base.')); pendentes.clear(); };
    }
    return new Promise((ok, falha) => {
      const id = ++seq;
      pendentes.set(id, { ok, falha });
      worker.postMessage({ ...msg, id }, transferir);
    });
  }

  // ---------------- Cópia da base guardada no navegador ----------------
  // Evita baixar a base de novo a cada visita. É apagada ao sair da conta ou quando o acesso vence.

  function abrirIdb() {
    return new Promise((ok, falha) => {
      const r = indexedDB.open('scout-nemo', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('base');
      r.onsuccess = () => ok(r.result);
      r.onerror = () => falha(r.error);
    });
  }
  async function cacheLer(arquivo) {
    try {
      const db = await abrirIdb();
      return await new Promise((ok) => {
        const r = db.transaction('base').objectStore('base').get('atual');
        r.onsuccess = () => ok(r.result && r.result.arquivo === arquivo ? r.result.buffer : null);
        r.onerror = () => ok(null);
      });
    } catch { return null; }
  }
  async function cacheGravar(arquivo, buffer) {
    try {
      const db = await abrirIdb();
      await new Promise((ok) => {
        const t = db.transaction('base', 'readwrite');
        t.objectStore('base').put({ arquivo, buffer }, 'atual');
        t.oncomplete = ok; t.onerror = ok; t.onabort = ok;
      });
    } catch { /* sem espaço: baixa de novo na próxima visita */ }
  }
  async function cacheApagar() {
    try {
      const db = await abrirIdb();
      await new Promise((ok) => {
        const t = db.transaction('base', 'readwrite');
        t.objectStore('base').clear();
        t.oncomplete = ok; t.onerror = ok; t.onabort = ok;
      });
    } catch { /* nada guardado */ }
  }

  async function baixarComProgresso(url, aviso) {
    const r = await fetch(url);
    if (!r.ok) throw new Error('Não foi possível baixar a base. Recarregue a página.');
    const total = Number(r.headers.get('content-length')) || 0;
    if (!r.body || !total) return new Uint8Array(await r.arrayBuffer());
    const leitor = r.body.getReader();
    const partes = [];
    let recebido = 0;
    for (;;) {
      const { done, value } = await leitor.read();
      if (done) break;
      partes.push(value);
      recebido += value.length;
      aviso(`Baixando a base: ${Math.round((recebido / total) * 100)}% de ${(total / 1e6).toFixed(1).replace('.', ',')} MB`);
    }
    const tudo = new Uint8Array(recebido);
    let pos = 0;
    for (const p of partes) { tudo.set(p, pos); pos += p.length; }
    return tudo;
  }

  async function descompactar(gz) {
    const fluxo = new Blob([gz]).stream().pipeThrough(new DecompressionStream('gzip'));
    return new Response(fluxo).arrayBuffer();
  }

  async function abrirBase(aviso) {
    let arquivo;
    let buffer;
    if (TESTE_LOCAL) {
      arquivo = 'base-local.db.gz';
      aviso('Abrindo a base de teste…');
      buffer = await descompactar(await baixarComProgresso('base-local.db.gz', aviso));
    } else {
      E.publicacao = await q(sb.from('publicacoes').select('*').order('publicado_em', { ascending: false }).limit(1).maybeSingle());
      if (!E.publicacao) return false;
      arquivo = E.publicacao.arquivo;
      buffer = await cacheLer(arquivo);
      if (!buffer) {
        const assinada = await q(sb.storage.from('base').createSignedUrl(arquivo, 300));
        const gz = await baixarComProgresso(assinada.signedUrl, aviso);
        aviso('Abrindo a base…');
        buffer = await descompactar(gz);
        await cacheGravar(arquivo, buffer);
      }
    }
    aviso('Preparando as consultas…');
    await chamarWorker({ tipo: 'abrir', buffer }, [buffer]);
    E.baseAberta = true;
    return true;
  }

  // ---------------- Pix (BR Code estático com valor) ----------------

  const semAcento = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9 .-]/g, '').trim();
  const campo = (id, valor) => `${id}${String(valor.length).padStart(2, '0')}${valor}`;

  function crc16(texto) {
    let crc = 0xffff;
    for (const b of new TextEncoder().encode(texto)) {
      crc ^= b << 8;
      for (let i = 0; i < 8; i++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
    }
    return crc.toString(16).toUpperCase().padStart(4, '0');
  }

  function normalizarChave(k) {
    const t = String(k || '').trim();
    if (!t) return '';
    if (t.includes('@')) return t.toLowerCase();
    if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(t)) return t.toLowerCase();
    if (t.startsWith('+')) return '+' + t.replace(/\D/g, '');
    const d = t.replace(/\D/g, '');
    return d.length === 11 || d.length === 14 ? d : t;
  }

  function codigoPix({ chave, recebedor, cidade, centavos, txid }) {
    const conta = campo('00', 'br.gov.bcb.pix') + campo('01', normalizarChave(chave));
    let p = campo('00', '01') + campo('26', conta) + campo('52', '0000') + campo('53', '986')
      + campo('54', (centavos / 100).toFixed(2)) + campo('58', 'BR')
      + campo('59', semAcento(recebedor).slice(0, 25) || 'Scout Nemo') + campo('60', semAcento(cidade).slice(0, 15) || 'Brasil')
      + campo('62', campo('05', String(txid || '***').replace(/[^A-Za-z0-9]/g, '').slice(0, 25) || '***'));
    p += '6304';
    return p + crc16(p);
  }

  function qrSvg(texto) {
    const qr = qrcode(0, 'M');
    qr.addData(texto);
    qr.make();
    return qr.createSvgTag({ cellSize: 4, margin: 2, scalable: true, alt: 'QR Code do Pix' });
  }

  function linkWhatsApp(numero, texto) {
    let d = String(numero || '').replace(/\D/g, '');
    if (d.length === 10 || d.length === 11) d = '55' + d;
    return d ? `https://wa.me/${d}?text=${encodeURIComponent(texto)}` : '';
  }

  // ---------------- Conta ----------------

  async function carregarConta() {
    const uid = E.usuario.id;
    const [assinante, admin, planos, ajustes, pedidos] = await Promise.all([
      q(sb.from('assinantes').select('*').eq('user_id', uid).maybeSingle()),
      q(sb.from('admins').select('user_id').eq('user_id', uid).maybeSingle()),
      q(sb.from('planos').select('*').order('ordem')),
      q(sb.from('ajustes').select('*').eq('id', 1).maybeSingle()),
      q(sb.from('pedidos').select('*').eq('user_id', uid).order('criado_em', { ascending: false }).limit(12)),
    ]);
    Object.assign(E, { assinante, admin: Boolean(admin), planos, ajustes, pedidos });
    if (E.admin) await contarPedidosAbertos();
  }

  // Pedidos esperando a administração (aguardando o Pix ou para conferir): número no item "Administração" do menu.
  const ABERTOS = ['aguardando_pagamento', 'em_conferencia'];
  async function contarPedidosAbertos() {
    if (TESTE_LOCAL) {
      E.abertos = (ADM.demo?.pedidos || []).filter((p) => ABERTOS.includes(p.status)).length;
      E.paraConferir = (ADM.demo?.pedidos || []).filter((p) => p.status === 'em_conferencia').length;
      return;
    }
    const [todos, conferir] = await Promise.all([
      sb.from('pedidos').select('id', { count: 'exact', head: true }).in('status', ABERTOS),
      sb.from('pedidos').select('id', { count: 'exact', head: true }).eq('status', 'em_conferencia'),
    ]);
    if (!todos.error) E.abertos = todos.count || 0;
    if (!conferir.error) E.paraConferir = conferir.count || 0;
  }

  function mostrarContadorAdmin() {
    const el = $('#contador-admin');
    if (!el) return;
    const n = E.admin ? E.abertos || 0 : 0;
    el.hidden = !n;
    el.textContent = n > 99 ? '99+' : String(n);
    el.classList.toggle('urgente', Boolean(E.paraConferir));
    const botao = el.closest('[data-view]');
    if (botao) botao.title = n ? `${n} ${n === 1 ? 'pedido em aberto' : 'pedidos em aberto'}${E.paraConferir ? ` (${E.paraConferir} para conferir)` : ''}` : '';
  }

  // Aviso no topo quando faltam 3 dias ou menos de acesso (some ao renovar ou ao fechar, até a próxima visita).
  function faixaVencimento() {
    const el = $('#faixa-site');
    if (!el) return;
    const ate = E.assinante?.acesso_ate;
    const horas = ate ? (new Date(ate) - new Date()) / 3600000 : null;
    let fechada = false;
    try { fechada = sessionStorage.getItem('scout-faixa-vencimento') === ate; } catch { /* sem armazenamento */ }
    const mostrar = !E.admin && horas !== null && horas > 0 && horas <= 72 && !pedidoAberto() && !fechada;
    el.hidden = !mostrar;
    if (!mostrar) { el.innerHTML = ''; return; }
    const dias = Math.floor(horas / 24);
    const prazo = horas < 24 ? 'em menos de 24 horas' : `em ${dias} ${dias === 1 ? 'dia' : 'dias'}`;
    el.innerHTML = `<div class="faixa responsavel faixa-vencimento" role="status">
      <div><b>Seu acesso vence ${prazo}, em ${dataHora(ate)}.</b>Renove agora para não perder o acesso: os dias novos somam ao que ainda falta.</div>
      <div class="linha-botoes"><button type="button" class="btn prim" data-view="assinatura">Renovar</button><button type="button" class="btn" data-fechar-faixa="${esc(ate)}">Agora não</button></div></div>`;
  }

  const temAcesso = () => E.admin || Boolean(E.assinante?.acesso_ate && new Date(E.assinante.acesso_ate) > new Date());
  const eu = () => ({ nome: E.assinante?.nome || E.usuario?.email || '', papel: E.admin ? 'admin' : 'assinante', local: false });
  const pedidoAberto = () => E.pedidos.find((p) => p.status === 'aguardando_pagamento' || p.status === 'em_conferencia');

  async function carregarResumo() {
    try { E.resumo = (await q(sb.rpc('resumo_publico'))) || {}; } catch { E.resumo = {}; }
  }

  // ---------------- Tela de entrada (sem conta aberta) ----------------

  function marcaSvg(id) {
    return `<svg viewBox="0 0 48 48" aria-hidden="true"><defs><linearGradient id="${id}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#3d7bf0"/><stop offset="1" stop-color="#1649a8"/></linearGradient></defs><rect width="48" height="48" rx="12" fill="url(#${id})"/><circle cx="24" cy="24" r="12.5" fill="none" stroke="#fff" stroke-width="2.6"/><circle cx="24" cy="24" r="3.2" fill="#fff"/><path d="M24 6.5v7M24 34.5v7M6.5 24h7M34.5 24h7" fill="none" stroke="#fff" stroke-width="2.6" stroke-linecap="round"/></svg>`;
  }

  const ICONE_WHATS = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.2a8.7 8.7 0 00-7.5 13.1L3.3 20.8l4.6-1.2A8.7 8.7 0 1012 3.2z"/><path d="M9.2 8.1c.2-.4.4-.4.7-.4h.5c.2 0 .4 0 .5.4l.7 1.6c.1.2.1.4 0 .6l-.5.6c-.1.2-.1.3 0 .5.4.7 1 1.4 1.7 1.9.3.2.6.4 1 .5.2.1.3 0 .4-.1l.6-.7c.2-.2.3-.2.5-.1l1.5.7c.2.1.4.2.4.4 0 .4-.1 1-.5 1.4-.5.5-1.3.8-2.1.6-1.5-.3-2.9-1.2-4-2.3-1-1-1.8-2.3-2.1-3.6-.2-.8.1-1.6.7-2z"/></svg>';

  function cartoesPlanos(planos, botao) {
    const ativos = planos.filter((p) => p.ativo && p.preco_centavos > 0);
    if (!ativos.length) return '<p class="sub">As assinaturas abrem em breve.</p>';
    return `<div class="planos">${ativos.map((p) => `<div class="plano">
      <span class="plano-nome">${esc(p.nome)}</span><b class="plano-preco">${real(p.preco_centavos)}</b>
      <small>${p.dias} dias de acesso${p.dias >= 28 ? ` · ${real(Math.round(p.preco_centavos / (p.dias / 30)))} por mês` : ''}</small>
      ${botao ? botao(p) : ''}</div>`).join('')}</div>`;
  }

  async function telaEntrada(modo = 'entrar', aviso = '') {
    document.body.classList.add('na-entrada');
    $('.app').hidden = true;
    const el = $('#entrada');
    el.hidden = false;
    let planos = [];
    try { planos = await q(sb.from('planos').select('*').order('ordem')); } catch { /* sem conexão */ }
    await carregarResumo();
    const r = E.resumo;
    const formularios = {
      entrar: `<form id="form-entrar" class="form-entrada" novalidate>
        <label>E-mail<input name="email" type="email" autocomplete="email" required></label>
        <label>Senha<input name="senha" type="password" autocomplete="current-password" required></label>
        <button class="btn prim largo">Entrar</button>
        <button type="button" class="link" data-modo="esqueci">Esqueci a senha</button></form>`,
      criar: `<form id="form-criar" class="form-entrada" novalidate>
        <label>Nome<input name="nome" autocomplete="name" maxlength="80" required></label>
        <label>WhatsApp (com DDD)<input name="telefone" type="tel" autocomplete="tel" placeholder="(31) 99999-0000" required></label>
        <label>E-mail<input name="email" type="email" autocomplete="email" required></label>
        <label>Senha (mínimo 8 caracteres)<input name="senha" type="password" autocomplete="new-password" minlength="8" required></label>
        <label class="check"><input name="aceite" type="checkbox" required> Uso os dados só para análise esportiva e não repasso a base a terceiros.</label>
        <button class="btn prim largo">Criar conta</button></form>`,
      esqueci: `<form id="form-esqueci" class="form-entrada" novalidate>
        <p class="sub">Informe o e-mail da conta. Enviamos um link para você criar uma senha nova.</p>${NESTE_PC ? AVISO_PC : ''}
        <label>E-mail<input name="email" type="email" autocomplete="email" required></label>
        <button class="btn prim largo">Enviar link</button>
        <button type="button" class="link" data-modo="entrar">Voltar</button></form>`,
      'nova-senha': `<form id="form-nova-senha" class="form-entrada" novalidate>
        <p class="sub">Escolha a sua nova senha.</p>
        <label>Nova senha (mínimo 8 caracteres)<input name="senha" type="password" autocomplete="new-password" minlength="8" required></label>
        <button class="btn prim largo">Salvar senha</button></form>`,
    };
    el.innerHTML = `<div class="entrada-grade">
      <section class="entrada-texto">
        <div class="marca">${marcaSvg('entrada-grad')}<div><b>Scout <span>Nemo</span></b><small>Scouting de atletas</small></div></div>
        <h1>Scouting de atletas com base em dados reais.</h1>
        <p>Minutos, gols e desempenho de cada atleta, jogo a jogo, da base ao profissional, no masculino e no feminino. Tudo tirado das súmulas das competições da CBF e das federações estaduais.</p>
        ${r.atletas ? `<div class="entrada-numeros"><div><b>${num(r.atletas)}</b><span>atletas</span></div><div><b>${num(r.jogos)}</b><span>jogos com escalação</span></div><div><b>${num(r.competicoes)}</b><span>competições</span></div></div>
          <p class="entrada-atualizada">Base atualizada em ${dataBR(r.publicado_em)}.</p>` : ''}
        <h2>Planos</h2>${cartoesPlanos(planos)}
        <h2>Como funciona</h2>
        <ol class="entrada-passos">
          <li><span><b>Crie a sua conta</b> com nome, WhatsApp e e-mail.</span></li>
          <li><span><b>Escolha o plano</b> e pague por Pix.</span></li>
          <li><span><b>Envie o comprovante</b> pelo WhatsApp. O acesso é liberado assim que o pagamento é conferido.</span></li>
        </ol>
        ${r.whatsapp ? `<a class="btn entrada-whats" href="${esc(linkWhatsApp(r.whatsapp, 'Olá! Vim pelo site do Scout Nemo e quero saber mais sobre a assinatura.'))}" target="_blank" rel="noopener">${ICONE_WHATS}Fale conosco no WhatsApp</a>` : ''}
      </section>
      <section class="entrada-cartao cartao">
        ${modo === 'entrar' || modo === 'criar' ? `<div class="abas"><button type="button" class="${modo === 'entrar' ? 'ativa' : ''}" data-modo="entrar">Entrar</button><button type="button" class="${modo === 'criar' ? 'ativa' : ''}" data-modo="criar">Criar conta</button></div>` : `<h2>${modo === 'esqueci' ? 'Esqueci a senha' : 'Nova senha'}</h2>`}
        <p class="aviso-entrada" ${aviso ? '' : 'hidden'}>${esc(aviso)}</p>
        <p class="erro" id="erro-entrada" hidden></p>
        ${formularios[modo]}
      </section></div>`;
  }

  function jaEntrou() {
    try { localStorage.setItem('scout-ja-entrou', '1'); } catch { /* navegador sem armazenamento */ }
  }
  jaEntrou.antes = () => { try { return localStorage.getItem('scout-ja-entrou') === '1'; } catch { return false; } };

  function erroEntrada(texto) {
    const el = $('#erro-entrada');
    if (!el) return;
    el.textContent = texto;
    el.hidden = !texto;
  }

  // ---------------- Dentro do app ----------------

  function mostrarApp() {
    document.body.classList.remove('na-entrada');
    $('#entrada').hidden = true;
    $('.app').hidden = false;
  }

  function carregando(texto) {
    $('#conteudo').innerHTML = `<div class="cartao vazio carregando-base"><span class="giro" aria-hidden="true"></span><b>${esc(texto)}</b></div>`;
  }

  // Sem a base aberta (sem acesso, ou base ainda não publicada) o menu mostra só a conta.
  function ajustarMenu() {
    document.body.classList.toggle('sem-base', !E.baseAberta);
    $$('[data-so-admin]').forEach((b) => { b.hidden = !E.admin; });
    mostrarContadorAdmin();
    faixaVencimento();
  }

  async function entrarNoApp() {
    mostrarApp();
    carregando('Abrindo sua conta…');
    if (!TESTE_LOCAL) await carregarConta();
    const S = E.app.S;
    if (temAcesso()) {
      let aberta = false;
      try { aberta = await abrirBase(carregando); } catch (e) { E.erroBase = e.message; }
      S.view = aberta ? 'buscar' : 'assinatura';
      if (!aberta && !E.erroBase) E.erroBase = 'A base ainda não foi publicada. Assim que for, ela aparece aqui.';
    } else {
      await cacheApagar();
      S.view = 'assinatura';
    }
    if (!E.baseAberta) await carregarResumo();
    ajustarMenu();
    await E.app.iniciarApp();
    vigiar();
  }

  // Acesso que vence com o site aberto, ou pedido aprovado enquanto a pessoa espera.
  let relogio = null;
  function vigiar() {
    clearInterval(relogio);
    if (TESTE_LOCAL) return;
    relogio = setInterval(async () => {
      try {
        const antes = temAcesso();
        const foto = JSON.stringify([E.assinante, E.pedidos]);
        await carregarConta();
        mostrarContadorAdmin();
        faixaVencimento();
        if (antes !== temAcesso()) {
          if (!temAcesso()) await cacheApagar();
          location.reload();
        } else if (E.app.S.view === 'assinatura' && foto !== JSON.stringify([E.assinante, E.pedidos])) telaAssinatura();
      } catch { /* sem conexão agora: tenta de novo depois */ }
    }, 60000);
  }

  // ---------------- Minha assinatura ----------------

  function blocoPedido(p) {
    const aj = E.ajustes || {};
    const email = E.usuario?.email || '';
    const mensagem = `Olá! Fiz o Pix da assinatura do Scout Nemo.\nPedido: ${p.codigo}\nPlano: ${p.plano_nome} (${real(p.valor_centavos)})\nConta: ${email}\nSegue o comprovante.`;
    const whats = linkWhatsApp(aj.whatsapp, mensagem);
    if (p.status === 'em_conferencia') {
      return `<section class="cartao pedido-aberto"><div class="topo-pedido"><div><p class="olho">Pedido ${esc(p.codigo)}</p><h2>${esc(p.plano_nome)} · ${real(p.valor_centavos)}</h2></div>${selo(p.status)}</div>
        <p>Recebemos o seu aviso de pagamento em ${dataHora(p.enviado_em)}. Assim que o Pix for conferido, o acesso é liberado e esta página se atualiza sozinha.</p>
        ${whats ? `<p class="sub">Ainda não mandou o comprovante? <a href="${esc(whats)}" target="_blank" rel="noopener">Enviar pelo WhatsApp</a>.</p>` : ''}</section>`;
    }
    const pronto = aj.chave_pix && aj.recebedor && aj.cidade;
    const codigo = pronto ? codigoPix({ chave: aj.chave_pix, recebedor: aj.recebedor, cidade: aj.cidade, centavos: p.valor_centavos, txid: p.codigo }) : '';
    return `<section class="cartao pedido-aberto"><div class="topo-pedido"><div><p class="olho">Pedido ${esc(p.codigo)}</p><h2>${esc(p.plano_nome)} · ${real(p.valor_centavos)}</h2></div>${selo(p.status)}</div>
      ${pronto ? `<div class="pix">
        <div class="pix-qr">${qrSvg(codigo)}</div>
        <ol class="pix-passos">
          <li><b>Pague ${real(p.valor_centavos)} por Pix.</b> Leia o QR Code no app do banco ou use o Pix copia e cola:
            <div class="copia-cola"><input readonly value="${esc(codigo)}" aria-label="Pix copia e cola"><button type="button" class="btn" data-copiar-pix="${esc(codigo)}">Copiar</button></div>
            <small>Recebedor: ${esc(aj.recebedor)} · chave ${esc(aj.chave_pix)}</small></li>
          <li><b>Envie o comprovante${whats ? ' pelo WhatsApp' : ''}.</b>
            ${whats ? `<a class="btn prim" href="${esc(whats)}" target="_blank" rel="noopener" data-ja-paguei="${p.id}">Enviar comprovante pelo WhatsApp</a>` : ''}
            <details class="ja-enviei"><summary>Já mandei o comprovante por outro meio</summary>
              <form id="form-ja-paguei" data-pedido="${p.id}" class="linha-form">
                <label>Identificador do Pix (opcional)<input name="identificador" placeholder="E0000000020261218..." maxlength="64"></label>
                <button class="btn">Avisar que paguei</button></form></details></li>
          <li><span><b>Aguarde a conferência.</b> O acesso de ${p.dias} dias é liberado assim que o pagamento for confirmado.</span></li>
        </ol></div>`
        : '<p class="sub">Os dados do Pix ainda não foram configurados. Tente de novo mais tarde.</p>'}
      <div class="linha-botoes"><button type="button" class="btn perigo" data-cancelar-pedido="${p.id}">Cancelar pedido</button></div></section>`;
  }

  function telaAssinatura() {
    faixaVencimento();
    const a = E.assinante || {};
    const ok = temAcesso();
    const aberto = pedidoAberto();
    const resto = a.acesso_ate ? diasAte(a.acesso_ate) : null;
    const situacao = E.admin ? ['adulto', 'Administração', 'Você tem acesso a tudo, sem prazo.']
      : ok ? ['adulto', `Acesso liberado até ${dataHora(a.acesso_ate)}`, `${resto} ${resto === 1 ? 'dia restante' : 'dias restantes'}. Você pode renovar a qualquer momento: o tempo novo soma ao que falta.`]
      : a.acesso_ate ? ['acompanhar', 'Seu acesso venceu', `Venceu em ${dataHora(a.acesso_ate)}. Escolha um plano para voltar.`]
      : ['neutra', 'Sem assinatura ativa', 'Escolha um plano abaixo para liberar a base de atletas.'];
    $('#conteudo').innerHTML = `
      <div class="topo"><div><p class="olho">Sua conta</p><h1>Minha assinatura</h1>
        <p class="sub">${esc(E.usuario?.email || '')}</p></div></div>
      ${E.erroBase && ok ? `<div class="faixa neutra"><b>Base indisponível</b>${esc(E.erroBase)}</div>` : ''}
      <div class="faixa ${situacao[0]}"><b>${situacao[1]}</b>${situacao[2]}</div>
      ${aberto ? blocoPedido(aberto) : E.admin ? '' : `<section class="cartao"><h2>${ok ? 'Renovar' : 'Planos'}</h2>
        ${cartoesPlanos(E.planos, (p) => `<button type="button" class="btn prim" data-assinar="${esc(p.id)}">Assinar</button>`)}</section>`}
      <section class="adm-formularios">
        <form class="cartao" id="form-perfil"><h2>Seus dados</h2>
          <div class="campos"><label>Nome<input name="nome" maxlength="80" value="${esc(a.nome || '')}"></label>
          <label>WhatsApp<input name="telefone" type="tel" value="${esc(a.telefone || '')}"></label></div>
          <div class="linha-botoes"><button class="btn">Salvar</button><button type="button" class="btn" data-sair>Sair da conta</button></div></form>
        <div class="cartao"><h2>Histórico de pedidos</h2>${E.pedidos.length ? `<div class="tabela-caixa sem-borda"><table class="mini">
          <thead><tr><th>Data</th><th>Plano</th><th class="dir">Valor</th><th>Situação</th></tr></thead>
          <tbody>${E.pedidos.map((p) => `<tr><td>${dataBR(p.criado_em)}<small>${esc(p.codigo)}</small></td><td>${esc(p.plano_nome)}</td><td class="dir">${real(p.valor_centavos)}</td>
            <td>${selo(p.status)}${p.status === 'aprovado' && p.acesso_ate ? `<small>acesso até ${dataBR(p.acesso_ate)}</small>` : ''}${p.motivo ? `<small>${esc(p.motivo)}</small>` : ''}</td></tr>`).join('')}</tbody></table></div>`
          : '<p class="sub">Nenhum pedido ainda.</p>'}</div>
      </section>`;
  }

  // ---------------- Administração ----------------

  const ADM = { pedidos: [], assinantes: [], busca: '' };

  function filtrarAssinantes() {
    const termo = String(ADM.busca || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
    const linhas = $$('tr[data-busca]');
    let vistas = 0;
    for (const tr of linhas) { tr.hidden = Boolean(termo) && !tr.dataset.busca.includes(termo); if (!tr.hidden) vistas++; }
    const total = $('#busca-assinantes-total');
    if (total) { total.hidden = !termo; total.textContent = vistas ? `${vistas} de ${linhas.length} contas.` : 'Nenhuma conta encontrada com essa busca.'; }
  }

  async function telaAdmin() {
    if (!E.admin) { E.app.S.view = 'assinatura'; return telaAssinatura(); }
    carregando('Carregando pedidos e assinantes…');
    try {
      const [pedidos, assinantes, planos, ajustes, pubs] = TESTE_LOCAL ? [ADM.demo.pedidos, ADM.demo.assinantes, E.planos, E.ajustes, ADM.demo.pubs] : await Promise.all([
        q(sb.from('pedidos').select('*').order('criado_em', { ascending: false }).limit(300)),
        q(sb.from('assinantes').select('*').order('criado_em', { ascending: false })),
        q(sb.from('planos').select('*').order('ordem')),
        q(sb.from('ajustes').select('*').eq('id', 1).maybeSingle()),
        q(sb.from('publicacoes').select('*').order('publicado_em', { ascending: false }).limit(5)),
      ]);
      Object.assign(ADM, { pedidos, assinantes, pubs });
      E.planos = planos; E.ajustes = ajustes;
    } catch (e) {
      $('#conteudo').innerHTML = `<div class="cartao vazio">${esc(e.message)}</div>`;
      return;
    }
    if (E.app.S.view !== 'admin') return;
    const porId = new Map(ADM.assinantes.map((a) => [a.user_id, a]));
    const quem = (uid) => { const a = porId.get(uid) || {}; return `<b>${esc(a.nome || a.email || 'Conta removida')}</b><small>${esc(a.email || '')}${a.telefone ? ' · ' + esc(a.telefone) : ''}</small>`; };
    const abertos = ADM.pedidos.filter((p) => p.status === 'em_conferencia' || p.status === 'aguardando_pagamento')
      .sort((x, y) => (x.status === 'em_conferencia' ? 0 : 1) - (y.status === 'em_conferencia' ? 0 : 1) || x.criado_em.localeCompare(y.criado_em));
    const decididos = ADM.pedidos.filter((p) => !abertos.includes(p)).slice(0, 30);
    const agora = new Date();
    E.abertos = abertos.length;
    E.paraConferir = abertos.filter((p) => p.status === 'em_conferencia').length;
    mostrarContadorAdmin();
    // Vencimentos: quem vence nos próximos 7 dias e quem venceu nos últimos 7, para lembrar de renovar.
    const SEMANA = 7 * 86400000;
    const vencendo = ADM.assinantes.filter((a) => a.acesso_ate && Math.abs(new Date(a.acesso_ate) - agora) <= SEMANA)
      .sort((x, y) => x.acesso_ate.localeCompare(y.acesso_ate));
    const endereco = location.origin + location.pathname;
    const lembrete = (a) => {
      const venceu = new Date(a.acesso_ate) <= agora;
      const primeiro = String(a.nome || '').trim().split(/\s+/)[0];
      return `Olá${primeiro ? ', ' + primeiro : ''}! Aqui é do Scout Nemo. Seu acesso ${venceu ? 'venceu' : 'vence'} em ${dataBR(a.acesso_ate)}. Para renovar, é só entrar em ${endereco}, abrir "Minha assinatura" e escolher o plano: os dias novos somam ao que ainda falta. Qualquer dúvida, estou à disposição.`;
    };
    const prazoTexto = (iso) => {
      const h = (new Date(iso) - agora) / 3600000;
      if (h <= 0) { const d = Math.floor(-h / 24); return d < 1 ? 'venceu hoje' : `venceu há ${d} ${d === 1 ? 'dia' : 'dias'}`; }
      const d = Math.floor(h / 24);
      return d < 1 ? 'vence em menos de 24 horas' : `vence em ${d} ${d === 1 ? 'dia' : 'dias'}`;
    };
    const semAcento = (v) => String(v || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    const chaveBusca = (a) => semAcento(`${a.nome || ''} ${a.email || ''} ${a.telefone || ''} ${String(a.telefone || '').replace(/\D/g, '')}`);
    const ativos = ADM.assinantes.filter((a) => a.acesso_ate && new Date(a.acesso_ate) > agora).length;
    const aj = E.ajustes || {};
    const pub = ADM.pubs[0];
    $('#conteudo').innerHTML = `
      <div class="topo"><div><p class="olho">Administração</p><h1>Assinantes e pagamentos</h1>
        <p class="sub">Confira o Pix no extrato do banco antes de aprovar. Aprovar soma os dias do plano ao acesso que a pessoa ainda tem.</p></div></div>
      <section class="grade-4">
        <div class="cartao"><div class="meta-rot">Para conferir</div><div class="meta-num">${abertos.filter((p) => p.status === 'em_conferencia').length}</div></div>
        <div class="cartao"><div class="meta-rot">Aguardando Pix</div><div class="meta-num">${abertos.filter((p) => p.status === 'aguardando_pagamento').length}</div></div>
        <div class="cartao"><div class="meta-rot">Assinantes em dia</div><div class="meta-num">${ativos}</div></div>
        <div class="cartao"><div class="meta-rot">Contas criadas</div><div class="meta-num">${ADM.assinantes.length}</div></div>
      </section>
      <section class="cartao"><h2>Pedidos em aberto</h2>${abertos.length ? `<div class="pedidos-adm">${abertos.map((p) => `<div class="pedido-adm">
          <div class="pedido-quem">${quem(p.user_id)}</div>
          <div><b>${esc(p.plano_nome)} · ${real(p.valor_centavos)}</b><small>${esc(p.codigo)} · ${dataHora(p.criado_em)}</small>${p.identificador_pix ? `<small>Pix: ${esc(p.identificador_pix)}</small>` : ''}</div>
          <div>${selo(p.status)}${p.enviado_em ? `<small>avisou em ${dataHora(p.enviado_em)}</small>` : ''}</div>
          <div class="linha-botoes fim"><button type="button" class="btn prim" data-aprovar="${p.id}">Aprovar ${p.dias} dias</button><button type="button" class="btn perigo" data-recusar="${p.id}">Recusar</button></div>
        </div>`).join('')}</div>`
        : '<p class="sub">Nenhum pedido esperando.</p>'}</section>
      <section class="cartao"><h2>Vencimentos</h2>
        <p class="sub">Quem vence nos próximos 7 dias e quem venceu nos últimos 7. O botão abre o WhatsApp com uma mensagem pronta para renovar.</p>
        ${vencendo.length ? `<div class="vencimentos">${vencendo.map((a) => {
          const link = linkWhatsApp(a.telefone, lembrete(a));
          const venceu = new Date(a.acesso_ate) <= agora;
          return `<div class="vencimento">
            <div class="pedido-quem">${quem(a.user_id)}</div>
            <div>${venceu ? '<span class="selo neutro">Vencido</span>' : '<span class="selo responsavel">Vence logo</span>'}<small>${prazoTexto(a.acesso_ate)} · ${dataHora(a.acesso_ate)}</small></div>
            <div class="linha-botoes fim">${link ? `<a class="btn whats" href="${esc(link)}" target="_blank" rel="noopener">${ICONE_WHATS}Lembrar no WhatsApp</a>` : '<small>Sem WhatsApp cadastrado</small>'}</div>
          </div>`;
        }).join('')}</div>` : '<p class="sub">Ninguém vence nos próximos 7 dias.</p>'}</section>
      <section class="cartao"><div class="titulo-busca"><h2>Assinantes</h2>${ADM.assinantes.length ? `<label class="busca-assinantes"><span class="sr">Buscar assinante</span><input type="search" id="busca-assinantes" placeholder="Nome, e-mail ou WhatsApp" value="${esc(ADM.busca || '')}" autocomplete="off"></label>` : ''}</div>
        <p class="sub" id="busca-assinantes-total" hidden></p>
        ${ADM.assinantes.length ? `<div class="tabela-caixa sem-borda"><table class="mini">
        <thead><tr><th>Pessoa</th><th>Conta criada</th><th>Acesso até</th><th class="dir">Ajustar prazo</th></tr></thead>
        <tbody>${ADM.assinantes.map((a) => {
          const em = a.acesso_ate && new Date(a.acesso_ate) > agora;
          return `<tr data-busca="${esc(chaveBusca(a))}"><td>${quem(a.user_id)}</td><td>${dataBR(a.criado_em)}</td>
            <td>${a.acesso_ate ? `${em ? '<span class="selo adulto">Em dia</span>' : '<span class="selo neutro">Vencido</span>'}<small>${dataHora(a.acesso_ate)}</small>` : '<span class="selo neutro">Sem acesso</span>'}</td>
            <td class="dir"><form class="linha-form fim" data-prazo="${a.user_id}"><input type="date" name="ate" value="${a.acesso_ate ? a.acesso_ate.slice(0, 10) : ''}" aria-label="Acesso até"><button class="btn">Salvar</button>${em ? `<button type="button" class="btn perigo" data-bloquear="${a.user_id}">Bloquear</button>` : ''}</form></td></tr>`;
        }).join('')}</tbody></table></div>` : '<p class="sub">Nenhuma conta criada ainda.</p>'}</section>
      <section class="adm-formularios">
        <form class="cartao" id="form-planos"><h2>Planos e preços</h2>
          <p class="sub">Só aparecem para venda os planos marcados como ativos e com preço.</p>
          ${E.planos.map((p) => `<div class="linha-plano" data-plano="${esc(p.id)}">
            <label>Nome<input name="nome" value="${esc(p.nome)}" maxlength="40"></label>
            <label>Dias<input value="${p.dias}" disabled></label>
            <label>Preço (R$)<input name="preco" inputmode="decimal" value="${p.preco_centavos ? (p.preco_centavos / 100).toFixed(2).replace('.', ',') : ''}" placeholder="0,00"></label>
            <label class="check"><input type="checkbox" name="ativo" ${p.ativo ? 'checked' : ''}> À venda</label></div>`).join('')}
          <div class="linha-botoes"><button class="btn prim">Salvar planos</button></div></form>
        <form class="cartao" id="form-pix"><h2>Dados do Pix e do WhatsApp</h2>
          <div class="campos">
            <label>Chave Pix<input name="chave_pix" value="${esc(aj.chave_pix || '')}" placeholder="CPF, CNPJ, e-mail, +55 celular ou chave aleatória"></label>
            <label>Nome do recebedor (como no banco)<input name="recebedor" value="${esc(aj.recebedor || '')}" maxlength="25"></label>
            <label>Cidade do recebedor<input name="cidade" value="${esc(aj.cidade || '')}" maxlength="15"></label>
            <label>WhatsApp para comprovantes (com DDD)<input name="whatsapp" type="tel" value="${esc(aj.whatsapp || '')}"></label>
          </div>
          <p class="sub">Chave de celular: escreva com +55 e DDD (ex.: +5531999990000). O QR Code do Pix é gerado com o valor de cada plano e o código do pedido.</p>
          <div class="linha-botoes"><button class="btn prim">Salvar</button></div></form>
      </section>
      <section class="cartao"><h2>Base publicada</h2>${pub ? `<p>Última publicação em <b>${dataHora(pub.publicado_em)}</b>: ${num(pub.totais.atletas)} atletas, ${num(pub.totais.jogos)} jogos e ${num(pub.totais.competicoes)} competições (${(pub.tamanho / 1e6).toFixed(1).replace('.', ',')} MB para baixar).</p>`
        : '<p class="sub">Nenhuma publicação ainda.</p>'}
        <p class="sub">Para publicar dados novos, use o botão "Publicar no site" na Base de dados do Scout Nemo, no computador.</p></section>
      <section class="cartao"><h2>Pedidos decididos</h2>${decididos.length ? `<div class="tabela-caixa sem-borda"><table class="mini">
        <thead><tr><th>Pessoa</th><th>Pedido</th><th class="dir">Valor</th><th>Situação</th></tr></thead>
        <tbody>${decididos.map((p) => `<tr><td>${quem(p.user_id)}</td><td>${esc(p.plano_nome)}<small>${esc(p.codigo)} · ${dataHora(p.criado_em)}</small></td><td class="dir">${real(p.valor_centavos)}</td>
          <td>${selo(p.status)}<small>${p.revisado_em ? dataHora(p.revisado_em) : ''}${p.motivo ? ' · ' + esc(p.motivo) : ''}</small></td></tr>`).join('')}</tbody></table></div>` : '<p class="sub">Nenhum ainda.</p>'}</section>`;
    filtrarAssinantes();
  }

  // ---------------- Eventos ----------------

  function configurarEventos() {
    document.addEventListener('click', async (ev) => {
      const t = ev.target;
      if (TESTE_LOCAL && t.closest('[data-ja-paguei], [data-assinar], [data-cancelar-pedido], [data-aprovar], [data-recusar], [data-bloquear]')) {
        ev.preventDefault();
        E.app?.avisar('Demonstração: neste modo nada é gravado nem enviado.');
        return;
      }
      const fecharFaixa = t.closest('[data-fechar-faixa]');
      if (fecharFaixa) {
        try { sessionStorage.setItem('scout-faixa-vencimento', fecharFaixa.dataset.fecharFaixa); } catch { /* sem armazenamento */ }
        faixaVencimento();
        return;
      }
      try {
        const modo = t.closest('[data-modo]');
        if (modo) { await telaEntrada(modo.dataset.modo); return; }
        const copiar = t.closest('[data-copiar-pix]');
        if (copiar) {
          await navigator.clipboard.writeText(copiar.dataset.copiarPix).catch(() => {
            const campoPix = copiar.previousElementSibling; campoPix.select(); document.execCommand('copy');
          });
          E.app.avisar('Código Pix copiado.');
          return;
        }
        const paguei = t.closest('[data-ja-paguei]');
        if (paguei) {
          // O link do WhatsApp abre normalmente; o pedido vai para a conferência ao mesmo tempo.
          q(sb.rpc('informar_pagamento', { p_pedido: paguei.dataset.jaPaguei, p_identificador: null }))
            .then(async () => { await carregarConta(); if (E.app.S.view === 'assinatura') telaAssinatura(); })
            .catch((e) => E.app.avisar(e.message));
          return;
        }
        const assinar = t.closest('[data-assinar]');
        if (assinar) {
          assinar.disabled = true;
          await q(sb.rpc('criar_pedido', { p_plano: assinar.dataset.assinar }));
          await carregarConta();
          telaAssinatura();
          $('.pedido-aberto')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
          return;
        }
        const cancelar = t.closest('[data-cancelar-pedido]');
        if (cancelar) {
          if (!confirm('Cancelar este pedido? Se você já pagou, não cancele: mande o comprovante.')) return;
          await q(sb.rpc('cancelar_pedido', { p_pedido: cancelar.dataset.cancelarPedido }));
          await carregarConta();
          telaAssinatura();
          return;
        }
        const aprovar = t.closest('[data-aprovar]');
        if (aprovar) {
          const p = ADM.pedidos.find((x) => x.id === aprovar.dataset.aprovar);
          const a = ADM.assinantes.find((x) => x.user_id === p.user_id) || {};
          if (!confirm(`Aprovar o pedido ${p.codigo}?\n\n${a.nome || a.email}: ${p.plano_nome}, ${real(p.valor_centavos)}.\nO acesso ganha ${p.dias} dias.\n\nConfirme antes que o Pix entrou na sua conta.`)) return;
          aprovar.disabled = true;
          const r = await q(sb.rpc('aprovar_pedido', { p_pedido: p.id }));
          E.app.avisar(`Aprovado. Acesso até ${dataBR(r.acesso_ate)}.`);
          await telaAdmin();
          return;
        }
        const recusar = t.closest('[data-recusar]');
        if (recusar) {
          const motivo = prompt('Motivo da recusa (a pessoa vê este texto):', 'Pagamento não encontrado no extrato.');
          if (motivo === null) return;
          await q(sb.rpc('recusar_pedido', { p_pedido: recusar.dataset.recusar, p_motivo: motivo }));
          E.app.avisar('Pedido recusado.');
          await telaAdmin();
          return;
        }
        const bloquear = t.closest('[data-bloquear]');
        if (bloquear) {
          if (!confirm('Bloquear o acesso desta pessoa agora? O prazo restante é perdido.')) return;
          await q(sb.rpc('definir_acesso', { p_usuario: bloquear.dataset.bloquear, p_ate: new Date(Date.now() - 60000).toISOString() }));
          E.app.avisar('Acesso bloqueado.');
          await telaAdmin();
        }
      } catch (e) {
        if (E.app) E.app.avisar(e.message); else erroEntrada(e.message);
        $$('[data-assinar], [data-aprovar]').forEach((b) => { b.disabled = false; });
      }
    });

    document.addEventListener('input', (ev) => {
      if (ev.target.id === 'busca-assinantes') { ADM.busca = ev.target.value; filtrarAssinantes(); }
    });

    document.addEventListener('submit', async (ev) => {
      const f = ev.target;
      if (TESTE_LOCAL && (['form-perfil', 'form-ja-paguei', 'form-planos', 'form-pix'].includes(f.id) || f.dataset.prazo)) {
        ev.preventDefault(); ev.stopPropagation();
        E.app?.avisar('Demonstração: neste modo nada é gravado nem enviado.');
        return;
      }
      const botao = f.querySelector('button:not([type="button"])');
      const dados = Object.fromEntries(new FormData(f).entries());
      try {
        if (f.id === 'form-entrar') {
          ev.preventDefault(); erroEntrada('');
          if (!dados.email.trim() || !dados.senha) throw new Error('Informe o e-mail e a senha.');
          if (!emailValido(dados.email)) throw new Error('E-mail inválido. Confira se digitou certo.');
          botao.disabled = true;
          const r = await q(sb.auth.signInWithPassword({ email: dados.email.trim(), password: dados.senha }));
          E.usuario = r.user;
          jaEntrou();
          await entrarNoApp();
        } else if (f.id === 'form-criar') {
          ev.preventDefault(); erroEntrada('');
          if (!dados.nome.trim() || !dados.email.trim()) throw new Error('Preencha nome e e-mail.');
          if (!emailValido(dados.email)) throw new Error('E-mail inválido. Confira se digitou certo.');
          if (String(dados.telefone).replace(/\D/g, '').length < 10) throw new Error('Informe o WhatsApp com DDD.');
          if ((dados.senha || '').length < 8) throw new Error('A senha precisa ter pelo menos 8 caracteres.');
          if (!dados.aceite) throw new Error('Confirme que vai usar os dados só para análise esportiva.');
          botao.disabled = true;
          const r = await q(sb.auth.signUp({
            email: dados.email.trim(), password: dados.senha,
            options: { data: { nome: dados.nome.trim(), telefone: dados.telefone }, emailRedirectTo: location.origin + location.pathname },
          }));
          jaEntrou();
          if (r.session) { E.usuario = r.user; await entrarNoApp(); } else await telaEntrada('entrar', 'Conta criada. Enviamos um link de confirmação para o seu e-mail: clique nele e depois entre aqui.' + (NESTE_PC ? ' Abra o e-mail neste computador.' : ''));
        } else if (f.id === 'form-esqueci') {
          ev.preventDefault(); erroEntrada('');
          if (!dados.email.trim()) throw new Error('Informe o e-mail da conta.');
          if (!emailValido(dados.email)) throw new Error('E-mail inválido. Confira se digitou certo.');
          botao.disabled = true;
          await q(sb.auth.resetPasswordForEmail(dados.email.trim(), { redirectTo: location.origin + location.pathname }));
          await telaEntrada('entrar', 'Se existir uma conta com este e-mail, o link para criar uma senha nova chega em alguns minutos.' + (NESTE_PC ? ' Abra o e-mail neste computador: no celular o link do teste não abre.' : ''));
        } else if (f.id === 'form-nova-senha') {
          ev.preventDefault(); erroEntrada('');
          if ((dados.senha || '').length < 8) throw new Error('A senha precisa ter pelo menos 8 caracteres.');
          botao.disabled = true;
          const r = await q(sb.auth.updateUser({ password: dados.senha }));
          E.usuario = r.user;
          await entrarNoApp();
        } else if (f.id === 'form-perfil') {
          ev.preventDefault();
          E.assinante = await q(sb.rpc('atualizar_perfil', { p_nome: dados.nome, p_telefone: dados.telefone }));
          E.app.avisar('Dados salvos.');
        } else if (f.id === 'form-ja-paguei') {
          ev.preventDefault(); botao.disabled = true;
          await q(sb.rpc('informar_pagamento', { p_pedido: f.dataset.pedido, p_identificador: dados.identificador || null }));
          await carregarConta();
          telaAssinatura();
          E.app.avisar('Aviso enviado. Agora é só aguardar a conferência.');
        } else if (f.dataset.prazo) {
          ev.preventDefault();
          if (!dados.ate) throw new Error('Escolha a data.');
          await q(sb.rpc('definir_acesso', { p_usuario: f.dataset.prazo, p_ate: new Date(`${dados.ate}T23:59:59`).toISOString() }));
          E.app.avisar('Prazo salvo.');
          await telaAdmin();
        } else if (f.id === 'form-planos') {
          ev.preventDefault(); botao.disabled = true;
          for (const linha of $$('[data-plano]', f)) {
            const preco = Math.round(Number(String($('[name="preco"]', linha).value || '0').replace(/\./g, '').replace(',', '.')) * 100);
            if (!Number.isFinite(preco) || preco < 0) throw new Error('Preço inválido. Use, por exemplo, 49,90.');
            const ativo = $('[name="ativo"]', linha).checked;
            if (ativo && !preco) throw new Error('Um plano à venda precisa de preço.');
            await q(sb.from('planos').update({ nome: $('[name="nome"]', linha).value.trim() || linha.dataset.plano, preco_centavos: preco, ativo }).eq('id', linha.dataset.plano));
          }
          E.app.avisar('Planos salvos.');
          await telaAdmin();
        } else if (f.id === 'form-pix') {
          ev.preventDefault(); botao.disabled = true;
          await q(sb.from('ajustes').update({
            chave_pix: dados.chave_pix.trim(), recebedor: dados.recebedor.trim(), cidade: dados.cidade.trim(),
            whatsapp: dados.whatsapp.trim(), atualizado_em: new Date().toISOString(),
          }).eq('id', 1));
          E.app.avisar('Dados do Pix salvos.');
          await telaAdmin();
        }
      } catch (e) {
        if (botao) botao.disabled = false;
        if ($('#erro-entrada') && !$('#entrada').hidden) erroEntrada(e.message); else E.app?.avisar(e.message);
      }
    }, true);
  }

  // ---------------- Ligação com o app (public/app.js) ----------------

  window.SITE = {
    telas: { assinatura: telaAssinatura, admin: telaAdmin },
    async api(metodo, url) {
      if (!E.baseAberta) {
        if (url === '/api/estado') {
          const r = E.resumo || {};
          return { hoje: hojeLocal(), config: {}, catalogo: [], comps: [], ufs: [], eu: eu(),
            totais: { atletas: r.atletas || 0, jogos: r.jogos || 0, clubes: r.clubes || 0 },
            coleta: { rodando: false, fila: [], mensagens: [] } };
        }
        throw new Error('A base abre para assinantes com acesso em dia.');
      }
      const dados = await chamarWorker({ metodo, url });
      if (url === '/api/estado') dados.eu = eu();
      return dados;
    },
    async sair() {
      await cacheApagar();
      if (!TESTE_LOCAL) await sb.auth.signOut();
      location.reload();
    },
    conectarApp(app) {
      E.app = app;
      iniciar().catch((e) => { $('#conteudo').innerHTML = `<div class="cartao vazio">${esc(traduzirErro(e.message))}</div>`; });
    },
  };

  async function iniciar() {
    configurarEventos();
    if (TESTE_LOCAL) {
      E.usuario = { id: 'teste', email: 'teste@local' };
      E.assinante = { nome: 'Teste local', acesso_ate: new Date(Date.now() + 86400000).toISOString() };
      // Demonstração só neste computador, com dados de exemplo (nada vai ao Supabase):
      //   ?base-local&pedido-teste  assinante com um pedido de Pix aberto
      //   ?base-local&demo          assinante vendo os planos
      //   ?base-local&demo=admin    tela de Administração
      const busca = new URLSearchParams(location.search);
      const agora = Date.now(), dia = 86400000, quando = (d) => new Date(agora + d * dia).toISOString();
      E.ajustes = { chave_pix: '123e4567-e12b-12d1-a456-426655440000', recebedor: 'Fulano de Tal', cidade: 'Brasilia', whatsapp: '31999990000' };
      E.planos = [
        { id: '15-dias', nome: '15 dias', dias: 15, preco_centavos: 2990, ativo: true, ordem: 1 },
        { id: '30-dias', nome: '30 dias', dias: 30, preco_centavos: 4990, ativo: true, ordem: 2 },
        { id: 'anual', nome: 'Anual', dias: 365, preco_centavos: 39900, ativo: true, ordem: 3 },
      ];
      if (busca.has('pedido-teste')) {
        E.pedidos = [{ id: 'teste', codigo: 'SNTESTE00001', plano_nome: '30 dias', dias: 30, valor_centavos: 4990, status: 'aguardando_pagamento', criado_em: quando(0) }];
      }
      if (busca.has('demo')) {
        E.assinante = { nome: 'Assinante de exemplo', telefone: '(31) 90000-0000', acesso_ate: quando(busca.get('demo') === 'vencendo' ? 2.4 : 9) };
        E.pedidos = [{ id: 'd0', codigo: 'SN0A1B2C3D4E', plano_nome: '15 dias', dias: 15, valor_centavos: 2990, status: 'aprovado', criado_em: quando(-6), revisado_em: quando(-6), acesso_ate: quando(9) }];
      }
      if (busca.get('demo') === 'admin') {
        E.admin = true;
        E.assinante = { nome: 'Administração', acesso_ate: null };
        const pessoa = (id, nome, email, tel, criado, ate) => ({ user_id: id, nome, email, telefone: tel, criado_em: quando(criado), acesso_ate: ate === null ? null : quando(ate) });
        const pedido = (id, uid, plano, dias, valor, status, criado, extra = {}) => ({ id, codigo: 'SN' + id.toUpperCase().padEnd(10, '0'), user_id: uid, plano_nome: plano, dias, valor_centavos: valor, status, criado_em: quando(criado), ...extra });
        ADM.demo = {
          assinantes: [
            pessoa('u1', 'Clube Exemplo A (exemplo)', 'contato@exemplo-a.com', '(31) 90000-0001', -1, null),
            pessoa('u2', 'Agente Exemplo B (exemplo)', 'agente@exemplo-b.com', '(11) 90000-0002', -3, null),
            pessoa('u3', 'Analista Exemplo C (exemplo)', 'analista@exemplo-c.com', '(21) 90000-0003', -40, 12),
            pessoa('u4', 'Scout Exemplo D (exemplo)', 'scout@exemplo-d.com', '(51) 90000-0004', -70, -5),
            pessoa('u5', 'Treinador Exemplo E (exemplo)', 'treinador@exemplo-e.com', '(41) 90000-0005', -26, 3),
          ],
          pedidos: [
            pedido('a1', 'u1', '30 dias', 30, 4990, 'em_conferencia', -0.2, { enviado_em: quando(-0.1), identificador_pix: 'E00000000202612181200EXEMPLO' }),
            pedido('a2', 'u2', 'Anual', 365, 39900, 'aguardando_pagamento', -0.05),
            pedido('a3', 'u3', '30 dias', 30, 4990, 'aprovado', -18, { revisado_em: quando(-18) }),
            pedido('a4', 'u4', '15 dias', 15, 2990, 'recusado', -25, { revisado_em: quando(-25), motivo: 'Pagamento não encontrado no extrato.' }),
          ],
          pubs: [{ publicado_em: quando(-1), totais: { atletas: 32339, jogos: 7255, competicoes: 43 }, tamanho: 8.0e6 }],
        };
        contarPedidosAbertos();
      }
      return entrarNoApp();
    }
    sb.auth.onAuthStateChange((evento) => {
      if (evento === 'PASSWORD_RECOVERY') setTimeout(() => telaEntrada('nova-senha'), 0);
    });
    const { data } = await sb.auth.getSession();
    if (location.hash.includes('type=recovery')) return telaEntrada('nova-senha');
    // Quem chega pela primeira vez neste aparelho cai direto em "Criar conta"; quem já tem conta, em "Entrar".
    if (!data.session) return telaEntrada(jaEntrou.antes() ? 'entrar' : 'criar');
    jaEntrou();
    E.usuario = data.session.user;
    return entrarNoApp();
  }
})();
