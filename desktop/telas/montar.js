const $ = (s) => document.querySelector(s);
const q = new URLSearchParams(location.search);
const secoes = ['escolha', 'endereco', 'preparo', 'caiu'];
const ver = (id) => { for (const s of secoes) $(`#${s}`).hidden = s !== id; $(`#${id} h1`).focus?.(); };
const passo = (nome, estado) => { $(`[data-passo=${nome}]`).dataset.estado = estado; };

window.night.aoPasso(({ passo: p, estado }) => passo(p, estado));

async function preparar() {
  ver('preparo');
  $('#falhou').hidden = true; $('#ias').hidden = true;
  $('#titulo-preparo').textContent = q.get('modo') === 'aqui' ? 'Abrindo o DarkLune' : 'Preparando tudo';
  for (const li of document.querySelectorAll('#passos li')) delete li.dataset.estado;
  const r = await window.night.preparar();
  if (!r.ok) {
    const atual = document.querySelector('[data-estado=fazendo]'); if (atual) atual.dataset.estado = 'falhou';
    $('#motivo').textContent = r.motivo; $('#falhou').hidden = false; $('#de-novo').focus();
    return;
  }
  passo('ias', 'fazendo');
  await conferir(true);
}

const NOMES = { claude: 'Claude', codex: 'ChatGPT (Codex)' };
async function conferir(primeira) {
  $('#conferir').disabled = true;
  const r = await window.night.conexoes();
  $('#conferir').disabled = false;
  const lista = r.ok ? r.lista : [];
  const prontas = lista.filter((c) => c.estado === 'pronto').length;
  // Quem já usa e tem tudo pronto vai direto; na primeira vez, um só já deixa seguir, mas mostra o que falta.
  if (primeira && (prontas === 2 || (prontas && q.get('modo') === 'aqui'))) { passo('ias', 'feito'); return abrir(); }
  passo('ias', prontas ? 'feito' : 'falta');
  $('#titulo-preparo').textContent = prontas ? 'Tudo pronto' : 'Falta conectar uma IA';
  const caixa = $('#lista-ias'); caixa.replaceChildren();
  for (const c of lista) {
    const linha = document.createElement('div'); linha.className = 'ia';
    const texto = document.createElement('div');
    const nome = document.createElement('b'); nome.textContent = NOMES[c.agente];
    const estado = document.createElement('span');
    estado.textContent = { pronto: 'Conectado', 'sem-login': 'Instalado, falta entrar na sua conta', 'nao-instalado': 'Não está neste computador' }[c.estado] ?? c.detalhe;
    if (c.estado === 'pronto') estado.className = 'ok';
    texto.append(nome, estado); linha.append(texto);
    if (c.estado !== 'pronto') {
      const b = document.createElement('button'); b.className = 'pequeno';
      const instalar = c.estado === 'nao-instalado';
      b.textContent = instalar ? 'Como instalar' : 'Entrar';
      b.setAttribute('aria-label', `${b.textContent}: ${NOMES[c.agente]}`);
      b.onclick = async () => {
        const x = instalar ? await window.night.instalar(c.agente) : await window.night.entrar(c.agente);
        estado.textContent = !x.ok ? x.motivo : instalar ? 'Depois de instalar, volte aqui e confira de novo' : x.aberto ? 'Termine na janela que abriu e confira de novo' : `No terminal, rode: ${x.comando}`;
      };
      linha.append(b);
    }
    caixa.append(linha);
  }
  $('#abrir').textContent = prontas ? 'Abrir o DarkLune' : 'Abrir assim mesmo';
  $('#ias').hidden = false;
}
async function abrir() {
  const r = await window.night.abrir();
  if (!r.ok) { $('#motivo').textContent = r.motivo; $('#falhou').hidden = false; }
}

$('#aqui').onclick = preparar;
$('#de-novo').onclick = preparar;
$('#conferir').onclick = () => conferir(false);
$('#abrir').onclick = abrir;
$('#fora').onclick = () => { ver('endereco'); $('#url').focus(); };
for (const b of document.querySelectorAll('[data-voltar]')) b.onclick = () => ver('escolha');
$('#forma').onsubmit = async (e) => {
  e.preventDefault();
  $('#ir').disabled = true; $('#erro-url').hidden = true;
  const r = await window.night.servidor($('#url').value);
  $('#ir').disabled = false;
  if (!r.ok) { $('#erro-url').textContent = r.motivo; $('#erro-url').hidden = false; }
};
$('#outro').onclick = () => window.night.recomecar();
$('#insistir').onclick = async () => { const r = await window.night.servidor(q.get('endereco')); if (!r.ok) $('#qual').textContent = r.motivo; };

if (q.get('modo') === 'aqui') preparar();
else if (q.get('modo') === 'caiu') { $('#qual').textContent = q.get('endereco'); ver('caiu'); } else ver('escolha');
