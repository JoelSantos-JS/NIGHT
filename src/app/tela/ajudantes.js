import { h, ler, fazer, trocar, avatar, nomeDe, duracao, hora, icone, markdown, semTraduzir, acao } from './nucleo.js';
import { traduzir } from './idioma.js';

const papeis = { fazer: 'Fazer', pesquisar: 'Pesquisar', revisar: 'Revisar', desenhar: 'Desenhar', testar: 'Testar' };
const estados = { trabalhando: 'Trabalhando', feito: 'Entregou', parou: 'Parou' };

export function juntarAtualizacao(antes, evento) {
  if (!evento.frente) return evento;
  const ajuda = new Map((antes?.ajuda || []).map(a => [a.id, a]));
  for (const a of evento.ajuda || []) ajuda.set(a.id, a);
  return { ...antes, ajuda: [...ajuda.values()] };
}

function tempo(a) {
  if (a.estado === 'trabalhando') return h('span.tempo', { dados: { desde: a.desde } }, duracao(a.desde));
  if (!a.fim) return null;
  const s = Math.max(0, Math.floor((Date.parse(a.fim) - Date.parse(a.desde)) / 1000));
  return h('span', s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${s % 60} s`);
}

// A lista inteira pode ser trocada até por uma novidade de outra mensagem.
export function guardarLeitura(lista, rola) {
  const foco = document.activeElement;
  const linha = lista.contains(foco) && foco.closest('[data-leitura]');
  const topo = rola.scrollTop;
  const controles = 'button, a, [tabindex="0"]';
  const indice = linha && [...linha.querySelectorAll(controles)].indexOf(foco);
  const aberta = lista.querySelector('.ajudantes [aria-expanded="true"]');
  return (manterTopo = true) => {
    if (linha) {
      const nova = lista.querySelector(`[data-leitura="${CSS.escape(linha.dataset.leitura)}"]`);
      const alvos = nova?.querySelectorAll(controles);
      (alvos?.[indice] || alvos?.[0])?.focus({ preventScroll: true });
    }
    if (manterTopo && (aberta || linha)) rola.scrollTop = topo;
  };
}

// O estado dura o mesmo que o painel, inclusive quando o cartão passa de ao vivo a histórico.
export function criarAjudantes(app, passoCurto) {
  // O ajudante próprio do Codex costuma levar o nome de um bot do time: use o nome e a lua dele.
  const doTime = n => app.resumo?.bots?.find(b => b.nome === n);
  const abertas = new Map();
  const passo = f => {
    const nome = passoCurto(f.split(': ')[0]);
    return traduzir(nome) + passoCurto(f).slice(nome.length);
  };

  function detalhes(a, dados, erro) {
    const passos = dados?.passos || [];
    const motivo = dados?.estado === 'parou' && (dados.motivo || dados.texto);
    return [
      a.nomeNativo ? h('p.sub', traduzir('Começou às') + ' ' + hora(a.desde),
        a.fim ? ' · ' + traduzir('Terminou às') + ' ' + hora(a.fim) : '') : null,
      a.objetivo ? semTraduzir(() => h('p', a.objetivo)) : null,
      passos.length ? h('ol', { start: (dados.totalPassos || passos.length) - passos.length + 1 },
        passos.map(f => h('li', passo(f)))) : null,
      dados?.texto && dados.texto !== motivo ? markdown(dados.texto, { id: 'ajuda-' + a.id }) : null,
      motivo ? h('div.aj-motivo', h('strong', 'Por que parou'), markdown(traduzir(motivo))) : null,
      erro ? h('p.sub', 'Não consegui ler os passos. Feche e abra de novo.') : !dados ? h('p.sub', 'Buscando os passos…') : null,
    ];
  }

  function mostrar(ficha) {
    const { a, painel, mensagem } = ficha;
    const d = ficha.dados;
    const novos = (a.totalPassos || 0) - (d?.totalPassos || 0);
    // Um passo novo já veio na linha. Se houve uma lacuna, recupere a sequência do servidor.
    if (d && novos === 1 && a.ferramenta) {
      d.passos = [...d.passos || [], a.ferramenta].slice(-40);
      d.totalPassos = a.totalPassos;
    }
    trocar(painel, detalhes(a, d));
    if (ficha.lendo || (d && d.estado === a.estado && (!a.temResposta || d.texto) && (d.totalPassos || 0) >= (a.totalPassos || 0))) return;
    ficha.lendo = true;
    ler('ajudante', { mensagem, id: a.id }).then(dados => {
      ficha.lendo = false;
      if (abertas.get(a.id) !== ficha) return;
      if (!dados) throw Error();
      ficha.dados = dados;
      if (ficha.a !== a && (dados.estado === 'trabalhando' || (ficha.a.temResposta && !dados.texto))) mostrar(ficha);
      else trocar(ficha.painel, detalhes(ficha.a, dados));
    }).catch(() => {
      ficha.lendo = false;
      trocar(ficha.painel, detalhes(ficha.a, ficha.dados, true));
    });
  }

  function linha(mensagem, a) {
    const id = 'ajuda-' + a.id;
    const repeteNome = a.nomeNativo && a.objetivo.startsWith(a.nomeNativo.replace(/…$/, ''));
    const painel = h('div.aj-detalhe');
    const detalhe = h('div.aj-conteudo', { id, hidden: !abertas.has(a.id) }, painel,
      !a.nomeNativo && a.estado === 'trabalhando' ? acao('b.p', 'Parar este ajudante', () => fazer('bot-parar', { bot: a.bot, tarefa: a.id })) : null);
    const abrir = () => {
      const ficha = abertas.get(a.id) || { mensagem, dados: a.antiga ? a : undefined };
      abertas.set(a.id, ficha);
      mostrar(Object.assign(ficha, { a, painel }));
    };
    if (abertas.has(a.id)) abrir();
    const botao = h('button.aj-abrir', {
      type: 'button', 'aria-expanded': String(!detalhe.hidden), 'aria-controls': id,
      onclick: () => {
        detalhe.hidden = !detalhe.hidden;
        botao.setAttribute('aria-expanded', String(!detalhe.hidden));
        if (detalhe.hidden) { abertas.delete(a.id); trocar(painel); }
        else abrir();
      },
    }, avatar(a.nomeNativo ? doTime(a.nomeNativo) || { nome: a.id } : app.bot(a.bot)),
      h('span.aj-resumo',
        h('span.aj-nome', semTraduzir(() => h('strong.uma', a.nomeNativo ? doTime(a.nomeNativo) ? nomeDe(a.nomeNativo) : a.nomeNativo.charAt(0).toUpperCase() + a.nomeNativo.slice(1) : nomeDe(a.bot))),
          a.nomeNativo && !a.papel ? null : h('span.sub', papeis[a.papel] || (a.pesquisa ? 'Pesquisar' : 'Ajuda'))),
        a.objetivo && !repeteNome ? semTraduzir(() => h('span.uma', a.objetivo)) : null,
        a.ferramenta ? h('span.uma.sub', passo(a.ferramenta)) : null),
      h('span.aj-estado', { class: a.estado }, h('span', a.fila && a.estado === 'trabalhando' ? 'na fila' : estados[a.estado]), tempo(a)), icone('baixo'));
    return h('div.aj-linha', { dados: { leitura: 'ajuda-' + a.id } }, botao, detalhe);
  }

  function cartao(m, vivo) {
    if (app.resumo.pessoa) return null;
    const ajuda = new Map((m.meta.ajuda || []).map(a => [a.id, a]));
    for (const a of vivo?.ajuda || []) {
      const salva = ajuda.get(a.id);
      if (!salva || (salva.estado === 'trabalhando' && (a.estado !== 'trabalhando' || a.totalPassos > (salva.totalPassos || 0)))) ajuda.set(a.id, a);
    }
    // Nas conversas mais antigas só restou o texto que cada bot devolveu.
    if (!ajuda.size) for (const [i, f] of (m.meta.filhos || []).entries()) {
      const id = m.id + '-' + i;
      ajuda.set(id, { ...f, id, antiga: true, estado: f.status === 'pronto' ? 'feito' : 'parou' });
    }
    if (!ajuda.size) return null;
    const linhas = [...ajuda.values()];
    const fim = linhas.filter(a => a.estado !== 'trabalhando').length;
    const conta = `${fim} / ${linhas.length}`;
    return h('section.ajudantes', { 'aria-label': 'Ajudantes' },
      h('div.aj-topo', h('strong', 'Ajudantes'), h('span.sub', 'Finalizados'), h('span', conta)),
      h('progress', { max: linhas.length, value: fim, 'aria-label': 'Finalizados', 'aria-valuetext': conta }),
      linhas.map(a => linha(m.id, a)));
  }

  function atualizar(lista, rola, m, e) {
    const atual = lista.querySelector(`#m-${CSS.escape(m.id)} .ajudantes`);
    if (!atual) return false;
    const restaurar = guardarLeitura(lista, rola);
    atual.replaceWith(cartao(m, e));
    restaurar();
    return true;
  }

  return { cartao, atualizar, guardarLeitura };
}
