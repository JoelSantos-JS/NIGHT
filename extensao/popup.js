const campo = document.querySelector('input');
async function atualizar(tipo) {
  const r = await chrome.runtime.sendMessage({ tipo, codigo: campo.value.trim() });
  const botao = document.querySelector('button');
  botao.id = r.dono ? 'continuar' : 'ligar';
  botao.textContent = r.dono ? 'Continuar' : 'Ligar';
  campo.parentElement.hidden = !!r.dono;
  document.querySelector('p').textContent = r.erro || (r.dono ? 'Campo só do dono. Preencha, volte à sua página e clique em Continuar aqui.' : !r.ativa ? 'Desligada' : r.ligada ? 'Ligada' : 'Reconectando…');
  if (!r.erro && tipo === 'ligar') campo.value = '';
}
for (const b of document.querySelectorAll('button')) b.onclick = () => atualizar(b.id);
chrome.storage.onChanged.addListener(() => atualizar('estado'));
void atualizar('estado');
