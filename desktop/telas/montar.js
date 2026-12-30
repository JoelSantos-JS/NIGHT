const $ = (s) => document.querySelector(s);
const q = new URLSearchParams(location.search);
const secoes = ['escolha', 'endereco', 'preparo', 'caiu'];
const ver = (id) => { for (const s of secoes) $(`#${s}`).hidden = s !== id; $(`#${id} h1`).focus?.(); };
const passo = (nome, estado) => { $(`[data-passo=${nome}]`).dataset.estado = estado; };

window.night.aoPasso(({ passo: p, estado }) => passo(p, estado));

async function preparar() {
  ver('preparo');
  $('#falhou').hidden = true;
  $('#titulo-preparo').textContent = q.get('modo') === 'aqui' ? 'Abrindo o DarkLune' : 'Preparando tudo';
  for (const li of document.querySelectorAll('#passos li')) delete li.dataset.estado;
  const r = await window.night.preparar();
  if (!r.ok) {
    const atual = document.querySelector('[data-estado=fazendo]'); if (atual) atual.dataset.estado = 'falhou';
    $('#motivo').textContent = r.motivo; $('#falhou').hidden = false; $('#de-novo').focus();
    return;
  }
  await abrir();
}
async function abrir() {
  const r = await window.night.abrir();
  if (!r.ok) { $('#motivo').textContent = r.motivo; $('#falhou').hidden = false; }
}

$('#aqui').onclick = preparar;
$('#de-novo').onclick = preparar;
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
