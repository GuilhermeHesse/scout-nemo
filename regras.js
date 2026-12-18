// Regras de idade, funil e pontuação. Usado pelo servidor e pela tela,
// para que as duas partes sempre apliquem exatamente a mesma regra.
(function (raiz, fabrica) {
  if (typeof module === 'object' && module.exports) module.exports = fabrica();
  else raiz.Regras = fabrica();
})(globalThis, function () {
  'use strict';

  const ETAPAS = [
    { id: 'descoberto', nome: 'Descoberto' },
    { id: 'priorizado', nome: 'Priorizado' },
    { id: 'apurando', nome: 'Apurando empresário' },
    { id: 'abordado', nome: 'Abordado' },
    { id: 'conversando', nome: 'Aceitou conversar' },
    { id: 'assinado', nome: 'Assinado' },
    { id: 'descartado', nome: 'Descartado' },
  ];

  const STATUS_EMPRESARIO = [
    { id: 'desconhecido', nome: 'Desconhecido', pontos: 3 },
    { id: 'provavel', nome: 'Provavelmente livre', pontos: 7 },
    { id: 'livre', nome: 'Livre confirmado', pontos: 10 },
    { id: 'tem', nome: 'Tem empresário', pontos: 0 },
  ];

  const CREDENCIAIS = [
    { id: 'intermediario_cbf', nome: 'Intermediário CBF' },
    { id: 'agente_fifa', nome: 'Agente FIFA' },
  ];

  const MESES_JANELA = 15 * 12 + 6;
  const MESES_MAIORIDADE = 18 * 12;

  function dataValida(iso) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(iso || '')) return false;
    const [a, m, d] = iso.split('-').map(Number);
    const x = new Date(Date.UTC(a, m - 1, d));
    return x.getUTCFullYear() === a && x.getUTCMonth() === m - 1 && x.getUTCDate() === d;
  }

  function formatar(a, m, d) {
    return `${String(a).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  }

  // Quando o dia não existe no mês final (ex.: 29/02), usa o dia 1º seguinte.
  // Assim a liberação nunca acontece antes da data correta.
  function somarMeses(iso, meses) {
    const [a, m, d] = iso.split('-').map(Number);
    const total = a * 12 + (m - 1) + meses;
    const ano = Math.floor(total / 12);
    const mes = total - ano * 12;
    const ultimo = new Date(Date.UTC(ano, mes + 1, 0)).getUTCDate();
    if (d > ultimo) {
      const seguinte = new Date(Date.UTC(ano, mes + 1, 1));
      return formatar(seguinte.getUTCFullYear(), seguinte.getUTCMonth() + 1, 1);
    }
    return formatar(ano, mes + 1, d);
  }

  function diasEntre(de, ate) {
    const utc = (iso) => {
      const [a, m, d] = iso.split('-').map(Number);
      return Date.UTC(a, m - 1, d);
    };
    return Math.round((utc(ate) - utc(de)) / 86400000);
  }

  function hojeLocal(agora = new Date()) {
    return formatar(agora.getFullYear(), agora.getMonth() + 1, agora.getDate());
  }

  function dataBR(iso) {
    return iso ? iso.split('-').reverse().join('/') : '';
  }

  function faixaEtaria(nascimento, hoje) {
    if (!dataValida(nascimento) || nascimento > hoje) return null;
    let idade = Number(hoje.slice(0, 4)) - Number(nascimento.slice(0, 4));
    if (somarMeses(nascimento, idade * 12) > hoje) idade -= 1;
    const janelaEm = somarMeses(nascimento, MESES_JANELA);
    const maioridadeEm = somarMeses(nascimento, MESES_MAIORIDADE);
    let faixa = 'adulto';
    if (hoje < janelaEm) faixa = 'acompanhar';
    else if (hoje < maioridadeEm) faixa = 'responsavel';
    return { faixa, idade, janelaEm, maioridadeEm };
  }

  const ROTULOS_FAIXA = {
    acompanhar: 'Só acompanhar',
    responsavel: 'Contato via pais',
    adulto: 'Maior de idade',
  };

  // Intermediário CBF com número registrado, ou agente FIFA com o curso de menores.
  function agenteHabilitado(config) {
    if (!config) return false;
    if (config.credencial === 'intermediario_cbf') return Boolean(config.numero);
    if (config.credencial === 'agente_fifa') return Boolean(config.numero && config.cursoMenores);
    return false;
  }

  function validarEtapa(atleta, etapa, config, hoje) {
    if (['descoberto', 'priorizado', 'descartado'].includes(etapa)) return { ok: true };
    const f = faixaEtaria(atleta.nascimento, hoje);
    if (!f) return { ok: false, motivo: 'A data de nascimento ainda não foi coletada para este atleta.' };

    if (f.faixa === 'acompanhar') {
      return {
        ok: false,
        motivo: `Contato com o atleta ou com os pais só a partir de ${dataBR(f.janelaEm)} (15 anos e 6 meses).`,
      };
    }

    if (f.faixa === 'responsavel') {
      if (etapa === 'apurando') return { ok: true };
      if (etapa === 'assinado') {
        return {
          ok: false,
          motivo: `Contrato e comissão bloqueados até ${dataBR(f.maioridadeEm)} (18 anos): a Lei Pelé (art. 27-C, VI) e o Regulamento de Intermediários da CBF restringem a representação de menores.`,
        };
      }
      if (!agenteHabilitado(config)) {
        return { ok: false, motivo: 'Para abordar menores, registre sua credencial em "Regras e credencial".' };
      }
      if (!atleta.responsavel_nome || !atleta.responsavel_contato) {
        return { ok: false, motivo: 'Informe o nome e o contato do pai, mãe ou responsável legal.' };
      }
      if (etapa === 'conversando' && !atleta.consentimento_data) {
        return { ok: false, motivo: 'Registre o consentimento por escrito do responsável antes de conversar com o atleta.' };
      }
      return { ok: true };
    }

    if (['abordado', 'conversando', 'assinado'].includes(etapa) && !(config && config.credencial && config.numero)) {
      return { ok: true, aviso: 'Nenhuma credencial registrada. Confirme quem fará a representação.' };
    }
    return { ok: true };
  }

  function validarContato(atleta, com, data, config, hoje) {
    if (!dataValida(data) || data > hoje) return { ok: false, motivo: 'Informe uma data de contato válida, até hoje.' };
    const f = faixaEtaria(atleta.nascimento, data);
    if (!f) return { ok: false, motivo: 'Sem data de nascimento coletada, ou o contato é anterior ao nascimento.' };
    if (f.faixa === 'acompanhar') {
      return { ok: false, motivo: `Nessa data o atleta ainda não tinha 15 anos e 6 meses. Contato permitido a partir de ${dataBR(f.janelaEm)}.` };
    }
    if (f.faixa === 'responsavel' && (com === 'responsavel' || com === 'atleta')) {
      if (!agenteHabilitado(config)) {
        return { ok: false, motivo: 'Para contato com menores, registre sua credencial em "Regras e credencial".' };
      }
      if (com === 'atleta' && !(atleta.consentimento_data && atleta.consentimento_data <= data)) {
        return { ok: false, motivo: 'Falar com o atleta exige consentimento escrito do responsável, com data anterior ou igual ao contato.' };
      }
    }
    return { ok: true };
  }

  // Pontuação de oportunidade, de 0 a 100, a partir dos dados coletados.
  function pontuar(a, hoje) {
    const f = faixaEtaria(a.nascimento, hoje);
    const motivos = [];
    let total = 0;
    const somar = (pontos, texto) => {
      total += pontos;
      if (pontos > 0) motivos.push(`${texto} (+${pontos})`);
    };
    if (f) {
      const i = f.idade;
      somar(i <= 19 ? 30 : i <= 21 ? 24 : i <= 23 ? 16 : i <= 25 ? 8 : 0, `${i} anos`);
    }
    const perc = Math.min(Number(a.perc) || 0, 100);
    somar(Math.round(25 * perc / 100), `${perc}% dos minutos possíveis`);
    const jogos = Number(a.jogos) || 0;
    if (jogos > 0) {
      const taxa = Math.min((Number(a.titular) || 0) / jogos, 1);
      somar(Math.round(15 * taxa), `titular em ${Math.round(taxa * 100)}% dos jogos`);
    }
    const minutos = Number(a.minutos) || 0;
    somar(Math.round(10 * Math.min(minutos / 1350, 1)), `${minutos} minutos`);
    const nota = Math.min(Number(a.nota) || 0, 5);
    somar(nota * 2, `nota interna ${nota}`);
    const st = STATUS_EMPRESARIO.find((s) => s.id === (a.empresario_status || 'desconhecido'));
    if (st) somar(st.pontos, st.nome.toLowerCase());
    return { total, motivos };
  }

  function alertas(atletas, hoje) {
    const lista = [];
    for (const a of atletas) {
      if (a.etapa === 'descartado') continue;
      const f = faixaEtaria(a.nascimento, hoje);
      if (!f) continue;
      const paraJanela = diasEntre(hoje, f.janelaEm);
      const paraMaioridade = diasEntre(hoje, f.maioridadeEm);
      if (paraJanela > 0 && paraJanela <= 30) {
        lista.push({ id: a.id, nome: a.nome, dias: paraJanela, texto: `Contato com os pais liberado em ${dataBR(f.janelaEm)}` });
      }
      if (paraMaioridade > 0 && paraMaioridade <= 30) {
        lista.push({ id: a.id, nome: a.nome, dias: paraMaioridade, texto: `Completa 18 anos em ${dataBR(f.maioridadeEm)}` });
      }
    }
    return lista.sort((x, y) => x.dias - y.dias);
  }

  return {
    ETAPAS, STATUS_EMPRESARIO, CREDENCIAIS, ROTULOS_FAIXA,
    dataValida, somarMeses, diasEntre, hojeLocal, dataBR,
    faixaEtaria, agenteHabilitado, validarEtapa, validarContato, pontuar, alertas,
  };
});
