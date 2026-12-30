// Gasto, avisos e ajustes.
import { tituloCurto } from './tarefas.js';
import { semTraduzir, icone, linhaDaObra, h, ler, fazer, estado, acao, liga, avatar, cabeca, campo, texto, escolha, varias, janela, quando, mil, vazio, confirmar, copiar, recado, trocar, nomeDe } from './nucleo.js';
import { rotinas } from './rotinas.js';
import { app, doAviso, resumo } from './app.js';
import { IDIOMAS, idioma } from './idioma.js';
import { listaDeMemorias } from './memorias.js';
import { tomDoSom } from './tom.js';
import { whatsapp } from './whatsapp.js';
import { contas } from './contas.js';
import { consumoDasContas } from './consumo.js';

const NOMES = { chat: 'Conversa com o DarkLune', pesquisa: 'Pesquisa', 'pesquisa-pc': 'Pesquisa no computador', juiz: 'Conferência das entregas', escolha: 'Escolher quem responde', leitor: 'Leitor de fora', visao: 'Olhar imagens', transcricao: 'Vídeos', 'resumo-conversa': 'Resumo das conversas' };
const novos = (l) => Math.max(0, l.entrada - l.cache) + l.saida;

const TETOS = [[0, 'Sem limite'], [300000, '300 mil'], [500000, '500 mil'], [1000000, '1 milhão'], [2000000, '2 milhões'], [5000000, '5 milhões']];
/** O que o programa escreve em volta do pedido não ajuda a reconhecer qual foi. */
const pedidoCurto = (t) => t.replace(/^\((?:Quem escreveu isto|Do DarkLune)[^)]*\)\s*/, '').replace(/\s*\(O Joel escreve[\s\S]*$/, '').trim() || t;

export async function gasto(v) {
  let dias = 14;
  const pinta = async () => {
    const [d, g] = await Promise.all([ler('gasto', { dias }), ler('gasto-hoje')]);
    const lista = Array.from({ length: dias }, (_, i) => { const x = new Date(); x.setDate(x.getDate() - (dias - 1 - i)); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`; });
    const porDia = new Map(lista.map((x) => [x, 0])); const quem = new Map();
    for (const l of d) { if (porDia.has(l.dia)) porDia.set(l.dia, porDia.get(l.dia) + novos(l)); const q = quem.get(l.origem) || { n: 0, vezes: 0, cache: 0, entrada: 0 }; q.n += novos(l); q.vezes += l.chamadas; q.cache += l.cache; q.entrada += l.entrada; quem.set(l.origem, q); }
    const total = [...porDia.values()].reduce((a, b) => a + b, 0); const max = Math.max(1, ...porDia.values()); const dm = (x) => `${Number(x.slice(8))}/${Number(x.slice(5, 7))}`; const linhas = [...quem.entries()].sort((a, b) => b[1].n - a[1].n); const maior = Math.max(1, ...linhas.map(([, q]) => q.n));
    const partes = [['O que você pediu', g.pedido, 'p1'], ['Rodou sozinho', g.sozinho, 'p2'], ['Conferir e refazer', g.conferencias, 'p3']];
    const tetos = TETOS.some(([n]) => n === g.teto) ? TETOS : [...TETOS, [g.teto, mil(g.teto)]].sort((a, b) => a[0] - b[0]);
    trocar(v, cabeca('Gasto', 'Tokens são os pedaços de texto que a IA lê e escreve. Veja quanto do plano você usou e se houve cobrança extra.'),
      consumoDasContas(),
      h('section.gasto-hoje',
        h('p.numero', mil(g.hoje), h('span.sub', ` tokens hoje. Ontem: ${mil(g.ontem)}.`)),
        g.hoje ? [h('div.partes', { role: 'img', 'aria-label': partes.map(([t, n]) => `${t}: ${mil(n)}`).join('. ') }, partes.map(([, n, c]) => (n ? h('i', { class: c, style: { 'flex-grow': n } }) : null))),
          h('ul.legenda-g', partes.map(([t, n, c]) => h('li', h('i', { class: c }), h('span', t), h('b', mil(n)), h('small', `${Math.round((100 * n) / g.hoje)}%`))))] : null,
        g.reaproveitado ? h('p.sub', `Fora isso, ${mil(g.reaproveitado)} foram reaproveitados do que a IA já tinha lido. Pesam bem menos e não entram no número. A fala da ligação de voz não é medida aqui.`) : null),
      g.maiores.length ? h('section.gasto-sec', h('h2', 'Os pedidos que mais gastaram hoje'), h('div.lista', g.maiores.map((m) => h('a.lin', { href: `#/bot/${m.bot}` }, avatar(app.resumo.bots.find((b) => b.nome === m.bot) || { nome: m.bot }), h('span.lin-t', h('strong', nomeDe(m.bot)), h('span.sub.duas-l', pedidoCurto(m.texto))), h('span.dir-g', h('b', mil(m.tokens)), m.vezes > 1 ? h('small', `${m.vezes} rodadas`) : null))))) : null,
      h('section.gasto-sec', h('h2', 'Limite por dia'), campo('Quando passar disto em 24 horas, o que roda sozinho espera', escolha(g.teto, tetos, { onchange: async (e) => { try { recado((await fazer('gasto-teto', { tokens: Number(e.target.value) })).texto); } catch (err) { recado(err.message, true); await pinta(); } } }), 'O que você pede nunca trava.')),
      h('section.gasto-sec', h('div.gasto-cab', h('h2', 'Dia a dia'), escolha(dias, [[7, '7 dias'], [14, '14 dias'], [30, '30 dias']], { 'aria-label': 'Período', onchange: (e) => { dias = Number(e.target.value); pinta(); } })),
        total ? [h('p.sub', `${mil(total)} em ${dias} dias, ${mil(Math.round(total / dias))} por dia.`),
          h('div.barras', { role: 'img', 'aria-label': `Gasto por dia. Maior dia: ${mil(max)} tokens.` }, [...porDia.entries()].map(([x, n], i) => h('div', { title: `${dm(x)}: ${mil(n)} tokens` }, h('b', n === max ? mil(n) : ''), h('i', { style: { height: `${n ? Math.max(1.5, (100 * n) / max) : 0}%` } }), h('small', dias <= 14 || i % 5 === 0 ? dm(x) : '')))),
          h('div.tabela', h('table', h('thead', h('tr', h('th', 'Quem'), h('th.n', 'Tokens'), h('th', ''), h('th.n', 'Vezes'), h('th.n', 'Reaproveitado'))), h('tbody', linhas.map(([o, q]) => h('tr', h('td', o.startsWith('bot:') ? h('a', { href: `#/bot/${o.slice(4)}` }, nomeDe(o.slice(4))) : NOMES[o] || o), h('td.n', mil(q.n)), h('td.barra-t', h('i', { style: { width: `${(100 * q.n) / maior}%` } })), h('td.n', String(q.vezes)), h('td.n', q.entrada ? `${Math.round((100 * q.cache) / q.entrada)}%` : '0%'))))))] : vazio('Nada medido nesse período.', 'Cada chamada ao Claude e ao Codex passa a contar aqui.')));
  };
  await pinta();
}

export async function avisos(v) {
  const pinta = async () => { const l = await ler('avisos'); const n = l.filter((a) => !a.lidoEm).length;
    trocar(v, cabeca('Avisos', n ? `${n} novo${n > 1 ? 's' : ''}` : 'Tudo lido.', n ? acao('b', 'Marcar tudo como lido', async () => { await fazer('avisos-ler'); await pinta(); }) : null, h('a.b', { href: '#/ajustes/avisos' }, 'Receber no celular')),
      l.length ? h('div.lista', l.map((a) => h('a.lin', { href: doAviso(a.onde), class: a.lidoEm ? 'lida' : '', onclick: () => { if (!a.lidoEm) fazer('avisos-ler', { id: a.id }).catch(() => {}); } }, h('span.estado', { class: a.lidoEm ? '' : 'novo' }), h('span.lin-t', h('strong', a.titulo.replace(/^[\w-]+(?= )/, (n) => (app.resumo.bots.some((b) => b.nome === n) ? nomeDe(n) : n))), a.texto ? h('span.sub.duas-l', a.texto) : null), h('span.sub.dir', quando(a.criadoEm))))) : vazio('Nenhum aviso.', 'Quando um bot terminar, perguntar algo ou precisar do seu sim, aparece aqui.')); };
  await pinta(); return { ouvir: (e) => { if (e.tipo === 'mudou' && e.o === 'avisos') pinta().catch(() => {}); } };
}

const chaveB = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
async function ligarAvisos(publica) {
  if (!('Notification' in window)) throw new Error('Este navegador não mostra avisos. No iPhone, antes adicione o DarkLune à tela de início.');
  if (await Notification.requestPermission() !== 'granted') throw new Error('O navegador não deu permissão para avisos. Libere nas configurações do site.');
  // No computador, com o DarkLune aberto, o aviso sai da própria página; o push serve para o celular e para o DarkLune num servidor.
  if (!window.isSecureContext || !('PushManager' in window) || navigator.userAgent.includes('Electron')) return { texto: 'Avisos ligados enquanto o DarkLune estiver aberto aqui.' };
  if (!navigator.serviceWorker) throw new Error('Este navegador não oferece avisos em segundo plano.');
  let prazo;
  try {
    const reg = await Promise.race([
      navigator.serviceWorker.ready,
      new Promise((_, erro) => {
        prazo = setTimeout(() => erro(new Error('O serviço de avisos não iniciou.')), 15000);
      }),
    ]);
    const i = await reg.pushManager.getSubscription()
      || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: chaveB(publica) });
    await fazer('push-ligar', { inscricao: i.toJSON() });
  } catch (e) {
    throw new Error(`Não consegui cadastrar os avisos em segundo plano. ${e.message}`);
  } finally {
    clearTimeout(prazo);
  }
  localStorage.setItem('night-push', '1');
  try {
    await fazer('push-testar');
    return { texto: 'Aparelho cadastrado. Pedi um aviso de teste. Confira se chegou.' };
  } catch (e) {
    throw new Error(`Aparelho cadastrado, mas o teste falhou. ${e.message}`);
  }
}

/** O código para apontar a câmera, desenhado aqui mesmo (o link nunca sai para outro site). */
function desenho(linhas) {
  const q = 4; const n = linhas.length + 2 * q; const c = h('canvas.qr', { width: n * 6, height: n * 6, role: 'img', 'aria-label': 'Código para abrir no celular' }); const g = c.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.fillStyle = '#000'; linhas.forEach((l, y) => [...l].forEach((x, i) => { if (x === '1') g.fillRect((i + q) * 6, (y + q) * 6, 6, 6); })); return c;
}
import { marca, alvoDoServidor } from './marcas.js';

function noCelular(c, pinta) {
  const mudar = (sim) => async () => { await fazer('celular-ligar', { sim }); await pinta(); };
  const link = (href, titulo) => h('a.b', { href, target: '_blank', rel: 'noopener noreferrer' }, titulo);
  const ajuda = {
    instalar: 'Instale o Tailscale no computador e no celular.',
    entrar: 'Abra o Tailscale e entre na mesma conta nos dois aparelhos.',
    https: 'Na página de DNS do Tailscale, ative o MagicDNS e os certificados HTTPS.',
    ocupado: 'Para ligar o painel, libere a porta 443 que outro serviço usa no Tailscale.',
    serve: 'Verifique se o Tailscale permite usar o Serve neste computador.',
    desligar: 'Abra o Tailscale para remover o encaminhamento do painel que já foi fechado.',
  };
  const senha = async () => {
    if (c.temSenha && !(await confirmar('Trocar a senha do celular?', 'Todos os aparelhos saem e você cria outra senha.', 'Trocar'))) return;
    const r = await fazer('celular-senha', { confirmou: c.temSenha });
    janela('Criar senha', [link(r.link, 'Criar senha'), h('button.b', { type: 'button', onclick: (x) => copiar(r.link, x.currentTarget) }, 'Copiar')]);
    await pinta();
  };
  return [
    c.erro ? h('p.selo.perguntar', ajuda[c.erro]) : c.endereco
      ? [h('p.sub', 'Com o Tailscale conectado, leia o QR no celular para entrar sem senha (um uso em 5 minutos).'), desenho(c.desenho), h('p.sub', c.endereco)]
      : h('p.sub', 'Ligue o acesso por HTTPS na sua rede privada do Tailscale.'),
    h('div.acoes',
      c.erro === 'instalar' ? link('https://tailscale.com/download', 'Baixar o Tailscale') : null,
      c.erro === 'https' ? link('https://console.tailscale.com/admin/dns', 'Abrir DNS do Tailscale') : null,
      c.ligado || c.erro ? acao('b', 'Tentar de novo', mudar(c.ligado)) : acao('b.forte', 'Ligar no celular', mudar(true)),
      c.ligado ? acao('b', 'Desligar', mudar(false)) : null,
      c.endereco ? acao('b', c.temSenha ? 'Trocar a senha' : 'Criar senha', senha) : null),
    c.aparelhos.length ? h('h3', 'Aparelhos conectados') : null,
    c.aparelhos.map(a => h('div.lin', h('span.lin-t', h('strong', a.nome), h('span.sub', new Date(a.desde).toLocaleString())),
      acao('b', 'Tirar', async () => {
        if (!(await confirmar('Tirar este aparelho?', 'Ele perde o acesso ao painel e aos avisos.', 'Tirar', true))) return;
        await fazer('celular-tirar', { id: a.id });
        await pinta();
      }))),
  ];
}

/** Quem mais entra neste DarkLune, e em quais grupos. */
function pessoas(g, pinta) {
  const mostrarLink = (nome, link) => janela(`Convite de ${nome}`, [h('p', `Mande este link para ${nome}. Vale 24 horas e uma vez só.`), h('div.em-linha', h('pre', link), h('button.b', { type: 'button', onclick: (x) => copiar(link, x.currentTarget) }, 'Copiar')), new URL(link).hostname.endsWith('.ts.net') ? h('p.sub', 'O endereço é do seu Tailscale: a pessoa também precisa estar na sua rede do Tailscale para abrir.') : null]);
  const escolher = (p) => { const nome = texto(p?.nome || '', { maxLength: 40, disabled: !!p }); const q = varias(p?.canais || [], g.grupos.map((x) => [x.id, x.nome, x.bots.map(nomeDe).join(', ')]));
    const j = janela(p ? p.nome : 'Convidar alguém', [campo('Nome', nome), h('div.campo', h('span', 'Entra em quais grupos'), q.e), h('p.sub', 'A pessoa lê esses grupos desde o começo, conversa com os bots deles e abre os arquivos desses bots. Cada pedido dela gasta do seu plano. Ela não vê o resto, não aprova nada e não usa as suas ferramentas nem a memória.'),
      h('div.acoes.fim', p ? acao('b.perigo', 'Tirar', async () => { if (!(await confirmar(`Tirar ${p.nome}?`, 'A pessoa para de entrar na hora. As mensagens dela ficam.', 'Tirar', true))) return null; const r = await fazer('pessoa-tirar', { id: p.id }); j.fechar(); pinta(); return r; }) : null,
        p ? acao('b', 'Link novo', async () => { if (p.entrou && !(await confirmar('Mandar um link novo?', 'A senha de agora deixa de valer e a pessoa cria outra.', 'Criar link'))) return; const r = await fazer('pessoa-link', { id: p.id }); j.fechar(); pinta(); mostrarLink(p.nome, r.link); }) : null,
        acao('b.forte', p ? 'Salvar' : 'Criar convite', async () => { const r = await fazer(p ? 'pessoa-mudar' : 'pessoa-convidar', { id: p?.id, nome: nome.value, canais: q.valores() }); j.fechar(); pinta(); if (r.link) mostrarLink(nome.value, r.link); return p ? r : null; }))]); if (!p) nome.focus(); };
  return h('section.quadro', h('div.quadro-t', h('h2', 'Pessoas'), g.pode && g.grupos.length ? acao('b', 'Convidar', () => escolher(null)) : null),
    !g.pode ? h('p.sub', 'Para convidar alguém, ligue "No celular" em "Avisos e celular" e crie a sua senha, ou use o DarkLune num servidor.') : !g.grupos.length ? h('p.sub', 'Crie um grupo primeiro: a pessoa entra só nos grupos que você escolher.') : g.pessoas.length ? null : h('p.sub', 'Só você entra. Convide alguém para um grupo e vocês conversam juntos com os bots.'),
    g.pessoas.map((p) => h('button.lin', { type: 'button', onclick: () => escolher(p) }, h('span.lin-t', h('strong', p.nome), h('span.sub', `${p.canais.map((c) => g.grupos.find((x) => x.id === c)?.nome).filter(Boolean).join(', ') || 'nenhum grupo'}${p.entrou ? '' : ', ainda não abriu o convite'}`)))));
}

const GENERO = [['', 'ainda não sei'], ['feminino', 'feminina'], ['masculino', 'masculina']];
/** Baixa a amostra de cada voz da conta e mede o tom: é o som que diz se ela é feminina ou masculina. */
async function conferirVozes() {
  const { vozes } = await fazer('vozes-da-conta'); const ctx = new AudioContext(); let n = 0;
  try {
    for (const x of vozes) try {
      const { som } = await fazer('voz-amostra', { url: x.amostra }); const a = await ctx.decodeAudioData(Uint8Array.from(atob(som), (c) => c.charCodeAt(0)).buffer);
      const hz = tomDoSom(a.getChannelData(0), a.sampleRate); if (hz) { await fazer('voz-tom', { voz: x.voz, hz }); n++; }
    } catch { /* uma amostra que falha não para as outras */ }
  } finally { ctx.close().catch(() => {}); }
  return { texto: n ? `Ouvi ${n} vozes.` : 'As amostras não vieram. Ligue para um bot uma vez: eu reconheço a voz dele pelo som.' };
}
/** O que o Dr. Lune mudou no próprio programa, com volta. */
function melhoriasNoCodigo(x, pinta) {
  const l = x.lista.filter((m) => m.entrouEm);
  return h('section.quadro', h('h2', 'O que ele melhorou no DarkLune'), h('p.sub', 'O Dr. Lune testa e revisa cada mudança. Você pode desfazer aqui.'), linhaDaObra(),
    l.length ? l.map((m) => h('div.lin', h('div.lin-t', h('details.aj-mudou', h('summary', semTraduzir(() => h('strong', tituloCurto(m.resumo)))), semTraduzir(() => h('p.sub', m.resumo))), h('span.sub', m.estado === 'desfeita' ? m.motivo ? 'Desfeita: o DarkLune não abriu com ela.' : 'Desfeita.' : quando(m.entrouEm))),
      m.estado === 'no-ar' ? acao('b.p', 'Desfazer', async () => { if (!(await confirmar('Desfazer esta melhoria?', 'Os arquivos voltam ao que eram. Vale quando você fechar e abrir o DarkLune.', 'Desfazer'))) return null; const r = await fazer('melhoria-desfazer', { id: m.id }); await pinta(); return r; }) : null))
      : h('p.sub', 'Nenhuma ainda.'));
}
/** Entra com o ChatGPT só para a voz. A aba abre já no clique: depois de esperar o servidor, o navegador bloquearia. */
let tentativaDaVoz = 0;
async function entrarNaVoz(pinta) {
  const tentativa = ++tentativaDaVoz;
  const aba = window.open('about:blank', '_blank');
  try { const r = await fazer('voz-entrar', {}); if (aba) aba.location = r.url; else location.href = r.url; } catch (e) { aba?.close(); throw e; }
  const ate = Date.now() + 5 * 60_000;
  const conferir = async () => {
    if (tentativa !== tentativaDaVoz) return;
    const x = await ler('vozes').catch(() => null);
    if (tentativa !== tentativaDaVoz) return;
    if (x?.direta || Date.now() >= ate || (x && !x.entrando)) {
      await pinta().catch((e) => recado(e.message, true));
      if (x?.direta) recado('Pronto. A voz direta está ligada.');
      else if (Date.now() >= ate) recado('O prazo para conferir o login da voz terminou. Confira o estado e tente novamente.', true);
      else recado('O login da voz terminou sem conectar. Tente novamente.', true);
      return;
    }
    setTimeout(conferir, 2000);
  };
  setTimeout(conferir, 2000);
  return { texto: 'Entre com a sua conta na aba que abriu.' };
}
function vozesDoTime(x, pinta) {
  const genero = (v) => x.vozes.find((y) => y.voz === v)?.genero; const nomeDaVoz = (v) => `${v.charAt(0).toUpperCase()}${v.slice(1)}${genero(v) ? `, ${genero(v) === 'feminino' ? 'feminina' : 'masculina'}` : ''}`;
  const ordem = [...x.vozes].sort((a, b) => a.voz.localeCompare(b.voz));
  return h('section.quadro', h('div.quadro-t', h('h2.titulo-servico', marca({ id: 'chatgpt' }), 'Voz')),
    x.direta ? h('div.lin', h('span.lin-t', h('strong', 'Voz direta ligada'), h('span.sub', 'A ligação vai deste navegador para o ChatGPT, sem abrir o Codex. Cada bot fala com a voz dele.')), acao('b.p', 'Sair', async () => { if (!(await confirmar('Desligar a voz direta?', 'As ligações voltam a passar pelo Codex, mais lentas.', 'Desligar'))) return null; await fazer('voz-sair', {}); await pinta(); return null; }))
      : !x.local ? h('div.aviso-voz', h('strong', x.entrando ? 'Login em andamento' : 'Voz direta desligada'), h('p', 'Entre com o ChatGPT pelo painel do computador.'))
      : h('div.aviso-voz', h('p', 'Entre com o ChatGPT uma vez para a ligação abrir mais rápido e cada bot falar com a própria voz. Hoje ela passa pelo Codex, que usa a voz da sua conta para todos.'), h('div.acoes', acao('b.forte', x.entrando ? 'Abrir o login de novo' : 'Entrar com o ChatGPT', () => entrarNaVoz(pinta))), h('p.sub', 'É o mesmo login do Codex, feito neste computador. A chave fica no cofre do DarkLune.')),
    h('h3', 'A voz de cada bot'), h('p.sub', 'As mudanças valem para a próxima ligação. Escolher a voz de outro bot troca as duas.'),
    h('div.vozes', x.bots.map((b) => h('label.voz-bot', avatar(app.bot(b.nome), 'p'), h('strong', nomeDe(b.nome)),
      escolha(b.voz || '', [...(b.voz ? [] : [['', 'escolha uma voz']]), ...ordem.map((v) => { const d = x.bots.find((y) => y.voz === v.voz && y.nome !== b.nome); return [v.voz, `${nomeDaVoz(v.voz)}${d ? ` (${nomeDe(d.nome)})` : ''}`]; })], { 'aria-label': `Voz de ${nomeDe(b.nome)}`, onchange: async (e) => { try { const r = await fazer('bot-voz', { bot: b.nome, voz: e.target.value }); if (r?.texto) recado(r.texto); } catch (er) { recado(er.message, true); } await pinta(); } })))),
    h('details', h('summary', 'Voz feminina ou masculina'), h('p.sub', 'O bot fala de si no gênero da voz. O DarkLune descobre pelo som na primeira ligação; se errar, corrija aqui.'),
      x.bots.filter((b) => b.voz).map((b) => h('div.lin', h('span.lin-t', h('strong', nomeDe(b.nome)), h('span.sub', nomeDaVoz(b.voz).split(',')[0])), escolha(b.genero || '', GENERO, { 'aria-label': `Gênero da voz de ${nomeDe(b.nome)}`, onchange: async (e) => {
        const el = e.currentTarget;
        el.disabled = true;
        try {
          await fazer('voz-genero', { voz: b.voz, genero: el.value });
          b.genero = el.value;
          await pinta();
        } catch (er) {
          el.value = b.genero || '';
          recado(er.message, true);
        } finally {
          el.disabled = false;
        }
      } }))),
      x.direta ? null : h('div.acoes', acao('b', 'Ouvir e conferir', async () => { const r = await conferirVozes(); await pinta(); return r; }))),
    x.direta ? null : [liga('Trocar a voz da minha conta durante a ligação', x.trocar, { onchange: async (e) => {
        const el = e.currentTarget;
        el.disabled = true;
        try {
          await fazer('vozes-trocar', { sim: el.checked });
          x.trocar = el.checked;
        } catch (er) {
          el.checked = x.trocar;
          recado(er.message, true);
        } finally {
          el.disabled = false;
        }
      } }).e,
      h('p.sub', 'Só para quem não entrou com o ChatGPT aqui. O DarkLune põe a voz do bot na sua conta quando a ligação abre e devolve a sua em seguida.')]);
}
/** Tamanho de disco como o Windows mostra: 1 GB = 1024 MB. */
const emDisco = (b) => { const [n, u] = b >= 1024 ** 4 ? [b / 1024 ** 4, 'TB'] : b >= 1024 ** 3 ? [b / 1024 ** 3, 'GB'] : [b / 1024 ** 2, 'MB']; return `${new Intl.NumberFormat(idioma() === 'en' ? 'en-US' : 'pt-BR', { maximumFractionDigits: n < 10 ? 1 : 0 }).format(n)} ${u}`; };
const espacoLivre = (d) => (d ? `${emDisco(d.livre)} livres de ${emDisco(d.total)} no disco onde ficam os seus dados.` : 'Não consegui ver o espaço livre do disco agora.');
/** Perguntar ao Windows leva alguns segundos: a tela abre sem esperar e a chave se acerta quando a resposta chega. */
function inicializacao() {
  const nota = h('p.sub', { role: 'status' }, 'Consultando o Windows…');
  const mostrar = (inicio) => {
    chave.checked = inicio === 'on';
    chave.disabled = inicio === 'erro';
    trocar(nota, inicio === 'erro' ? 'Não consegui consultar a inicialização do Windows.' :
      inicio === 'banco' ? 'O banco deste DarkLune foi definido só no terminal. Salve NIGHT_DATABASE_URL nas variáveis do Windows e tente de novo.' :
      inicio === 'bloqueado' ? 'O Windows desativou o atalho. Reative o DarkLune nos aplicativos de inicialização do Windows.' :
        'O DarkLune inicia minimizado quando você entra no Windows.');
  };
  const { e, i: chave } = liga('Abrir junto com o computador', false, { disabled: true, onchange: async () => {
    chave.disabled = true;
    try { mostrar((await fazer('iniciar-com-windows', { ligar: chave.checked })).inicio); }
    catch (err) { chave.checked = !chave.checked; chave.disabled = false; recado(err.message, true); }
  } });
  ler('ajustes', { geral: '1' }).then((d) => mostrar(d.inicio), () => mostrar('erro'));
  return h('section.quadro', h('h2', 'Inicialização'), e, nota);
}

export async function ajustes(v, [rota] = []) {
  const assuntos = [
    ['contas', 'Contas', 'equipe'], ['modelos', 'Modelos', 'ritmo'], ['rotinas', 'Rotinas', 'rotinas'],
    ['whatsapp', 'WhatsApp', 'fio'], ['avisos', 'Avisos e celular', 'sino'], ['geral', 'Geral', 'ajustes'], ['dados', 'Dados', 'arquivos'],
  ];
  const assunto = assuntos.find(([id]) => id === rota);
  const atual = assunto?.[0] || 'contas';
  const conteudo = h('div.aj-conteudo');
  const nav = h('nav.aj-assuntos', { 'aria-label': 'Ajustes' }, assuntos.map(([id, nome, desenho]) =>
    h('a', { href: '#/ajustes/' + id, 'aria-current': atual === id ? 'page' : null }, icone(desenho), nome, icone('volta'))));
  trocar(v, h('div.aj-pagina', { class: assunto ? 'aj-aberta' : '' },
    cabeca('Ajustes'), h('a.aj-volta', { href: '#/ajustes' }, icone('volta'), 'Ajustes'),
    h('div.aj-corpo', nav, conteudo)));
  if (atual === 'rotinas') return rotinas(conteudo);
  if (assunto) conteudo.append(h('h1.aj-nome', assunto[1]));
  const quadros = h('div.estreita');
  conteudo.append(quadros);
  if (atual === 'whatsapp') { quadros.append(whatsapp()); return; }
  const acesso = h('div');
  const pinta = async () => {
    const [d, e, mem, cel, gente, vozes, codigo, quem] = await Promise.all([
      ler('ajustes'), atual === 'dados' && estado(), atual === 'dados' && ler('memorias', { bot: '' }),
      atual === 'avisos' && ler('celular'), atual === 'contas' && ler('pessoas'), atual === 'modelos' && ler('vozes'),
      atual === 'dados' && ler('melhorias'), ['contas', 'modelos'].includes(atual) && ler('contas'),
    ]);
    const tema = document.documentElement.dataset.tema || 'escuro'; const temIa = new Set(d.ias.map((i) => i.id));
    const ia = (p) => { const nome = texto(p.nome || '', { maxLength: 80 }); const url = texto(p.url || '', { type: 'url' }); const modelo = texto(p.modelo || '', { placeholder: 'nome do modelo no serviço' }); const chave = texto('', { type: 'password', autocomplete: 'off', placeholder: p.temChave ? 'já guardada' : '' }); const reforca = liga('Pode reforçar a copy dos bots', p.reforca === true);
      const conta = h('p', { role: 'status' });
      let idSalvo = p.id;
      let criar = p.temChave === undefined;
      const salvar = async () => {
        const n = nome.value.trim();
        if (!n) throw new Error('Escreva o nome da IA.');
        const id = idSalvo || n.toLowerCase().normalize('NFD').replace(/[^a-z0-9]+/g, '-').replace(/^[^a-z]+|-+$/g, '').slice(0, 30);
        if (!/^[a-z][a-z0-9-]{1,30}$/.test(id)) throw new Error('Escolha um nome válido com pelo menos duas letras ou números.');
        const r = await fazer('ia-salvar', { id, criar, nome: n, url: url.value, modelo: modelo.value, chave: chave.value, reforca: reforca.i.checked });
        idSalvo = id;
        criar = false;
        await pinta();
        return { ...r, id };
      };
      const j = janela(p.nome || 'Outra IA', [h('p.sub', `${p.dica || ''} O uso é cobrado na sua conta nesse serviço, fora dos seus planos do Claude e do ChatGPT.`), p.id ? null : campo('Nome', nome), p.id && p.id !== 'propria' ? null : campo('Endereço', url, 'Compatível com a API da Anthropic.'), campo('Modelo', modelo), campo('Chave', chave, 'Fica no cofre. Ninguém vê, nem o bot.'), reforca.e, h('p.sub', 'Ligado, um bot com a copy pronta pede a ela 3 versões mais fortes, e você vê como vieram. Sai deste computador só a copy, o que ele sabe do produto e as copys que você já escolheu.'), conta, h('div.acoes.fim', p.temChave !== undefined ? acao('b', 'Tirar', async () => { const r = await fazer('ia-tirar', { id: p.id }); j.fechar(); await pinta(); return r; }) : null, acao('b', 'Salvar e testar', async () => { conta.textContent = 'Testando…'; try { const { id } = await salvar(); conta.textContent = (await fazer('ia-testar', { id })).texto; } catch (e) { conta.textContent = `Não ligou: ${e.message}`; } }), acao('b.forte', 'Salvar', async () => { const r = await salvar(); j.fechar(); return r; }))]); };
    const cofre = () => { const nome = texto('', { maxLength: 80, placeholder: 'Login da loja' }); const site = texto('', { placeholder: 'loja.com.br' }); const valor = texto('', { type: 'password', autocomplete: 'off' }); const q = varias([], [['todos', 'todos'], ...d.bots.map((b) => [b, b])]); const j = janela('Guardar no cofre', [campo('Nome', nome, 'É por este nome que o bot pede.'), campo('Site em que pode ser usada', site), campo('Senha ou valor', valor), h('div.campo', h('span', 'Quem pode usar'), q.e), h('div.acoes.fim', acao('b.forte', 'Guardar', async () => { const r = await fazer('cofre-por', { nome: nome.value, site: site.value, valor: valor.value, bots: q.valores() }); j.fechar(); await pinta(); return r; }))]); };
    const meuNome = texto(app.resumo.dono || '', { maxLength: 40, autocomplete: 'given-name' });
    const chrome = atual === 'contas' && ['127.0.0.1', 'localhost'].includes(location.hostname) ? await fazer('chrome') : null;
    const [acessos, modelos] = quem ? contas(quem, pinta) : [];
    trocar(quadros,
      atual === 'contas' && [
      acessos, pessoas(gente, pinta),
      chrome?.codigo ? h('section.quadro',
        h('div.quadro-t', h('h2', 'Chrome'), acao('b', 'Atualizar', async () => { await pinta(); })),
        h('strong', chrome.ligada ? 'Extensão ligada' : 'Extensão desligada'),
        h('ol', h('li', 'Abra chrome://extensions e ative o modo do desenvolvedor.'),
          h('li', 'Clique em “Carregar sem compactação” e selecione a pasta extensao do DarkLune.'),
          h('li', 'Abra a extensão DarkLune, informe o código e clique em Ligar.')),
        h('p.sub', 'Código de uso único, válido por 5 minutos.'),
        h('div.em-linha', h('pre', chrome.codigo), h('button.b', { type: 'button', onclick: x => copiar(chrome.codigo, x.currentTarget) }, 'Copiar'))) : null,
      ],
      atual === 'geral' && [
      d.inicio && !window.aoRecorte && inicializacao(),
      h('section.quadro', h('h2', 'Seu nome'), h('div.em-linha', meuNome, acao('b', 'Salvar', async () => { await fazer('comeco-nome', { nome: meuNome.value }); await resumo(); return { texto: 'Os bots vão usar esse nome.' }; })), h('p.sub', 'É como o DarkLune e os bots chamam você.')),
      h('section.quadro', h('h2', 'Idioma'), h('div.varias', IDIOMAS.map(([id, n]) => h('label.ficha-op', h('input', { type: 'radio', name: 'idioma', checked: idioma() === id, onchange: async () => {
        const anterior = idioma();
        const radios = [...document.querySelectorAll('input[name="idioma"]')];
        radios.forEach((r) => { r.disabled = true; });
        try {
          await fazer('idioma', { idioma: id });
          localStorage.setItem('night-idioma', id);
          location.reload();
        } catch (e) {
          radios.forEach((r, i) => { r.checked = IDIOMAS[i]?.[0] === anterior; });
          recado(e.message, true);
        } finally {
          radios.forEach((r) => { r.disabled = false; });
        }
      } }), h('span', n)))), h('p.sub', 'A tela e as respostas dos bots.')),
      h('section.quadro', h('h2', 'Aparência'), h('div.varias', [['escuro', 'Preto'], ['claro', 'Claro']].map(([id, n]) => h('label.ficha-op', h('input', { type: 'radio', name: 'tema', checked: tema === id, onchange: () => { document.documentElement.dataset.tema = id; localStorage.setItem('night-tema', id); } }), h('span', n))))),
      ],
      atual === 'avisos' && [
      h('section.quadro', h('h2', 'Avisos neste aparelho'), h('p.sub', 'Quando um bot termina, pergunta algo ou precisa do seu sim.'), h('div.acoes', acao('b.forte', 'Ligar avisos aqui', async () => { try { return await ligarAvisos(d.push); } finally { await pinta().catch((e) => recado(e.message, true)); } }), d.aparelhos ? h('span.sub', `${d.aparelhos} aparelho${d.aparelhos > 1 ? 's cadastrados' : ' cadastrado'}`) : null)),
      h('section.quadro', h('h2.titulo-servico', cel ? marca({ id: 'tailscale' }) : null, 'No celular'), cel ? trocar(acesso, noCelular(cel, pinta)) : [h('p', 'Abra este endereço no navegador do celular, entre com a sua senha e escolha "Adicionar à tela de início".'), h('div.em-linha', h('pre', location.origin), h('button.b', { type: 'button', onclick: (x) => copiar(location.origin, x.currentTarget) }, 'Copiar'))]),
      ],
      atual === 'modelos' && [
      modelos, vozesDoTime(vozes, pinta),
      h('section.quadro', h('h2', 'Outras IAs'), h('p.sub', 'Opcionais, cobradas por uso no serviço de cada uma. Os bots não precisam delas para trabalhar.'), d.ias.map((i) => h('button.lin.com-marca', { type: 'button', onclick: () => ia({ ...i, dica: d.iasProntas.find((x) => x.id === i.id)?.dica }) }, h('span.marca-estado', marca(d.iasProntas.find((x) => x.id === i.id && x.url === i.url) || alvoDoServidor(i)), h('span.estado', { class: i.temChave ? 'ok' : 'falta' })), h('span.lin-t', h('strong', i.nome), h('span.sub', i.temChave ? `${i.modelo} · chave guardada` : 'falta a chave')))),
        h('div.chips', d.iasProntas.filter((i) => !temIa.has(i.id)).map((i) => h('button.chip', { type: 'button', onclick: () => ia(i) }, marca(i), i.nome.split(' (')[0])), h('button.chip', { type: 'button', onclick: () => ia({}) }, 'Outro endereço'))),
      ],
      atual === 'dados' && [
        d.local && acao('b', 'Copiar diagnóstico', async b => {
          const r = await fetch('/api/casa/saude', { cache: 'no-store' });
          const { diagnostico } = await r.json();
          if (!diagnostico) throw new Error('Não consegui ler o diagnóstico.');
          await copiar(diagnostico, b);
        }),
      codigo.impede && !codigo.lista.length ? null : melhoriasNoCodigo(codigo, pinta),
      h('section.quadro', h('div.quadro-t', h('h2', 'Cofre'), acao('b', 'Guardar senha', cofre)), h('p.sub', 'O navegador do bot preenche sem ele ver o valor, e só no site que você disser.'), d.cofre.map((c) => h('div.lin', h('span.lin-t', h('strong', c.nome), h('span.sub', `${c.site}, ${c.bots.map(nomeDe).join(', ') || 'ninguém usa'}`)), acao('b.p', 'Apagar', async () => { if (!(await confirmar(`Apagar ${c.nome} do cofre?`, 'Não dá para desfazer.', 'Apagar', true))) return; const r = await fazer('cofre-tirar', { nome: c.nome }); await pinta(); return r; })))),
      h('section.quadro', h('h2', 'O que todos os bots sabem'), listaDeMemorias(mem.filter((m) => !m.bot), '', pinta)),
      h('section.quadro', h('h2', 'Seus dados'), h('p', espacoLivre(d.disco)), h('p.sub', 'Um zip com bots, conversas, documentos, tarefas, memória e arquivos. Senhas e logins ficam de fora.'), h('div.acoes', h('a.b', { href: '/api/casa/copia', download: true }, 'Baixar cópia'))),
      h('details.quadro', h('summary', 'Conexões'), e.conexoes.map((c) => h('div.lin.com-marca', h('span.marca-estado', marca({ id: c.agente || c.id, nome: c.nome }), h('span.estado', { class: c.ok ? 'ok' : 'falta' })), h('span.lin-t', h('strong', c.nome), h('span.sub', c.detalhe))))),
      e.openbot?.tarefas?.length || e.openbot?.relatos?.length ? h('details.quadro', h('summary', 'OpenBot'), e.openbot.tarefas.map((t) => h('div.lin', h('span.lin-t', h('strong', t.agente), h('span.sub', t.texto), t.resposta ? h('span', t.resposta) : null))), e.openbot.relatos.map((r) => h('div.lin', h('span.lin-t', h('strong', r.tela), h('span.sub', r.texto)), h('span.sub', quando(r.em))))) : null,
      document.querySelector('meta[name=night-sair]').content ? h('section.quadro', h('form', { method: 'post', action: '/sair' }, h('button.b', 'Sair deste aparelho'))) : null,
      ]);
  };
  await pinta();
  return { ouvir(e) {
    if (e.tipo === 'mudou' && e.o === 'celular' && acesso.isConnected) {
      ler('celular').then(c => trocar(acesso, noCelular(c, pinta))).catch(err => recado(err.message, true));
    }
  } };
}
export { app, resumo, avatar, recado };
