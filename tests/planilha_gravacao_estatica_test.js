const fs = require('fs');
const path = require('path');
// Teste estático de segurança: toda gravação de dados na planilha (setValues, setValue, appendRow)
// deve passar exclusivamente pela camada única em apps-script/camada-google.gs, que aplica textoPlanilha_
// em toda célula. Única exceção permitida: cabeçalho da linha 1 em apps-script/planilha.gs.
// Também proíbe setFormula/setFormulas e HtmlService em apps-script/*.gs.

const DIR = path.join(__dirname, '..', 'apps-script');
const arquivos = fs.readdirSync(DIR).filter(f => f.endsWith('.gs')).sort();
const violacoes = [];
let checados = 0;

for (const arq of arquivos) {
  const linhas = fs.readFileSync(path.join(DIR, arq), 'utf8').split('\n');
  checados++;
  linhas.forEach((linha, idx) => {
    const semComent = linha.replace(/\/\/.*$/, '');
    const n = idx + 1;
    if (/\.setFormulas?\s*\(/.test(semComent)) {
      violacoes.push(`${arq}:${n}: uso proibido de setFormula(s)`);
    }
    if (/\bHtmlService\b/.test(semComent)) {
      violacoes.push(`${arq}:${n}: uso proibido de HtmlService`);
    }
    if (/\.appendRow\s*\(/.test(semComent)) {
      violacoes.push(`${arq}:${n}: uso direto de appendRow fora da camada segura`);
    }
    if (/\.setValues?\s*\(/.test(semComent)) {
      if (arq === 'camada-google.gs') return;
      // exceção explícita: criação de cabeçalho na linha 1 em planilha.gs
      if (arq === 'planilha.gs' && /sh\.getRange\(\s*1\s*,/.test(semComent) && /\.setFontWeight\('bold'\)/.test(semComent)) return;
      violacoes.push(`${arq}:${n}: uso direto de setValue/setValues fora de camada-google.gs -> ${linha.trim()}`);
    }
  });
}

if (violacoes.length) {
  console.error('FALHA no teste estático de gravação na planilha:');
  violacoes.forEach(v => console.error('  - ' + v));
  process.exit(1);
}
console.log(`  [OK] ${checados} arquivos .gs verificados: nenhuma gravação direta fora de camada-google.gs (exceto cabeçalhos em planilha.gs), sem setFormula e sem HtmlService.`);
