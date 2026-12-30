import { acao, confirmar, fazer, h, hora, ler, recado, trocar } from './nucleo.js';
import { marca } from './marcas.js';

const fases = {
  desligado: 'Desligado', conectando: 'Conectando…', leitura: 'Aguardando no celular',
  confirmar: 'Confirme seu número', conectado: 'Conectado', reconectando: 'Caiu. Reconectando…',
  celular: 'WhatsApp desconectado pelo celular.', substituido: 'Outra sessão entrou no lugar do DarkLune.', erro: 'Não foi possível conectar.',
  recusado: 'O WhatsApp recusou a conexão. Confira o número e os aparelhos conectados.',
  inexistente: 'Não encontrei esse número no WhatsApp. Confira o DDD e o número.',
  identidade: 'A conta desse número mudou. Conecte e confirme o número de novo.',
  verificacao: 'Não consegui verificar a conta do WhatsApp. Tente de novo.',
};
const avisos = {
  aprovar: 'Precisa do seu sim', demorado: 'Trabalho demorado terminou', falha: 'Falhou',
  pergunta: 'O bot fez uma pergunta', resposta: 'Outras respostas', bot: 'Outros avisos dos bots',
  andamento: 'Mostrar quando o bot digita, reagir e avisar do andamento',
};
const campo = () => h('input', { type: 'tel', inputMode: 'tel', maxLength: 24, placeholder: 'País, DDD e número', autocomplete: 'off' });
const numero = input => {
  if (!input.value.trim()) { input.focus(); throw new Error('Informe o número com o código do país e o DDD.'); }
  return input.value;
};

function qr(linhas) {
  const n = linhas.length * 6;
  const c = h('canvas.wa-qr', { width: n, height: n, role: 'img', 'aria-label': 'QR para conectar o WhatsApp' });
  const g = c.getContext('2d');
  g.fillStyle = '#fff';
  g.fillRect(0, 0, n, n);
  g.fillStyle = '#000';
  linhas.forEach((linha, y) => [...linha].forEach((v, x) => { if (v === '1') g.fillRect(x * 6, y * 6, 6, 6); }));
  return c;
}

export function whatsapp() {
  const quadro = h('section.quadro.wa');
  const meu = campo(), aparelho = campo();
  let separado = false, porCodigo = false, trocarNumero = false, ultimo = '', timer, vez = 0;
  const iniciar = async () => {
    if (porCodigo || separado) await fazer('whatsapp-parear', {
      separado, meuNumero: separado ? numero(meu) : '', aparelho: porCodigo ? numero(aparelho) : '',
    });
    else await fazer('whatsapp-conectar');
    meu.value = aparelho.value = '';
    trocarNumero = false;
    await atualizar();
  };
  const sair = async (d, perguntar = false, usarCodigo = false) => {
    if (perguntar && !await confirmar('Desconectar o WhatsApp?', 'A sessão será apagada deste computador.', 'Desconectar', true)) return;
    try { await fazer('whatsapp-desconectar', { tentativa: d.tentativa }); }
    finally { porCodigo = usarCodigo; trocarNumero = usarCodigo && d.trocando; await atualizar(); }
  };
  function configurar(d) {
    const opcao = (outro, nome, nota) => h('label.wa-opcao',
      h('input', { type: 'radio', name: 'wa-modo', checked: separado === outro, onchange: () => {
        separado = outro; aparelho.value = ''; pintar(d);
      } }), h('span', h('strong', nome), h('small', nota)));
    return [
      h('div.wa-opcoes',
        opcao(false, 'Meu número', 'O DarkLune escreve na sua conversa com você mesmo. O celular normalmente não toca.'),
        opcao(true, 'Um número só para o bot', 'Conecte outro número. Seu celular pode tocar quando o bot escrever.')),
      separado && h('label.wa-campo', 'Seu número pessoal', meu, h('small', 'Depois, envie um código ao bot para confirmar.')),
      porCodigo && h('label.wa-campo', separado ? 'Número do bot' : 'Meu número', aparelho),
      h('div.acoes', porCodigo
        ? [acao('b.forte', 'Gerar código', iniciar), acao('b', 'Voltar', () => { porCodigo = false; pintar(d); })]
        : [acao('b.forte', 'Conectar WhatsApp', iniciar), acao('b', 'Conectar com código', () => { porCodigo = true; pintar(d); aparelho.focus(); })]),
    ];
  }
  function pintar(d) {
    const ligado = d.fase === 'conectado';
    const encerrar = !d.tentativa && (ligado || d.fase === 'reconectando' || d.conta);
    const parado = ['desligado', 'celular', 'substituido', 'inexistente', 'recusado', 'identidade', 'verificacao'].includes(d.fase);
    const teste = acao('b.forte', 'Mandar teste', () => fazer('whatsapp-teste'));
    trocar(quadro,
      h('div.quadro-t', h('h2.titulo-servico', marca({ id: 'whatsapp' }), 'WhatsApp'),
        h('span.wa-estado', { role: 'status', class: ligado ? 'wa-ok' : '' }, fases[d.fase])),
      d.pausado && [h('p.sub', d.chegouNaPausa ? 'Chegou uma mensagem durante a pausa. Toque em “Retomar agora” e envie de novo.'
        : 'WhatsApp em pausa para evitar respostas repetidas. Volta sozinho em até 10 minutos.'),
        acao('b.forte', 'Retomar agora', async () => { await fazer('whatsapp-retomar'); await atualizar(); })],
      d.trocando && h('p.sub', 'A conexão anterior continua ativa até você terminar.'),
      ligado && trocarNumero ? [configurar(d), acao('b', 'Cancelar', () => { trocarNumero = false; pintar(d); })] : parado ? configurar(d) : [
        d.fase === 'leitura' && h('div.wa-leitura', d.desenho ? qr(d.desenho) : null,
          h('div', h('strong', d.separado ? 'Abra o WhatsApp do bot.' : 'Abra seu WhatsApp.'),
            h('ol', h('li', 'Toque em Aparelhos conectados.'), h('li', 'Toque em Conectar aparelho.'),
              h('li', d.codigo ? 'Escolha conectar com número e digite o código.' : 'Aponte a câmera para o QR.')),
            d.codigo ? h('strong.wa-codigo', d.codigo.slice(0, 4) + ' ' + d.codigo.slice(4)) : h('small', 'O QR se renova sozinho.'))),
        d.fase === 'confirmar' && [h('p', `Do seu WhatsApp ${d.dono}, envie este código ao bot ${d.conta}.`), h('strong.wa-codigo', d.prova)],
        ligado && [
          h('p', d.separado ? `Bot ${d.conta} · Seu número ${d.dono}` : `Meu número ${d.conta}`),
          h('p.sub', d.separado ? 'Escreva para o número do bot para conversar.' : 'Escreva na conversa com você mesmo. O celular normalmente não toca.'),
          h('div.quadro-t', h('strong', 'Contatos', ' · ' + d.contatos),
            acao('b', 'Atualizar contatos', async () => { await fazer('whatsapp-contatos'); await atualizar(); })),
          d.avisoAgenda && h('small', d.avisoAgenda),
          d.ultimos?.map(m => h('small', m.para, ' · ', new Date(m.em).toLocaleDateString(undefined, { day: '2-digit', month: '2-digit' }),
            ' ', hora(m.em), ' · ', m.enviada ? 'Enviada' : 'Incerta')),
          h('strong', 'Avisos no WhatsApp'),
          h('div.wa-avisos', Object.entries(avisos).map(([k, nome]) => h('label',
            h('input', { type: 'checkbox', checked: d.avisos[k], onchange: async e => {
              const caixa = e.target;
              try { await fazer('whatsapp-avisos', { [k]: caixa.checked }); await atualizar(); }
              catch (erro) { caixa.checked = !caixa.checked; recado(erro.message, true); }
            } }), nome))),
          h('small', 'Trabalho demorado leva pelo menos 1 minuto. Aprove ou recuse só no painel.'),
        ],
        h('div.acoes', ligado && teste,
          ligado && acao('b', 'Trocar número', () => { trocarNumero = true; porCodigo = false; separado = d.separado; pintar(d); }),
          d.desenho && acao('b', 'Conectar com código', () => { separado = d.separado; return sair(d, false, true); }),
          acao('b', encerrar ? 'Desconectar' : d.fase === 'erro' ? 'Voltar' : 'Cancelar', () => sair(d, encerrar))),
      ],
      h('p.sub.wa-nota', 'Conexão não oficial. O WhatsApp pode desconectar ou bloquear o número. Por hora, até 30 mensagens para contatos, 30 avisos e 120 respostas para você.'));
  }
  async function atualizar() {
    const atual = ++vez;
    clearTimeout(timer);
    let espera = 5000;
    try {
      const d = await ler('whatsapp');
      if (atual !== vez || !quadro.isConnected) return;
      if (['leitura', 'conectando', 'confirmar', 'reconectando'].includes(d.fase)) espera = 1400;
      const chave = JSON.stringify(d);
      if (chave !== ultimo) { pintar(d); ultimo = chave; }
    } catch (erro) {
      if (!ultimo) trocar(quadro, h('h2', 'WhatsApp'), h('p.sub', erro.message));
    } finally {
      if (atual === vez && quadro.isConnected) timer = setTimeout(atualizar, espera);
    }
  }
  void atualizar();
  return quadro;
}
