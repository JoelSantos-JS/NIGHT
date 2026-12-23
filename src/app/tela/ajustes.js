// Gasto, avisos e ajustes.
import { h, ler, fazer, estado, acao, liga, avatar, cabeca, campo, texto, escolha, varias, janela, quando, mil, vazio, confirmar, copiar, recado, trocar, nomeDe } from './nucleo.js';
import { app, resumo } from './app.js';
import { IDIOMAS, idioma } from './idioma.js';
import { listaDeMemorias } from './equipe.js';
import { tomDoSom } from './tom.js';

const NOMES = { chat: 'Conversa com o DarkLune', pesquisa: 'Pesquisa', 'pesquisa-pc': 'Pesquisa no computador', juiz: 'Conferência das entregas', escolha: 'Escolher quem responde', transcricao: 'Vídeos', 'resumo-conversa': 'Resumo das conversas' };
const novos = (l) => Math.max(0, l.entrada - l.cache) + l.saida;

export async function gasto(v) {
  let dias = 14;
  const pinta = async () => {
    const d = await ler('gasto', { dias }); const lista = Array.from({ length: dias }, (_, i) => { const x = new Date(); x.setDate(x.getDate() - (dias - 1 - i)); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`; });
    const porDia = new Map(lista.map((x) => [x, 0])); const quem = new Map();
    for (const l of d) { if (porDia.has(l.dia)) porDia.set(l.dia, porDia.get(l.dia) + novos(l)); const q = quem.get(l.origem) || { n: 0, vezes: 0, cache: 0, entrada: 0 }; q.n += novos(l); q.vezes += l.chamadas; q.cache += l.cache; q.entrada += l.entrada; quem.set(l.origem, q); }
    const total = [...porDia.values()].reduce((a, b) => a + b, 0); const max = Math.max(1, ...porDia.values()); const dm = (x) => `${Number(x.slice(8))}/${Number(x.slice(5, 7))}`; const linhas = [...quem.entries()].sort((a, b) => b[1].n - a[1].n); const maior = Math.max(1, ...linhas.map(([, q]) => q.n));
    trocar(v, cabeca('Gasto', 'Tokens novos: o que pesa no limite do seu plano. O que veio do cache fica de fora.', escolha(dias, [[7, '7 dias'], [14, '14 dias'], [30, '30 dias']], { 'aria-label': 'Período', onchange: (e) => { dias = Number(e.target.value); pinta(); } })),
      total ? [h('p.numero', mil(total), h('span.sub', ` tokens em ${dias} dias, ${mil(Math.round(total / dias))} por dia`)),
        h('div.barras', { role: 'img', 'aria-label': `Gasto por dia. Maior dia: ${mil(max)} tokens.` }, [...porDia.entries()].map(([x, n], i) => h('div', { title: `${dm(x)}: ${mil(n)} tokens` }, h('b', n === max ? mil(n) : ''), h('i', { style: { height: `${n ? Math.max(1.5, (100 * n) / max) : 0}%` } }), h('small', dias <= 14 || i % 5 === 0 ? dm(x) : '')))),
        h('div.tabela', h('table', h('thead', h('tr', h('th', 'Quem'), h('th.n', 'Tokens'), h('th', ''), h('th.n', 'Vezes'), h('th.n', 'Do cache'))), h('tbody', linhas.map(([o, q]) => h('tr', h('td', o.startsWith('bot:') ? h('a', { href: `#/bot/${o.slice(4)}` }, nomeDe(o.slice(4))) : NOMES[o] || o), h('td.n', mil(q.n)), h('td.barra-t', h('i', { style: { width: `${(100 * q.n) / maior}%` } })), h('td.n', String(q.vezes)), h('td.n', q.entrada ? `${Math.round((100 * q.cache) / q.entrada)}%` : '0%'))))))] : vazio('Nada medido nesse período.', 'Cada chamada ao Claude e ao Codex passa a contar aqui.'));
  };
  await pinta();
}

const vaiPara = (o) => (!o || o === 'inicio' ? '#/inicio' : o.startsWith('arquivo:') ? `#/arquivo/${o.slice(8)}` : `#/conversa/${encodeURIComponent(o)}`);
export async function avisos(v) {
  const pinta = async () => { const l = await ler('avisos'); const n = l.filter((a) => !a.lidoEm).length;
    trocar(v, cabeca('Avisos', n ? `${n} novo${n > 1 ? 's' : ''}` : 'Tudo lido.', n ? acao('b', 'Marcar tudo como lido', async () => { await fazer('avisos-ler'); await pinta(); }) : null, h('a.b', { href: '#/ajustes' }, 'Receber no celular')),
      l.length ? h('div.lista', l.map((a) => h('a.lin', { href: vaiPara(a.onde), class: a.lidoEm ? 'lida' : '', onclick: () => { if (!a.lidoEm) fazer('avisos-ler', { id: a.id }).catch(() => {}); } }, h('span.estado', { class: a.lidoEm ? '' : 'novo' }), h('span.lin-t', h('strong', a.titulo.replace(/^[\w-]+(?= )/, (n) => (app.resumo.bots.some((b) => b.nome === n) ? nomeDe(n) : n))), a.texto ? h('span.sub.duas-l', a.texto) : null), h('span.sub.dir', quando(a.criadoEm))))) : vazio('Nenhum aviso.', 'Quando um bot terminar, perguntar algo ou precisar do seu sim, aparece aqui.')); };
  await pinta(); return { ouvir: (e) => { if (e.tipo === 'mudou' && e.o === 'avisos') pinta().catch(() => {}); } };
}

const chaveB = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
async function ligarAvisos(publica) {
  if (!('Notification' in window)) throw new Error('Este navegador não mostra avisos. No iPhone, antes adicione o DarkLune à tela de início.');
  if (await Notification.requestPermission() !== 'granted') throw new Error('O navegador não deu permissão para avisos. Libere nas configurações do site.');
  // No computador, com o DarkLune aberto, o aviso sai da própria página; o push serve para o celular e para o DarkLune num servidor.
  if (!window.isSecureContext || !('PushManager' in window) || navigator.userAgent.includes('Electron')) return { texto: 'Avisos ligados enquanto o DarkLune estiver aberto aqui.' };
  const reg = await navigator.serviceWorker.ready;
  try { const i = await reg.pushManager.getSubscription() || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: chaveB(publica) }); await fazer('push-ligar', { inscricao: i.toJSON() }); localStorage.setItem('night-push', '1'); await fazer('push-testar'); return { texto: 'Ligado. Mandei um aviso de teste.' }; } catch { return { texto: 'Avisos ligados enquanto o DarkLune estiver aberto aqui.' }; }
}

/** O código para apontar a câmera, desenhado aqui mesmo (o link nunca sai para outro site). */
function desenho(linhas) {
  const q = 4; const n = linhas.length + 2 * q; const c = h('canvas.qr', { width: n * 6, height: n * 6, role: 'img', 'aria-label': 'Código para abrir no celular' }); const g = c.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.fillStyle = '#000'; linhas.forEach((l, y) => [...l].forEach((x, i) => { if (x === '1') g.fillRect((i + q) * 6, (y + q) * 6, 6, 6); })); return c;
}
function noCelular(c, pinta) {
  const mudar = (sim) => async () => { await fazer('celular-ligar', { sim }); await pinta(); };
  if (!c.ligado) return [h('p.sub', c.rede ? 'O Tailscale está ligado neste computador. Ligue aqui e abra o DarkLune no celular, de qualquer lugar, com a sua senha.' : 'Com o Tailscale (grátis), o celular abre o DarkLune deste computador de qualquer lugar, com a sua senha. Instale o Tailscale aqui e no celular, entre com a mesma conta nos dois e ligue.'), h('div.acoes', acao('b.forte', 'Ligar no celular', mudar(true)))];
  return [c.erro ? h('p.selo.perguntar', `Ligado, mas ${c.erro}.`) : [h('p.sub', c.temSenha ? 'Com o Tailscale ligado no celular, aponte a câmera e entre com a sua senha.' : 'Com o Tailscale ligado no celular, aponte a câmera e crie a sua senha. Este código vale uma vez, por 24 horas.'), desenho(c.desenho), h('p.sub', c.endereco)],
    h('div.acoes', c.erro ? acao('b.forte', 'Tentar de novo', mudar(true)) : null, acao('b', 'Desligar', mudar(false)), c.temSenha ? acao('b', 'Trocar a senha', async () => { if (!(await confirmar('Trocar a senha do celular?', 'Todos os aparelhos saem. Aparece um código novo para criar outra senha.', 'Trocar'))) return; await fazer('celular-senha'); await pinta(); }) : null)];
}

/** Quem mais entra neste DarkLune, e em quais grupos. */
function pessoas(g, pinta) {
  const mostrarLink = (nome, link) => janela(`Convite de ${nome}`, [h('p', `Mande este link para ${nome}. Vale 24 horas e uma vez só.`), h('div.em-linha', h('pre', link), h('button.b', { type: 'button', onclick: (x) => copiar(link, x.currentTarget) }, 'Copiar')), /\/\/100\./.test(link) ? h('p.sub', 'O endereço é do seu Tailscale: a pessoa também precisa estar na sua rede do Tailscale para abrir.') : null]);
  const escolher = (p) => { const nome = texto(p?.nome || '', { maxLength: 40, disabled: !!p }); const q = varias(p?.canais || [], g.grupos.map((x) => [x.id, x.nome, x.bots.join(', ')]));
    const j = janela(p ? p.nome : 'Convidar alguém', [campo('Nome', nome), h('div.campo', h('span', 'Entra em quais grupos'), q.e), h('p.sub', 'A pessoa lê esses grupos desde o começo, conversa com os bots deles e abre os arquivos desses bots. Cada pedido dela gasta do seu plano. Ela não vê o resto, não aprova nada e não usa as suas ferramentas nem a memória.'),
      h('div.acoes.fim', p ? acao('b.perigo', 'Tirar', async () => { if (!(await confirmar(`Tirar ${p.nome}?`, 'A pessoa para de entrar na hora. As mensagens dela ficam.', 'Tirar', true))) return null; const r = await fazer('pessoa-tirar', { id: p.id }); j.fechar(); pinta(); return r; }) : null,
        p ? acao('b', 'Link novo', async () => { if (p.entrou && !(await confirmar('Mandar um link novo?', 'A senha de agora deixa de valer e a pessoa cria outra.', 'Criar link'))) return; const r = await fazer('pessoa-link', { id: p.id }); j.fechar(); pinta(); mostrarLink(p.nome, r.link); }) : null,
        acao('b.forte', p ? 'Salvar' : 'Criar convite', async () => { const r = await fazer(p ? 'pessoa-mudar' : 'pessoa-convidar', { id: p?.id, nome: nome.value, canais: q.valores() }); j.fechar(); pinta(); if (r.link) mostrarLink(nome.value, r.link); return p ? r : null; }))]); if (!p) nome.focus(); };
  return h('section.quadro', h('div.quadro-t', h('h2', 'Pessoas'), g.pode && g.grupos.length ? acao('b', 'Convidar', () => escolher(null)) : null),
    !g.pode ? h('p.sub', 'Para convidar alguém, ligue "No celular" aqui em cima e crie a sua senha, ou use o DarkLune num servidor.') : !g.grupos.length ? h('p.sub', 'Crie um grupo primeiro: a pessoa entra só nos grupos que você escolher.') : g.pessoas.length ? null : h('p.sub', 'Só você entra. Convide alguém para um grupo e vocês conversam juntos com os bots.'),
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
  return h('section.quadro', h('h2', 'O que ele melhorou no DarkLune'), h('p.sub', 'O Dr. Lune conserta o próprio programa numa cópia, testa e mostra para você. Só entra com o seu sim.'),
    l.length ? l.map((m) => h('div.lin', h('span.lin-t', h('strong', m.resumo), h('span.sub', m.estado === 'desfeita' ? m.motivo ? 'Desfeita: o DarkLune não abriu com ela.' : 'Desfeita.' : quando(m.entrouEm))),
      m.estado === 'no-ar' ? acao('b.p', 'Desfazer', async () => { if (!(await confirmar('Desfazer esta melhoria?', 'Os arquivos voltam ao que eram. Vale quando você fechar e abrir o DarkLune.', 'Desfazer'))) return null; const r = await fazer('melhoria-desfazer', { id: m.id }); await pinta(); return r; }) : null))
      : h('p.sub', 'Nenhuma ainda.'));
}
function vozesDoTime(x, pinta) {
  return h('section.quadro', h('div.quadro-t', h('h2', 'Vozes do time'), acao('b', 'Ouvir e conferir', async () => { const r = await conferirVozes(); await pinta(); return r; })), h('p.sub', 'Uma voz para cada bot, e ele fala de si no gênero dela.'),
    x.bots.map((b) => h('div.lin', avatar(app.bot(b.nome), 'p'), h('span.lin-t', h('strong', nomeDe(b.nome)), h('span.sub', b.voz ? `voz ${b.voz}` : 'voz padrão', b.divide.length ? `, a mesma de ${b.divide.map(nomeDe).join(', ')}` : '')),
      b.voz ? escolha(b.genero || '', GENERO, { 'aria-label': `Voz de ${nomeDe(b.nome)}`, onchange: async (e) => { await fazer('voz-genero', { voz: b.voz, genero: e.target.value }); await pinta(); } }) : null)),
    liga('Uma voz para cada bot no Codex novo', x.trocar, { onchange: (e) => fazer('vozes-trocar', { sim: e.target.checked }).catch((er) => recado(er.message, true)) }).e,
    h('p.sub', 'O Codex novo fala com a voz escolhida na sua conta do ChatGPT. Ligado, o DarkLune troca essa escolha por um instante quando a ligação abre e devolve a sua em seguida.'));
}
export async function ajustes(v) {
  const pinta = async () => {
    const [d, e, mem, cel] = await Promise.all([ler('ajustes'), estado(), ler('memorias', { bot: '' }), ler('celular')]); const [gente, vozes, codigo] = await Promise.all([ler('pessoas'), ler('vozes'), ler('melhorias')]);
    const tema = document.documentElement.dataset.tema || 'escuro'; const temIa = new Set(d.ias.map((i) => i.id));
    const ia = (p) => { const nome = texto(p.nome || '', { maxLength: 80 }); const url = texto(p.url || '', { type: 'url' }); const modelo = texto(p.modelo || '', { placeholder: 'nome do modelo no serviço' }); const chave = texto('', { type: 'password', autocomplete: 'off', placeholder: p.temChave ? 'já guardada' : '' }); const reforca = liga('Pode reforçar a copy dos bots', p.temChave === undefined ? p.id === 'deepseek' : p.reforca);
      const conta = h('p', { role: 'status' }); const salvar = async () => { const n = nome.value || p.nome; const id = p.id || n.toLowerCase().normalize('NFD').replace(/[^a-z0-9]+/g, '-').replace(/^[^a-z]+|-+$/g, '').slice(0, 30); const r = await fazer('ia-salvar', { id, nome: n, url: url.value, modelo: modelo.value, chave: chave.value, reforca: reforca.i.checked }); await pinta(); return { ...r, id }; };
      const j = janela(p.nome || 'Outra IA', [h('p.sub', `${p.dica || ''} O uso é cobrado na sua conta nesse serviço, fora dos seus planos do Claude e do ChatGPT.`), p.id ? null : campo('Nome', nome), p.id && p.id !== 'propria' ? null : campo('Endereço', url, 'Compatível com a API da Anthropic.'), campo('Modelo', modelo), campo('Chave', chave, 'Fica no cofre. Ninguém vê, nem o bot.'), reforca.e, h('p.sub', 'Ligado, um bot com a copy pronta pede a ela 3 versões mais fortes, e você vê como vieram. Sai deste computador só a copy, o que ele sabe do produto e as copys que você já escolheu.'), conta, h('div.acoes.fim', p.temChave !== undefined ? acao('b', 'Tirar', async () => { const r = await fazer('ia-tirar', { id: p.id }); j.fechar(); await pinta(); return r; }) : null, acao('b', 'Salvar e testar', async () => { conta.textContent = 'Testando…'; try { const { id } = await salvar(); conta.textContent = (await fazer('ia-testar', { id })).texto; } catch (e) { conta.textContent = `Não ligou: ${e.message}`; } }), acao('b.forte', 'Salvar', async () => { const r = await salvar(); j.fechar(); return r; }))]); };
    const cofre = () => { const nome = texto('', { maxLength: 80, placeholder: 'Login da loja' }); const site = texto('', { placeholder: 'loja.com.br' }); const valor = texto('', { type: 'password', autocomplete: 'off' }); const q = varias([], [['todos', 'todos'], ...d.bots.map((b) => [b, b])]); const j = janela('Guardar no cofre', [campo('Nome', nome, 'É por este nome que o bot pede.'), campo('Site em que pode ser usada', site), campo('Senha ou valor', valor), h('div.campo', h('span', 'Quem pode usar'), q.e), h('div.acoes.fim', acao('b.forte', 'Guardar', async () => { const r = await fazer('cofre-por', { nome: nome.value, site: site.value, valor: valor.value, bots: q.valores() }); j.fechar(); await pinta(); return r; }))]); };
    const meuNome = texto(app.resumo.dono || '', { maxLength: 40, autocomplete: 'given-name' });
    trocar(v, cabeca('Ajustes'), h('div.estreita',
      h('section.quadro', h('h2', 'Seu nome'), h('div.em-linha', meuNome, acao('b', 'Salvar', async () => { await fazer('comeco-nome', { nome: meuNome.value }); await resumo(); return { texto: 'Os bots vão usar esse nome.' }; })), h('p.sub', 'É como o DarkLune e os bots chamam você.')),
      h('section.quadro', h('h2', 'Idioma'), h('div.varias', IDIOMAS.map(([id, n]) => h('label.ficha-op', h('input', { type: 'radio', name: 'idioma', checked: idioma() === id, onchange: async () => { localStorage.setItem('night-idioma', id); await fazer('idioma', { idioma: id }); location.reload(); } }), h('span', n)))), h('p.sub', 'A tela e as respostas dos bots.')),
      h('section.quadro', h('h2', 'Aparência'), h('div.varias', [['escuro', 'Preto'], ['claro', 'Claro']].map(([id, n]) => h('label.ficha-op', h('input', { type: 'radio', name: 'tema', checked: tema === id, onchange: () => { document.documentElement.dataset.tema = id; localStorage.setItem('night-tema', id); } }), h('span', n))))),
      h('section.quadro', h('h2', 'Avisos neste aparelho'), h('p.sub', 'Quando um bot termina, pergunta algo ou precisa do seu sim.'), h('div.acoes', acao('b.forte', 'Ligar avisos aqui', () => ligarAvisos(d.push)), d.aparelhos ? h('span.sub', `${d.aparelhos} aparelho${d.aparelhos > 1 ? 's' : ''} recebendo`) : null)),
      h('section.quadro', h('h2', 'No celular'), location.protocol === 'https:' ? [h('p', 'Abra este endereço no navegador do celular, entre com a sua senha e escolha "Adicionar à tela de início".'), h('div.em-linha', h('pre', location.origin), h('button.b', { type: 'button', onclick: (x) => copiar(location.origin, x.currentTarget) }, 'Copiar'))] : cel ? noCelular(cel, pinta) : null),
      vozesDoTime(vozes, pinta),
      codigo.impede && !codigo.lista.length ? null : melhoriasNoCodigo(codigo, pinta),
      pessoas(gente, pinta),
      h('section.quadro', h('h2', 'Quem pensa'), e.conexoes.filter((c) => /Claude|Codex/.test(c.nome)).map((c) => h('div.lin', h('span.estado', { class: c.ok ? 'ok' : 'falta' }), h('span.lin-t', h('strong', c.nome), h('span.sub', c.detalhe)))), d.ias.map((i) => h('button.lin', { type: 'button', onclick: () => ia({ ...i, dica: d.iasProntas.find((x) => x.id === i.id)?.dica }) }, h('span.estado', { class: i.temChave ? 'ok' : 'falta' }), h('span.lin-t', h('strong', i.nome), h('span.sub', i.temChave ? i.modelo : 'falta a chave')))),
        h('div.chips', d.iasProntas.filter((i) => !temIa.has(i.id)).map((i) => h('button.chip', { type: 'button', onclick: () => ia(i) }, i.nome.split(' (')[0])), h('button.chip', { type: 'button', onclick: () => ia({}) }, 'Outro endereço'))),
      h('section.quadro', h('div.quadro-t', h('h2', 'Cofre'), acao('b', 'Guardar senha', cofre)), h('p.sub', 'O navegador do bot preenche sem ele ver o valor, e só no site que você disser.'), d.cofre.map((c) => h('div.lin', h('span.lin-t', h('strong', c.nome), h('span.sub', `${c.site}, ${c.bots.join(', ') || 'ninguém usa'}`)), acao('b.p', 'Apagar', async () => { if (!(await confirmar(`Apagar ${c.nome} do cofre?`, 'Não dá para desfazer.', 'Apagar', true))) return; const r = await fazer('cofre-tirar', { nome: c.nome }); await pinta(); return r; })))),
      h('section.quadro', h('h2', 'O que todos os bots sabem'), listaDeMemorias(mem.filter((m) => !m.bot), '', pinta)),
      h('section.quadro', h('h2', 'Seus dados'), h('p.sub', 'Um zip com bots, conversas, documentos, tarefas, memória e arquivos. Senhas e logins ficam de fora.'), h('div.acoes', h('a.b', { href: '/api/casa/copia', download: true }, 'Baixar cópia'))),
      h('details.quadro', h('summary', 'Conexões'), e.conexoes.map((c) => h('div.lin', h('span.estado', { class: c.ok ? 'ok' : 'falta' }), h('span.lin-t', h('strong', c.nome), h('span.sub', c.detalhe))))),
      e.openbot?.tarefas?.length || e.openbot?.relatos?.length ? h('details.quadro', h('summary', 'OpenBot'), e.openbot.tarefas.map((t) => h('div.lin', h('span.lin-t', h('strong', t.agente), h('span.sub', t.texto), t.resposta ? h('span', t.resposta) : null))), e.openbot.relatos.map((r) => h('div.lin', h('span.lin-t', h('strong', r.tela), h('span.sub', r.texto)), h('span.sub', quando(r.em))))) : null,
      document.querySelector('meta[name=night-sair]').content ? h('section.quadro', h('form', { method: 'post', action: '/sair' }, h('button.b', 'Sair deste aparelho'))) : null));
  };
  await pinta();
}
export { app, resumo, avatar, recado };
