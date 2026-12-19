# Produto low-ticket

- **O que é:** a partir de uma oferta aprovada, gera os PDFs, os bônus e a página de vendas do produto.
- **Como chegar:** "gera o produto da oferta 2". Links: "a página da oferta 2 é https://…", "o checkout da oferta 2 é
  https://…", "as imagens da oferta 2 são …".
- **Código:** `src/lowticket/` (worker, pdf, sales-page, links).
- **Saída:** `NIGHT_DATA/lowticket-work/` e os artefatos em `NIGHT_DATA/artefatos/`; links na tabela `offer_links`.
- **Armadilhas:** só roda com a oferta aprovada; PDF precisa do Edge ou do Chrome instalado; link só https.
