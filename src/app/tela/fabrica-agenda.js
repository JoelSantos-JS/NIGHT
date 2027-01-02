// A agenda da fábrica: dias à frente, o pacote pronto na hora e o que cada vídeo rendeu. Quem posta é o dono.
import { gasto, milhar, minutos, nota } from './fabrica.js';

export const REDES = { youtube: 'YouTube', instagram: 'Instagram', facebook: 'Facebook', tiktok: 'TikTok' };
const chave = (d) => [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((x) => String(x).padStart(2, '0')).join('-');
/** Os próximos dias, com os posts de cada um. Depois do último dia só entram os que têm post. */
export function porDia(posts, agora, dias = 14) {
  const saida = new Map();
  for (let i = 0; i < dias; i++) { const d = new Date(agora); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() + i); saida.set(chave(d), []); }
  for (const p of posts) { const k = chave(new Date(p.quando)); if (!saida.has(k)) saida.set(k, []); saida.get(k).push(p); }
  return [...saida].sort(([a], [b]) => a.localeCompare(b)).map(([dia, l]) => ({ dia, posts: l }));
}
/** Valor do campo de data e hora, no relógio deste computador. */
export const paraCampo = (iso) => { const d = new Date(iso); return `${chave(d)}T${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };

export async function agenda(v, topo) {
  const n = await import('./nucleo.js');
  const { h, ler, fazer, trocar, acao, icone, iconeBtn, campo, texto, area, escolha, liga, janela, menu, semTraduzir, vazio, recado, hora, copiar } = n;
  const literal = (tag, valor, p) => semTraduzir(() => h(tag, p || null, valor));
  const corpo = h('div.fb');
  let d = null, vivo = true, vez = 0, aberta = null;
  trocar(v, topo(n, 'agenda', acao('b.forte', 'Encher a agenda', encher)), corpo);

  async function atualizar() {
    const minha = ++vez;
    try { const r = await ler('fabrica-agenda'); if (vivo && minha === vez) { d = r; pintar(); } }
    catch (e) { if (vivo && minha === vez) trocar(corpo, vazio('Não abriu.', e.message, acao('b', 'Tentar de novo', atualizar))); }
  }
  const agir = async (nome, x) => { const r = await fazer(nome, x); await atualizar(); return r; };
  const video = (id) => d.videos.find((x) => x.id === id);
  const endereco = (x, mais = '') => `/api/casa/fabrica-video?id=${encodeURIComponent(x.id)}${mais}`;
  const marca = (r) => literal('span', REDES[r], { class: 'fb-rede ' + r });
  const extenso = (k) => new Date(k + 'T12:00').toLocaleDateString(document.documentElement.lang.startsWith('en') ? 'en' : 'pt-BR', { weekday: 'short', day: 'numeric', month: 'short' });

  async function encher() {
    const { propostas } = await fazer('fabrica-agenda-propor', {});
    if (!propostas.length) return void recado(d.videos.some((x) => x.estado === 'pronto') ? 'Não há vídeo ou horário livre nos próximos 14 dias.' : 'Aprove um vídeo primeiro. Só os prontos entram.', true);
    const fica = new Set(propostas);
    aberta = janela('Encher a agenda', (fechar) => [h('p.sub', 'Nada é postado. Na hora, o DarkLune avisa e entrega o pacote pronto.'), h('ol.fb-fila', propostas.map((p) => {
      const i = h('input', { type: 'checkbox', checked: true, onchange: (e) => { if (e.target.checked) fica.add(p); else fica.delete(p); } });
      return h('li', h('label.fb-linha', i, h('div', literal('strong', p.titulo), h('span.sub', literal('span', extenso(paraCampo(p.quando).slice(0, 10))), ', ', hora(p.quando))), marca(p.rede)));
    })), h('div.acoes.fim', acao('b.forte', 'Marcar estes', async () => { if (fica.size) await agir('fabrica-agenda-marcar', { posts: [...fica] }); fechar(); }))]);
  }
  function editar(p, x) {
    const rede = escolha(p?.rede || 'youtube', Object.entries(REDES)), quando = h('input', { type: 'datetime-local', value: paraCampo(p?.quando || Date.now() + 3600_000) });
    const titulo = texto(p?.titulo ?? x.titulo, { maxlength: 100 }), legenda = area(p?.legenda ?? '', { rows: 5, maxlength: 2200, placeholder: 'Vazio, o DarkLune põe o título e as hashtags.' }), erro = h('p.fb-erro', { role: 'alert' });
    aberta = janela(p ? 'Mudar post' : 'Marcar post', (fechar) => [h('div.fb-par', p ? null : campo('Rede', rede), campo('Dia e hora', quando)), campo('Título', titulo), campo('Legenda', legenda), erro, h('div.acoes.fim', acao('b.forte', 'Salvar', async () => {
      const q = quando.value ? new Date(quando.value).toISOString() : '';
      try {
        if (p) await agir('fabrica-agenda-mudar', { id: p.id, ...(q !== new Date(paraCampo(p.quando)).toISOString() || p.estado !== 'marcado' ? { quando: q } : {}), titulo: titulo.value, legenda: legenda.value });
        else await agir('fabrica-agenda-marcar', { posts: [{ video: x.id, rede: rede.value, quando: q, titulo: titulo.value, legenda: legenda.value }] });
        fechar();
      } catch (e) { trocar(erro, e.message); }
    }))]);
  }
  function postei(p) {
    const link = texto('', { type: 'url', placeholder: 'https://' }), erro = h('p.fb-erro', { role: 'alert' });
    aberta = janela('Já postei', (fechar) => [campo('Link do post', link, 'Com ele o DarkLune lê as visualizações depois.'), erro, h('div.acoes.fim', acao('b.forte', 'Salvar', async () => { try { await agir('fabrica-agenda-postei', { id: p.id, link: link.value }); fechar(); } catch (e) { trocar(erro, e.message); } }))]);
    link.focus();
  }
  function digitar(p) {
    const c = ['views', 'curtidas', 'comentarios'].map(() => texto('', { type: 'number', min: 0, inputMode: 'numeric' })), erro = h('p.fb-erro', { role: 'alert' });
    aberta = janela('Anotar números', (fechar) => [campo('Visualizações', c[0]), h('div.fb-par', campo('Curtidas', c[1]), campo('Comentários', c[2])), erro, h('div.acoes.fim', acao('b.forte', 'Salvar', async () => { try { await agir('fabrica-numeros', { id: p.id, views: c[0].value, curtidas: c[1].value, comentarios: c[2].value }); fechar(); } catch (e) { trocar(erro, e.message); } }))]);
  }
  const tirar = (p) => ({ texto: 'Tirar da agenda', fn: () => agir('fabrica-agenda-tirar', { id: p.id }) });
  function cartaoHora(p) {
    const x = video(p.video);
    return h('article.fb-pede.com-tela', x ? h('div.fb-tela', { class: x.formato === 'deitado' ? 'deitada' : '' }, h('video', { controls: true, playsInline: true, preload: 'metadata', src: endereco(x, '#t=1.2') })) : null, h('div.fb-lado', marca(p.rede), literal('h3', p.titulo),
      h('p', p.estado === 'perdido' ? 'A hora passou com o DarkLune fechado. Poste agora ou marque outro dia.' : 'Está na hora de postar.'), literal('pre', p.legenda, { class: 'fb-legenda' }),
      h('div.acoes', x ? h('a.b', { href: endereco(x, '&baixar=1') }, 'Baixar') : null, acao('b', 'Copiar título', () => copiar(p.titulo)), acao('b', 'Copiar legenda', () => copiar(p.legenda)), acao('b.forte', 'Já postei', () => postei(p)), acao('b.lk', 'Mudar o dia', () => editar(p)))));
  }
  const item = (p) => h('li', h('time', hora(p.quando)), marca(p.rede), literal('strong', p.titulo), p.estado === 'marcado' ? iconeBtn('pontos', 'Mais opções', (b) => { menu(b, [{ texto: 'Mudar', fn: () => editar(p) }, { texto: 'Já postei', fn: () => postei(p) }, tirar(p)]); }) : h('span.sub', p.estado === 'postado' ? 'Postado' : 'Esperando você'));
  function postado(p) {
    const r = d.desempenho[p.id], x = video(p.video);
    return h('li.fb-linha', h('div', h('span', marca(p.rede), ' ', literal('strong', p.titulo)), h('span.sub', r ? [milhar(r.views), ' ', 'visualizações'] : 'Sem números ainda', x && gasto(x.tempos) ? [' · ', 'levou', ' ', minutos(gasto(x.tempos))] : null, x?.consumo ? [' · ', milhar(x.consumo.tokens), ' ', 'tokens'] : null), p.erro ? h('span.fb-erro', p.erro) : null),
      r?.nota ? h('span.fb-nota', nota(r.nota)) : null, h('a.b.p', { href: p.link, target: '_blank', rel: 'noreferrer' }, 'Abrir'), iconeBtn('pontos', 'Mais opções', (b) => { menu(b, [d.leNumeros && { texto: 'Ler os números agora', fn: () => agir('fabrica-numeros', { id: p.id }) }, { texto: 'Anotar números', fn: () => digitar(p) }]); }));
  }
  function metas() {
    return h('details.fb-secao', h('summary', 'Redes e horários'), h('div.fb-metas', Object.entries(d.metas).map(([r, m]) => {
      const l = liga(REDES[r], m.ligada), t = texto(m.horarios.join(', '), { 'aria-label': `Horários ${REDES[r]}` });
      const salva = () => agir('fabrica-agenda-meta', { rede: r, ligada: l.i.checked, horarios: t.value }).catch((e) => { recado(e.message, true); return atualizar(); });
      l.i.onchange = salva; t.onchange = salva;
      return h('div', semTraduzir(() => l.e), t);
    })));
  }
  function pintar() {
    if (v.querySelector('.fb-metas :focus')) return;
    const pede = d.posts.filter((p) => p.estado === 'na-hora' || p.estado === 'perdido'), foram = d.posts.filter((p) => p.estado === 'postado').reverse(), aberto = v.querySelector('details.fb-secao')?.open;
    const livres = d.videos.filter((x) => x.estado === 'pronto' && !d.posts.some((p) => p.video === x.id)), m = metas();
    m.open = !!aberto;
    trocar(corpo,
      h('div.fb-cobertura', d.cobertura.filter((c) => c.ligada || c.marcados).map((c) => h('div', marca(c.rede), h('span', c.ate ? ['Coberto até', ' ', literal('strong', extenso(paraCampo(c.ate).slice(0, 10)))] : 'Nada marcado'), h('span.sub', String(c.marcados), ' ', c.marcados === 1 ? 'post' : 'posts')))),
      pede.length ? h('section.fb-secao', h('div.bloco-t', h('h2', 'Precisa de você', h('small', String(pede.length)))), pede.map(cartaoHora)) : null,
      h('section.fb-secao', h('div.bloco-t', h('h2', 'Próximos 14 dias')), h('ol.fb-dias', porDia(d.posts.filter((p) => p.estado === 'marcado'), d.agora).map(({ dia, posts }) => h('li', { class: posts.length ? '' : 'livre' }, literal('time', extenso(dia), { dateTime: dia }), posts.length ? h('ul', posts.map(item)) : h('span.sub', 'Livre'))))),
      livres.length ? h('section.fb-secao', h('div.bloco-t', h('h2', 'Prontos sem data', h('small', String(livres.length)))), h('ol.fb-fila', livres.map((x) => h('li.fb-linha', h('div', literal('strong', x.titulo)), acao('b.p', 'Marcar', () => editar(null, x)))))) : null,
      foram.length ? h('section.fb-secao', h('div.bloco-t', h('h2', 'Postados', h('small', String(foram.length)))), h('p.sub', 'A nota compara com os seus outros vídeos na mesma rede, a partir de 5 medidos.'), d.pararAte ? h('p.fb-aviso', 'O site pediu uma pausa. O DarkLune espera algumas horas.') : null, h('ol.fb-fila', foram.map(postado))) : null, m);
  }
  await atualizar();
  return { ouvir(e) { if (e.tipo === 'mudou' && e.o === 'fabrica') return atualizar(); }, reconectar: atualizar, sair() { vivo = false; aberta?.fechar(); } };
}
