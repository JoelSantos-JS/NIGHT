import {
  h, acao, recado, fazer, ler, janela, confirmar, texto, campo, liga, hora, escolha, trocar
} from './nucleo.js';

import { marca } from './marcas.js';

const NOMES = { claude: 'Claude', codex: 'ChatGPT (Codex)' };
const tituloDaIa = (ia) => h('h3.titulo-servico', marca({ id: ia, nome: NOMES[ia] }), NOMES[ia]);
const ESTADOS = {
  pronto: 'Conectada',
  'sem-login': 'Precisa entrar',
  erro: 'Não consegui conferir',
  'nao-instalado': 'Não instalado',
};

const abertas = new Map();

const noLimite = c => c.limiteAte && Date.parse(c.limiteAte) > Date.now();
export const disponivel = c => c.ligada && c.estado === 'pronto' && !noLimite(c);

export function identificacao(c) {
  return h('span.ia-nome', marca({ id: c.ia, nome: NOMES[c.ia] }), h('strong', NOMES[c.ia]),
    c.email || !c.padrao ? h('span.sub', c.email || c.nome) : null);
}

/** O programa da IA vem do instalador oficial dela. O andamento só troca este pedaço, sem redesenhar a tela. */
function instalador(c, pinta) {
  const aviso = h('p.sub', { role: 'status' });
  const mostrar = (instalacao, texto = 'O programa desta IA ainda não está neste computador.') => {
    const andando = instalacao === 'andando';
    botao.hidden = andando;
    trocar(aviso, andando ? 'Baixando do site oficial e instalando. Pode levar alguns minutos.'
      : instalacao ? ['Não consegui instalar.', ' ', instalacao.erro] : texto);
    if (andando) setTimeout(ver, 3000);
  };
  const ver = async () => {
    if (!aviso.isConnected) return;
    let agora;
    try { agora = (await ler('contas')).contas.find(x => x.id === c.id); } catch { return mostrar('andando'); }
    if (agora?.estado !== 'nao-instalado') return pinta();
    mostrar(agora.instalacao, 'Instalei, mas não achei o programa. Feche e abra o DarkLune.');
  };
  const botao = acao('b.forte', 'Instalar', async () => { await fazer('conta-instalar', { ia: c.ia }); mostrar('andando'); });
  mostrar(c.instalacao);
  return [aviso, h('div.acoes', botao)];
}

// Quem entra com plano sem direito ao uso só descobriria na primeira resposta que não vem.
export const planoCurto = c => /^(free|go)$/i.test(c.plano || '');
function planoServe(c) {
  if (c.estado === 'pronto' && !planoCurto(c)) return null;
  return h('p.sub', c.ia === 'claude'
    ? 'Precisa de um plano pago do Claude, a partir do Pro. O grátis não funciona aqui.'
    : 'O plano Plus do ChatGPT, ou maior, dá conta do dia a dia. No grátis e no Go, o uso acaba rápido.');
}

export function conectar(c, pinta) {
  const falta = c.estado === 'nao-instalado';
  const limite = noLimite(c);
  const ativar = async () => { await fazer('conta-mudar', { id: c.id, ligada: true }); await pinta(); };
  return h('section.quadro.ia-inicial',
    h('div.quadro-t', identificacao(c), falta ? null : limite
      ? acao('b', 'Adicionar conta', () => entrar(c.ia, undefined, pinta))
      : !c.ligada ? acao('b', 'Usar esta conta', ativar)
        : acao('b', c.estado === 'pronto' ? 'Entrar de novo' : 'Entrar', () => entrar(c.ia, c.id, pinta))),
    falta ? instalador(c, pinta)
      : limite ? h('p.sub', `No limite até ${new Date(c.limiteAte).toLocaleString(document.documentElement.lang)}`)
        : h('p.sub', c.ligada ? ESTADOS[c.estado] : 'Desligada'),
    planoServe(c));
}

async function entrar(ia, id, pinta) {
  const aba = window.open('about:blank', '_blank');
  if (aba) aba.opener = null;

  let inicio;
  try {
    inicio = await fazer('conta-entrar', { ia, id });
    const url = new URL(inicio.url);
    const destino = ia === 'claude'
      ? 'https://claude.com/cai/oauth/authorize'
      : 'https://auth.openai.com/oauth/authorize';

    if (`${url.origin}${url.pathname}` !== destino || url.username || url.password) {
      throw new Error('O endereço de login não foi reconhecido.');
    }

    if (aba && !aba.closed) aba.location.replace(url.href);
    // No aplicativo não existe outra aba: o endereço abre no navegador da pessoa.
    else window.open(url.href, '_blank', 'noopener,noreferrer');
  } catch (e) {
    aba?.close();
    if (inicio?.id) fazer('conta-cancelar', { id: inicio.id }).catch(() => {});
    throw e;
  }

  const contaId = inicio.id;
  const anterior = abertas.get(contaId);
  if (anterior) {
    anterior.foco();
    return null;
  }

  const codigo = texto('', {
    type: 'password',
    autocomplete: 'off',
    spellcheck: false,
    maxLength: 8192,
    placeholder: 'Cole o código aqui',
  });

  const aviso = h('p.sub', { role: 'status', 'aria-live': 'polite' },
    inicio.pedeCodigo
      ? 'Entre na aba que abriu e cole aqui o código que o Claude mostrar.'
      : 'Entre na aba que abriu. A conta aparece aqui assim que o ChatGPT confirmar.');

  let terminou = false;
  let enviado = false;
  let timer;
  const prazo = Date.now() + 10 * 60_000;

  const parar = () => {
    if (terminou) return;
    terminou = true;
    clearTimeout(timer);
    codigo.value = '';
    abertas.delete(contaId);
  };

  const cancelar = () => {
    if (terminou) return;
    parar();
    fazer('conta-cancelar', { id: contaId }).catch(() => {
      recado('Não consegui confirmar o cancelamento. O login vence em até 10 minutos.', true);
    });
  };

  const enviar = async () => {
    if (terminou || enviado) return null;
    if (!codigo.value.trim()) {
      codigo.focus();
      recado('Cole o código que o Claude mostrou.', true);
      return null;
    }

    enviado = true;
    const valor = codigo.value;
    codigo.value = '';
    codigo.disabled = true;

    try {
      await fazer('conta-codigo', { id: contaId, codigo: valor });
      aviso.textContent = 'Código enviado. Esperando o Claude confirmar…';
      botao.hidden = true;
    } catch {
      if (!terminou) {
        enviado = false;
        codigo.disabled = false;
        codigo.focus();
        recado('Não consegui enviar o código. Confira o login e tente de novo.', true);
      }
    }
    return null;
  };

  const botao = acao('b.forte', 'Enviar código', enviar);
  codigo.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      botao.click();
    }
  });

  const j = janela(`Entrar no ${NOMES[ia]}`, [
    aviso,
    !aba || aba.closed
      ? h('p', 'A página de login não abriu? ',
        h('a.b', {
          href: inicio.url,
          target: '_blank',
          rel: 'noopener noreferrer',
          referrerPolicy: 'no-referrer',
        }, 'Abrir o login'))
      : null,
    inicio.pedeCodigo
      ? campo('Código do Claude', codigo, 'Cole somente o código mostrado na página de login.')
      : null,
    h('p.sub', 'O login vale por até 10 minutos. Fechar esta janela cancela a tentativa.'),
    h('div.acoes.fim',
      acao('b', 'Cancelar', () => {
        cancelar();
        j.fechar();
        return null;
      }),
      inicio.pedeCodigo ? botao : null),
  ], { aoFechar: cancelar });

  abertas.set(contaId, {
    foco: () => {
      if (inicio.pedeCodigo && !enviado) codigo.focus();
    },
  });

  const conferir = async () => {
    if (terminou) return;

    let resposta;
    try {
      resposta = await ler('conta-login', { id: contaId });
    } catch {
      if (!terminou) aviso.textContent = 'Esperando a conexão com o DarkLune voltar…';
    }
    if (terminou) return;

    const estado = typeof resposta === 'string' ? resposta : resposta?.estado;
    if (estado === 'pronto') {
      parar();
      j.fechar();
      try {
        await pinta();
        recado(`Conta do ${NOMES[ia]} conectada.`);
      } catch {
        recado('A conta entrou. Abra os ajustes de novo para atualizar a lista.', true);
      }
      return;
    }

    if (resposta?.erro || estado?.erro) {
      parar();
      j.fechar();
      recado(resposta.erro || estado.erro, true);
      await pinta().catch(() => {});
      return;
    }

    if (Date.now() >= prazo) {
      cancelar();
      j.fechar();
      recado('O login venceu. Tente entrar de novo.', true);
      await pinta().catch(() => {});
      return;
    }

    timer = setTimeout(conferir, 2000);
  };

  timer = setTimeout(conferir, 2000);
  if (inicio.pedeCodigo) codigo.focus();
  return null;
}

function renomear(c, pinta) {
  const nome = texto(c.nome, { maxLength: 80, autocomplete: 'off' });
  const j = janela('Nome da conta', [
    campo('Como você quer identificar esta conta?', nome),
    h('div.acoes.fim', acao('b.forte', 'Salvar', async () => {
      if (!nome.value.trim()) {
        recado('Digite o nome da conta.', true);
        nome.focus();
        return null;
      }
      await fazer('conta-mudar', { id: c.id, nome: nome.value.trim() });
      j.fechar();
      await pinta();
      return null;
    })),
  ]);
  nome.focus();
  nome.select();
}

function linha(c, anterior, pinta) {
  const limite = noLimite(c);
  const detalhes = [
    ESTADOS[c.estado] || 'Estado desconhecido',
    c.email,
    c.plano ? `Plano ${c.plano}` : null,
    c.versao ? `Versão ${c.versao}` : null,
    c.padrao ? 'Padrão do computador' : null,
  ].filter(Boolean);

  const mudar = async (dados) => {
    await fazer('conta-mudar', { id: c.id, ...dados });
    await pinta();
    return null;
  };

  const uso = liga('Usar esta conta', c.ligada, {
    'aria-label': `Usar ${c.nome}`,
    onchange: async (e) => {
      const el = e.currentTarget;
      el.disabled = true;
      try {
        await mudar({ ligada: el.checked });
      } catch (erro) {
        el.checked = c.ligada;
        recado(erro.message, true);
      } finally {
        el.disabled = false;
      }
    },
  });

  return h('div.lin.rot.conta',
    h('span.estado', {
      class: disponivel(c) ? 'ok' : 'falta',
    }),
    h('div.lin-t',
      h('strong', c.nome),
      h('span.sub', detalhes.join(' · ')),
      limite ? h('span.selo.perguntar', {
        title: new Date(c.limiteAte).toLocaleString('pt-BR'),
      }, `No limite até ${hora(c.limiteAte)}`) : null,
      h('div.acoes',
        uso.e,
        c.primeira ? h('span.selo', 'Usada primeiro') : c.ligada && c.estado === 'pronto' ? acao('b.p', 'Usar primeiro', () => mudar({ primeira: true }), {
          'aria-label': `Usar ${c.nome} primeiro`,
        }) : null,
        anterior ? acao('b.p', 'Subir', () => mudar({ antes: anterior.id }), {
          'aria-label': `Subir ${c.nome} na ordem`,
        }) : null,
        acao('b.p', 'Renomear', () => renomear(c, pinta)),
        c.estado === 'nao-instalado' ? null : acao('b.p', c.estado === 'sem-login' ? 'Entrar' : 'Entrar de novo',
          () => entrar(c.ia, c.id, pinta)),
        c.padrao ? null : acao('b.p.perigo', 'Tirar', async () => {
          const sim = await confirmar(
            `Tirar ${c.nome} da lista?`,
            'Os bots deixam de usar esta conta. A pasta e o login continuam neste computador.',
            'Tirar',
          );
          if (!sim) return null;
          await fazer('conta-tirar', { id: c.id });
          await pinta();
          return null;
        })),
      c.estado === 'nao-instalado' ? instalador(c, pinta) : null));
}

const NIVEIS = [['leve', 'No dia a dia'], ['forte', 'No trabalho difícil']];
function modelos({ modelos: m, opcoes }) {
  if (!m) return null;
  const op = (ia, nivel) => { const l = opcoes[ia].map((o) => [o.id, `${o.nome}, ${o.obs}`]); const v = m[ia][nivel]; return l.some(([id]) => id === v) ? l : [[v, v], ...l]; };
  return h('section.quadro',
    h('h2', 'Que modelo pensa'),
    h('p.sub', 'Conversa e tarefa curta vão no modelo leve, que gasta menos do seu plano. Quando o trabalho é difícil, o bot sobe sozinho para o mais inteligente.'),
    ['claude', 'codex'].map((ia) => [tituloDaIa(ia), h('div.modelos', NIVEIS.map(([nivel, nome]) => campo(nome, escolha(m[ia][nivel], op(ia, nivel), {
      onchange: async (e) => {
        const el = e.currentTarget;
        const anterior = m[ia][nivel];
        el.disabled = true;
        try {
          const r = await fazer('modelo-escolher', { ia, nivel, modelo: el.value });
          m[ia][nivel] = el.value;
          recado(r.texto);
        } catch (er) {
          el.value = anterior;
          recado(er.message, true);
        } finally {
          el.disabled = false;
        }
      },
    }))))]));
}

export function contas(quem, pinta) {
  const lista = quem.contas;
  const grupo = (ia) => {
    const linhas = lista.filter((c) => c.ia === ia);
    return [
      h('div.quadro-t',
        tituloDaIa(ia),
        acao('b', 'Adicionar conta', () => entrar(ia, undefined, pinta), {
          'aria-label': `Adicionar conta do ${NOMES[ia]}`,
        })),
      linhas.map((c, i) => linha(c, linhas[i - 1], pinta)),
    ];
  };

  return [h('section.quadro',
    h('h2', 'Contas'),
    h('p.sub', 'Os bots usam a conta marcada como primeira. Sem escolha, usam a que tem mais folga. No limite, passam para a próxima.'),
    h('p.sub', 'Entre pelo navegador com a sua assinatura. A conta padrão é a que você usa neste computador.'),
    grupo('claude'),
    grupo('codex')),
  modelos(quem)];
}
