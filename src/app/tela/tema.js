// Antes de pintar a página, para não piscar o tema errado.
try { const t = localStorage.getItem('night-tema'); if (t === 'claro' || t === 'escuro') document.documentElement.dataset.tema = t; } catch { /* sem armazenamento: segue o do sistema */ }
