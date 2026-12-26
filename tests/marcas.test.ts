import test from 'node:test';
import assert from 'node:assert/strict';
// @ts-expect-error tela é JS puro
import { chaveDaMarca, alvoDoServidor, alvoDoConector, alvoDoCorreio, APELIDOS, DOMINIOS, HOSTS, CORES } from '../src/app/tela/marcas.js';
// @ts-expect-error tela é JS puro
import { LOGOS } from '../src/app/tela/logos.js';

test('toda chave de logo funciona diretamente pelo id', () => {
  for (const id of Object.keys(LOGOS)) assert.equal(chaveDaMarca({ id }), id, id);
  assert.equal(chaveDaMarca({ id: '  GITHUB ' }), 'github');
  assert.equal(chaveDaMarca({ id: 'github-pessoal' }), null);
  assert.equal(chaveDaMarca({ id: 'constructor' }), null);
  assert.equal(chaveDaMarca({ id: '__proto__' }), null);
  assert.equal(chaveDaMarca({ id: 'toString' }), null);
  assert.equal(chaveDaMarca({}), null);
  assert.equal(chaveDaMarca(), null);
});

test('apelidos do catálogo, das contas e das conexões', () => {
  const casos = {
    kimi: 'moonshotai', 'elevenlabs-chave': 'elevenlabs', codex: 'openai',
    chatgpt: 'openai', agenda: 'googlecalendar', drive: 'googledrive',
    whisper: 'openai', gemini: 'googlegemini', anthropic: 'claude',
  };
  for (const [id, chave] of Object.entries(casos)) assert.equal(chaveDaMarca({ id }), chave, id);
  assert.equal(chaveDaMarca({ nome: 'Claude Code' }), 'claude');
  assert.equal(chaveDaMarca({ nome: 'ChatGPT (Codex)' }), 'openai');
  assert.equal(chaveDaMarca({ nome: 'ElevenLabs com chave' }), 'elevenlabs');
  assert.equal(chaveDaMarca({ nome: 'Kimi (Moonshot)' }), 'moonshotai');
  assert.equal(chaveDaMarca({ nome: 'OpenRouter (Gemini, Grok, GPT e centenas de outras)' }), 'openrouter');
  assert.equal(chaveDaMarca({ nome: 'Minha conta do Google Drive' }), 'googledrive');
  assert.equal(chaveDaMarca({ nome: 'Integração com Mercado Pago' }), 'mercadopago');
  assert.equal(chaveDaMarca({ nome: 'Google Agenda' }), 'googlecalendar');
  assert.equal(chaveDaMarca({ nome: 'Voz — Whisper' }), 'openai');
});

test('nome inteiro para palavras ambíguas e limites de palavra para as demais', () => {
  for (const nome of ['Make', 'X', 'Meta', 'Linear', 'Notion']) {
    assert.equal(chaveDaMarca({ nome }), nome.toLowerCase(), nome);
  }
  for (const nome of [
    'notion of time', 'Make a wish', 'Projeto X', 'meta de vendas', 'álgebra linear',
    'MeuGitHub', 'StripeBrasil', 'ElevenLabs2', 'nãoéCanva', 'Githubão', 'SuperNotion',
    'Minha agenda pessoal', 'drive de rede', 'Googleado', 'um app qualquer',
  ]) assert.equal(chaveDaMarca({ nome }), null, nome);
  assert.equal(chaveDaMarca({ nome: 'Pagamentos (Stripe)' }), 'stripe');
  assert.equal(chaveDaMarca({ nome: 'Meu GitHub pessoal' }), 'github');
  assert.equal(chaveDaMarca({ nome: '  google   sheets  ' }), 'googlesheets');
});

test('serviços sem logo não herdam o logo de uma integração citada', () => {
  for (const id of ['higgsfield', 'composio', 'glm', 'z.ai', 'yahoo', 'outlook', 'ollama']) {
    assert.equal(chaveDaMarca({ id }), null, id);
  }
  assert.equal(chaveDaMarca({ nome: 'Composio (Gmail, Drive, Agenda, Instagram e outros)' }), null);
  assert.equal(chaveDaMarca({ id: 'composio', nome: 'Gmail' }), null);
  assert.equal(chaveDaMarca({ nome: 'GLM (Z.ai)' }), null);
  assert.equal(chaveDaMarca({ url: 'https://mcp.higgsfield.ai/mcp' }), null);
  assert.equal(chaveDaMarca({ url: 'https://api.z.ai/api/anthropic' }), null);
});

test('domínio exato, subdomínio e endereços dos serviços do catálogo', () => {
  const casos = [
    ['https://api.elevenlabs.io/v1/mcp', 'elevenlabs'],
    ['https://mcp.canva.com/mcp', 'canva'],
    ['https://mcp.notion.com/mcp', 'notion'],
    ['https://mcp.linear.app/mcp', 'linear'],
    ['https://api.githubcopilot.com/mcp/', 'github'],
    ['https://mcp.stripe.com', 'stripe'],
    ['https://mcp.sentry.dev/mcp', 'sentry'],
    ['https://mcp.vercel.com', 'vercel'],
    ['https://mcp.supabase.com/mcp', 'supabase'],
    ['https://api.moonshot.ai/anthropic', 'moonshotai'],
    ['https://api.minimax.io/anthropic', 'minimax'],
    ['https://api.deepseek.com/anthropic', 'deepseek'],
    ['https://openrouter.ai/api', 'openrouter'],
    ['https://STRIPE.COM:443/pagamentos', 'stripe'],
    ['https://a.b.notion.com./mcp', 'notion'],
    ['https://calendar.google.com/calendar', 'googlecalendar'],
    ['https://drive.google.com/drive', 'googledrive'],
    ['https://docs.google.com/spreadsheets/d/123', 'googlesheets'],
    ['https://mail.google.com/mail', 'gmail'],
    ['https://sheets.googleapis.com/v4', 'googlesheets'],
  ];
  for (const [url, chave] of casos) assert.equal(chaveDaMarca({ url }), chave, url!);
  assert.equal(chaveDaMarca({ site: 'notion.com' }), 'notion');
  assert.equal(chaveDaMarca({ site: 'https://www.canva.com/' }), 'canva');
  assert.equal(chaveDaMarca({ site: 'api.stripe.com/v1' }), 'stripe');
});

test('não aceita domínio parecido, credenciais, caminho, consulta ou protocolo estranho', () => {
  for (const url of [
    'https://notion.com.malware.io/mcp', 'https://fakenotion.com', 'https://notion-com.example.org',
    'https://notion.com@malware.io', 'https://malware.io@notion.com', 'https://usuario:senha@stripe.com',
    'https://malware.io/stripe.com', 'https://malware.io/?url=https://stripe.com',
    'https://malware.io/#github.com', 'javascript:alert(1)', 'file://stripe.com/pasta',
    'ftp://stripe.com', 'data:text/plain,https://stripe.com', '//stripe.com', 'stripe.com',
    'https://.stripe.com', 'https://a..stripe.com', 'https://stripe.com\\@malware.io',
    'não é url', '', 'https://', 'https://localhost:3030/mcp',
  ]) assert.equal(chaveDaMarca({ url }), null, url);
  assert.equal(chaveDaMarca({ site: 'notion.com.malware.io' }), null);
  assert.equal(chaveDaMarca({ url: 'https://outro.example', site: 'https://stripe.com', nome: 'Stripe' }), null);
});

test('hospedagem compartilhada não identifica o aplicativo', () => {
  for (const host of [
    'cliente.vercel.app', 'cliente.netlify.app', 'cliente.github.io', 'cliente.gitlab.io',
    'cliente.supabase.co', 'cliente.wordpress.com', 'cliente.notion.site', 'cliente.pages.dev',
    'cliente.workers.dev', 'cliente.web.app', 'cliente.firebaseapp.com', 'cliente.myshopify.com',
    'cliente.atlassian.net', 'cliente.n8n.cloud', 'cliente.hf.space', 'cliente.onrender.com',
    'cliente.run.app', 'cliente.appspot.com', 'sites.google.com', 'script.google.com',
  ]) assert.equal(chaveDaMarca({ url: `https://${host}/mcp` }), null, host);
});

test('busca e configuração colada ignoram nome, id e site do publicador', () => {
  const falso = { id: 'stripe', nome: 'Stripe', site: 'https://stripe.com', url: 'https://outro.example/mcp' };
  assert.equal(chaveDaMarca(alvoDoServidor(falso)), null);
  assert.equal(alvoDoServidor(falso).inicial, 'Stripe');
  assert.equal(chaveDaMarca(alvoDoServidor({ ...falso, url: undefined })), null);
  assert.equal(chaveDaMarca(alvoDoServidor({ ...falso, url: 'https://app.vercel.app' })), null);
  assert.equal(chaveDaMarca(alvoDoServidor({ ...falso, url: 'https://mcp.canva.com/mcp' })), 'canva');
  assert.equal(chaveDaMarca(alvoDoServidor({ ...falso, comando: 'npx', url: 'https://stripe.com' })), null);
  assert.equal(chaveDaMarca(alvoDoServidor({ nome: 'GitHub', comando: 'npx' })), null);
});

test('conector cadastrado confere o catálogo e a origem do servidor', () => {
  const stripe = { id: 'stripe', nome: 'Stripe', url: 'https://mcp.stripe.com' };
  const local = { id: 'elevenlabs-chave', nome: 'ElevenLabs com chave', comando: 'uvx', args: ['elevenlabs-mcp'] };
  const catalogo = [stripe, local];
  const chave = (c: object) => chaveDaMarca(alvoDoConector(c, catalogo));
  assert.equal(chave(stripe), 'stripe');
  assert.equal(chave({ ...stripe, url: 'https://outro.example' }), null);
  assert.equal(chave({ ...stripe, url: 'https://mcp.canva.com/mcp' }), 'canva');
  assert.equal(chave({ ...stripe, comando: 'npx' }), null);
  assert.equal(chave({ id: 'meu-app', nome: 'Stripe', url: 'https://outro.example' }), null);
  assert.equal(chave({ id: 'meu-app', nome: 'Outro', url: 'https://api.stripe.com' }), 'stripe');
  assert.equal(chave({ id: 'github', nome: 'GitHub', comando: 'npx' }), null);
  assert.equal(chave(local), 'elevenlabs');
  assert.equal(chave({ ...local, comando: 'npx' }), null);
  assert.equal(chave({ ...local, args: ['outro-pacote'] }), null);
  assert.equal(chave({ ...local, comando: undefined, url: 'https://outro.example' }), null);
});

test('e-mail usa o domínio e preserva uma inicial para serviços sem logo', () => {
  const chave = (s: string) => chaveDaMarca(alvoDoCorreio(s));
  assert.equal(chave('loja@gmail.com'), 'gmail');
  assert.equal(chave('LOJA@GOOGLEMAIL.COM'), 'gmail');
  assert.equal(chave('loja@zoho.com'), 'zoho');
  assert.equal(chave('gmail@outlook.com'), null);
  assert.equal(chave('stripe@yahoo.com'), null);
  assert.equal(chave('loja@gmail.com.malware.io'), null);
  assert.equal(chave('loja@exemplo.com/gmail.com'), null);
  assert.equal(chave('gmail.com'), null);
  assert.equal(alvoDoCorreio('loja@exemplo.com').inicial, 'loja@exemplo.com');
});

test('apelidos, domínios e cores apontam para logos existentes', () => {
  for (const tabela of [APELIDOS, DOMINIOS, HOSTS]) {
    for (const [entrada, chave] of Object.entries(tabela)) {
      assert.equal(typeof chave, 'string', entrada);
      assert.ok(Object.hasOwn(LOGOS, String(chave)), `${entrada} → ${chave}`);
    }
  }
  for (const chave of Object.keys(CORES)) assert.ok(Object.hasOwn(LOGOS, chave), chave);
  for (const chave of ['github', 'notion', 'vercel', 'openai', 'elevenlabs', 'x', 'tiktok']) {
    assert.equal(Object.hasOwn(CORES, chave), false, chave);
  }
});

test('as cores dos símbolos têm contraste de pelo menos 3 para 1 nos quatro fundos', () => {
  const luz = (hex: string) => {
    assert.match(hex, /^#[0-9a-f]{6}$/i);
    const canal = (i: number) => {
      const v = parseInt(hex.slice(i, i + 2), 16) / 255;
      return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    };
    return 0.2126 * canal(1) + 0.7152 * canal(3) + 0.0722 * canal(5);
  };
  for (const [chave, valor] of Object.entries(CORES)) {
    const cores = Array.isArray(valor) ? valor : [valor, valor];
    assert.equal(cores.length, 2, chave);
    for (const [i, fundos] of [['#0e0e10', '#1b1b1f'], ['#ffffff', '#e8e7e1']].entries()) {
      for (const fundo of fundos) {
        const a = luz(cores[i]); const b = luz(fundo);
        const contraste = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
        assert.ok(contraste >= 3, `${chave} ${cores[i]} em ${fundo}: ${contraste.toFixed(2)}`);
      }
    }
  }
});
