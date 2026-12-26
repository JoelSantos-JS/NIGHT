import { LOGOS } from './logos.js';

export const APELIDOS = {
  'elevenlabs-chave': 'elevenlabs', 'eleven labs': 'elevenlabs',
  kimi: 'moonshotai', moonshot: 'moonshotai', 'moonshot ai': 'moonshotai',
  codex: 'openai', chatgpt: 'openai', 'chat gpt': 'openai', whisper: 'openai', 'open ai': 'openai',
  anthropic: 'claude', 'claude code': 'claude', gemini: 'googlegemini', 'google gemini': 'googlegemini',
  agenda: 'googlecalendar', calendar: 'googlecalendar', 'google agenda': 'googlecalendar', 'google calendar': 'googlecalendar',
  drive: 'googledrive', 'google drive': 'googledrive', sheets: 'googlesheets', planilhas: 'googlesheets',
  'google sheets': 'googlesheets', 'google planilhas': 'googlesheets', 'google analytics': 'googleanalytics',
  chrome: 'googlechrome', 'google chrome': 'googlechrome', 'mercado pago': 'mercadopago',
  'hugging face': 'huggingface', 'deep seek': 'deepseek', 'open router': 'openrouter',
  'mini max': 'minimax', postgres: 'postgresql', mongo: 'mongodb', 'mongo db': 'mongodb',
  twitter: 'x', 'whats app': 'whatsapp', 'tik tok': 'tiktok', 'you tube': 'youtube',
  'git hub': 'github', 'git lab': 'gitlab', 'woo commerce': 'woocommerce',
};

// Domínios do serviço. Os endereços de hospedagem dos clientes ficam de fora.
export const DOMINIOS = {
  'elevenlabs.io': 'elevenlabs', 'canva.com': 'canva', 'notion.com': 'notion', 'notion.so': 'notion',
  'linear.app': 'linear', 'github.com': 'github', 'githubcopilot.com': 'github',
  'stripe.com': 'stripe', 'sentry.io': 'sentry', 'sentry.dev': 'sentry',
  'vercel.com': 'vercel', 'supabase.com': 'supabase', 'netlify.com': 'netlify',
  'gmail.com': 'gmail', 'googlemail.com': 'gmail', 'mail.google.com': 'gmail', 'gmail.googleapis.com': 'gmail',
  'claude.ai': 'claude', 'claude.com': 'claude', 'anthropic.com': 'claude',
  'openai.com': 'openai', 'chatgpt.com': 'openai', 'deepseek.com': 'deepseek', 'tailscale.com': 'tailscale',
  'drive.google.com': 'googledrive', 'drive.googleapis.com': 'googledrive',
  'calendar.google.com': 'googlecalendar', 'calendar.googleapis.com': 'googlecalendar',
  'sheets.google.com': 'googlesheets', 'sheets.googleapis.com': 'googlesheets',
  'analytics.google.com': 'googleanalytics', 'analytics.googleapis.com': 'googleanalytics',
  'chrome.google.com': 'googlechrome', 'gemini.google.com': 'googlegemini',
  'generativelanguage.googleapis.com': 'googlegemini',
  'instagram.com': 'instagram', 'shopify.com': 'shopify', 'slack.com': 'slack',
  'trello.com': 'trello', 'airtable.com': 'airtable', 'figma.com': 'figma',
  'hubspot.com': 'hubspot', 'zapier.com': 'zapier', 'make.com': 'make', 'n8n.io': 'n8n',
  'mercadopago.com': 'mercadopago', 'mercadopago.com.br': 'mercadopago',
  'whatsapp.com': 'whatsapp', 'whatsapp.net': 'whatsapp', 'wa.me': 'whatsapp',
  'telegram.org': 'telegram', 't.me': 'telegram', 'discord.com': 'discord', 'discord.gg': 'discord',
  'youtube.com': 'youtube', 'youtu.be': 'youtube', 'facebook.com': 'facebook',
  'meta.com': 'meta', 'tiktok.com': 'tiktok', 'x.com': 'x', 'twitter.com': 'x',
  'asana.com': 'asana', 'clickup.com': 'clickup', 'todoist.com': 'todoist',
  'mailchimp.com': 'mailchimp', 'paypal.com': 'paypal', 'cloudflare.com': 'cloudflare',
  'postgresql.org': 'postgresql', 'mongodb.com': 'mongodb', 'firebase.google.com': 'firebase',
  'jira.com': 'jira', 'atlassian.com': 'atlassian', 'gitlab.com': 'gitlab',
  'dropbox.com': 'dropbox', 'spotify.com': 'spotify', 'moonshot.ai': 'moonshotai',
  'moonshot.cn': 'moonshotai', 'kimi.com': 'moonshotai', 'kimi.ai': 'moonshotai',
  'qwen.ai': 'qwen', 'minimax.io': 'minimax', 'minimaxi.com': 'minimax',
  'openrouter.ai': 'openrouter', 'perplexity.ai': 'perplexity', 'huggingface.co': 'huggingface',
  'wordpress.org': 'wordpress', 'woocommerce.com': 'woocommerce', 'replicate.com': 'replicate',
  'resend.com': 'resend', 'twilio.com': 'twilio', 'zoho.com': 'zoho', 'zohomail.com': 'zoho',
  'zoho.eu': 'zoho', 'obsidian.md': 'obsidian', 'docker.com': 'docker',
};

// Nestes serviços, outros subdomínios podem pertencer a clientes.
export const HOSTS = {
  'google.com': 'google', 'www.google.com': 'google', 'google.com.br': 'google', 'www.google.com.br': 'google',
  'accounts.google.com': 'google', 'apis.google.com': 'google', 'www.googleapis.com': 'google',
  'wordpress.com': 'wordpress', 'www.wordpress.com': 'wordpress', 'public-api.wordpress.com': 'wordpress',
  'atlassian.net': 'atlassian', 'mcp.atlassian.com': 'atlassian',
  'supabase.co': 'supabase', 'vercel.app': 'vercel', 'netlify.app': 'netlify',
  'github.io': 'github', 'gitlab.io': 'gitlab', 'notion.site': 'notion',
};

// Quando a cor original some em um dos fundos, o par é [escuro, claro].
export const CORES = {
  canva: ['#00c4cc', '#007b82'], linear: ['#818cf8', '#565bc7'],
  stripe: ['#8b83ff', '#635bff'], sentry: ['#c5a8ef', '#633b91'],
  supabase: ['#3ecf8e', '#087d50'], netlify: ['#00c7b7', '#007b72'],
  gmail: ['#ff6b60', '#c93127'], claude: ['#d97757', '#ad482b'],
  deepseek: ['#739cff', '#315de0'], googledrive: ['#53c889', '#137942'],
  googlecalendar: ['#76a7ff', '#1967d2'], googlesheets: ['#34a853', '#188038'],
  instagram: ['#ff6194', '#c2185b'], shopify: ['#95bf47', '#547b17'],
  slack: ['#e798da', '#611f69'], trello: ['#4da6ff', '#0065b8'],
  airtable: ['#ffbf00', '#946000'], figma: ['#ff7952', '#c43c16'],
  hubspot: ['#ff7a59', '#b83f20'], zapier: ['#ff7043', '#c63800'],
  make: ['#d879ff', '#8e00b8'], n8n: ['#ff6d80', '#c62748'],
  mercadopago: ['#47c0ff', '#006da3'], whatsapp: ['#25d366', '#087d40'],
  telegram: ['#38bdf8', '#0075aa'], discord: ['#8791ff', '#4854d8'],
  youtube: ['#ff4949', '#d50000'], facebook: ['#5a9bff', '#0866d8'],
  meta: ['#5a9bff', '#0064e0'], google: ['#76a7ff', '#1967d2'],
  asana: ['#ff7184', '#c6294b'], clickup: ['#a787ff', '#6d35d9'],
  todoist: ['#ff6b61', '#c5352b'], mailchimp: ['#ffe01b', '#866300'],
  paypal: ['#59baff', '#003087'], cloudflare: ['#f38020', '#aa4a00'],
  postgresql: ['#74a9d8', '#336791'], mongodb: ['#47a248', '#24752d'],
  firebase: ['#ffca28', '#a65a00'], googleanalytics: ['#f9ab00', '#995300'],
  jira: ['#579dff', '#0052cc'], atlassian: ['#579dff', '#0052cc'],
  gitlab: ['#fc6d26', '#ba3b00'], dropbox: ['#579dff', '#0061ff'],
  spotify: ['#1ed760', '#087d39'], googlechrome: ['#76a7ff', '#1967d2'],
  qwen: ['#978aff', '#5c43cc'], minimax: ['#ff7184', '#c6294b'],
  perplexity: ['#54c6c9', '#147479'], huggingface: ['#ffd21e', '#926000'],
  googlegemini: ['#8ab4f8', '#1967d2'], wordpress: ['#55b5df', '#21759b'],
  woocommerce: ['#b494e8', '#7f54b3'], twilio: ['#ff6174', '#d01b35'],
  zoho: ['#ef6c65', '#ba2925'], obsidian: ['#ab89ff', '#7040ca'],
  docker: ['#4ba6ff', '#0865c5'],
};

const limpar = (s) => typeof s === 'string' ? s.trim().toLowerCase().replace(/\s+/g, ' ') : '';
const exata = (s) => Object.hasOwn(LOGOS, s) ? s : Object.hasOwn(APELIDOS, s) ? APELIDOS[s] : null;
const semLogo = new Set(['higgsfield', 'composio', 'glm', 'z.ai', 'zai', 'yahoo', 'outlook', 'ollama']);
const soInteiro = new Set(['make', 'x', 'meta', 'linear', 'notion', 'drive', 'agenda', 'calendar', 'sheets', 'planilhas', 'chrome', 'mongo', 'twitter']);

const nomes = new Map();
for (const [chave, [nome]] of Object.entries(LOGOS)) {
  nomes.set(chave, chave);
  nomes.set(limpar(nome), chave);
}
for (const [apelido, chave] of Object.entries(APELIDOS)) nomes.set(apelido, chave);

function peloNome(nome) {
  const n = limpar(nome);
  if (!n) return null;
  if (nomes.has(n)) return nomes.get(n);
  const palavras = n.match(/[\p{L}\p{N}]+/gu) || [];
  if (semLogo.has(palavras[0]) || /^z\.ai(?:\s|$)/.test(n)) return null;
  for (let i = 0; i < palavras.length; i++) {
    for (let tamanho = Math.min(3, palavras.length - i); tamanho; tamanho--) {
      const parte = palavras.slice(i, i + tamanho).join(' ');
      const chave = nomes.get(parte);
      if (chave && !soInteiro.has(parte) && !soInteiro.has(chave) && (parte.length > 3 || parte === 'n8n')) return chave;
    }
  }
  return null;
}

function peloEndereco(valor, aceitaSemProtocolo = false) {
  if (typeof valor !== 'string' || !valor.trim()) return null;
  const s = valor.trim();
  if (/[\s\\]/.test(s)) return null;
  let u;
  try {
    if (/^https?:\/\//i.test(s)) u = new URL(s);
    else if (aceitaSemProtocolo && /^[a-z0-9.-]+(?:\:\d+)?(?:[/?#]|$)/i.test(s)) u = new URL(`https://${s}`);
    else return null;
  } catch { return null; }
  if (u.username || u.password) return null;
  const host = u.hostname.replace(/\.$/, '');
  if (!host || host.split('.').some((x) => !/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(x))) return null;
  if (Object.hasOwn(HOSTS, host)) return HOSTS[host];
  if (host === 'docs.google.com' && /^\/spreadsheets(?:\/|$)/.test(u.pathname)) return 'googlesheets';
  const partes = host.split('.');
  for (let i = 0; i < partes.length - 1; i++) {
    const dominio = partes.slice(i).join('.');
    if (Object.hasOwn(DOMINIOS, dominio)) return DOMINIOS[dominio];
  }
  return null;
}

export function chaveDaMarca({ id, nome, url, site } = {}) {
  const codigo = limpar(id);
  if (semLogo.has(codigo)) return null;
  const chave = exata(codigo);
  if (chave) return chave;
  if (url) return peloEndereco(url);
  if (site) return peloEndereco(site, true);
  return peloNome(nome);
}

// O nome publicado serve só para a letra. O site declarado não prova onde o app roda.
export function alvoDoServidor(c) {
  return { url: c.comando ? undefined : c.url, inicial: c.nome };
}

export function alvoDoConector(c, catalogo) {
  const original = catalogo.find((x) => x.id === c.id);
  if (original && c.comando && original.comando && c.comando === original.comando &&
      JSON.stringify(c.args || []) === JSON.stringify(original.args || [])) {
    return { id: original.id, inicial: c.nome };
  }
  if (original && !c.comando && original.url && c.url === original.url) return { id: original.id, url: c.url, inicial: c.nome };
  return alvoDoServidor(c);
}

export function alvoDoCorreio(endereco) {
  const s = typeof endereco === 'string' ? endereco.trim() : '';
  const dominio = /^[^@\s]+@([a-z0-9.-]+)$/i.exec(s)?.[1];
  return { site: dominio, inicial: s };
}

export function marca(alvo = {}, classe = '') {
  const chave = chaveDaMarca(alvo);
  const el = document.createElement('span');
  el.className = `marca servico${classe ? ` ${classe}` : ''}`;
  el.setAttribute('aria-hidden', 'true');
  if (!chave || !Object.hasOwn(LOGOS, chave)) {
    el.classList.add('letra');
    const nome = String(alvo.inicial || alvo.nome || alvo.id || '').trim();
    el.textContent = Array.from(nome)[0]?.toUpperCase() || '?';
    return el;
  }
  const cor = CORES[chave];
  if (cor) {
    const [escuro, claro] = Array.isArray(cor) ? cor : [cor, cor];
    el.style.setProperty('--cor', escuro);
    el.style.setProperty('--cor-clara', claro);
  }
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'currentColor');
  svg.setAttribute('focusable', 'false');
  const path = document.createElementNS(ns, 'path');
  path.setAttribute('d', LOGOS[chave][1]);
  svg.append(path);
  el.append(svg);
  return el;
}
