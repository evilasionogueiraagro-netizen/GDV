// Regra única de seleção do servidor (web/js/config.js) e configuração estática da Vercel (vercel.json).
'use strict';
const fs = require('fs');
const path = require('path');
const L = require('./vm_loader');
const { ok, fim } = L.verificador();

const URL_PROD = 'https://script.google.com/macros/s/AKfycbyesoopdbY-lTZQT9QbMe2qvH5Pvp-fN4Z1w1eEFxLmBxGhsF77YYa8NPPu2rnOZFr4/exec';
const { CONFIG } = L.carregar(['web/js/config.js'], ['CONFIG']);

ok(CONFIG.sync && CONFIG.sync.url === URL_PROD, 'produção mantém a URL atual em CONFIG.sync.url', CONFIG.sync && CONFIG.sync.url);
ok(CONFIG.syncTeste && CONFIG.syncTeste.url === '', 'CONFIG.syncTeste.url começa vazia para não apontar para produção', CONFIG.syncTeste);

// Produção (GitHub Pages e outros domínios): sempre usa CONFIG.sync.url
for (const host of ['evilasionogueiraagro-netizen.github.io', 'egdvadaf.github.io', 'egdv.adaf.am.gov.br']) {
  ok(!CONFIG.ehAmbienteTeste(host) && CONFIG.servidorUrl(host) === URL_PROD, `produção (${host}) usa a URL de produção`);
}

// Vercel: usa CONFIG.syncTeste.url, nunca cai na produção e avisa quando vazio
for (const host of ['egdv-teste.vercel.app', 'gdv-git-preview.vercel.app', 'vercel.app']) {
  ok(CONFIG.ehAmbienteTeste(host), `Vercel (${host}) reconhecido como ambiente de teste`);
  ok(CONFIG.servidorUrl(host, URL_PROD) === '', `Vercel (${host}) com syncTeste vazio retorna vazio e não cai na produção`);
  ok(/servidor de teste não configurado/i.test(CONFIG.erroServidorNaoConfigurado(host)), `Vercel (${host}) avisa servidor de teste não configurado`);
}

// Localhost: sem gdv.url salvo usa syncTeste (vazio, nunca produção); com gdv.url local (testes/fakegas) usa o local
for (const host of ['localhost', '127.0.0.1']) {
  ok(CONFIG.ehAmbienteTeste(host), `${host} reconhecido como ambiente de teste`);
  ok(CONFIG.servidorUrl(host, '') === '', `${host} sem gdv.url e sem syncTeste retorna vazio (nunca produção)`);
  ok(CONFIG.servidorUrl(host, 'http://localhost:8082/') === 'http://localhost:8082/', `${host} com gdv.url local usa o servidor local`);
  ok(/servidor de teste não configurado/i.test(CONFIG.erroServidorNaoConfigurado(host)), `${host} avisa servidor de teste não configurado`);
}

// Com syncTeste preenchido, Vercel e localhost sem gdv.url usam a URL de teste
const URL_TESTE = 'https://script.google.com/macros/s/TESTE_FICTICIO_123/exec';
CONFIG.syncTeste.url = URL_TESTE;
ok(CONFIG.servidorUrl('egdv-teste.vercel.app') === URL_TESTE, 'Vercel usa CONFIG.syncTeste.url quando preenchida');
ok(CONFIG.servidorUrl('localhost', '') === URL_TESTE, 'localhost sem gdv.url usa CONFIG.syncTeste.url quando preenchida');
ok(CONFIG.servidorUrl('evilasionogueiraagro-netizen.github.io') === URL_PROD, 'produção continua com URL_PROD mesmo com syncTeste preenchida');

// vercel.json serve web/ estático com os mesmos caminhos relativos do GitHub Pages
const vercel = JSON.parse(fs.readFileSync(path.join(L.RAIZ, 'vercel.json'), 'utf8'));
ok(vercel.outputDirectory === 'web' && vercel.buildCommand === null && vercel.trailingSlash === true,
  'vercel.json publica web/ sem build e com barra final em subpastas', vercel);
ok(Array.isArray(vercel.headers) && vercel.headers.some(h => /sw/.test(h.source)) && vercel.headers.some(h => /webmanifest/.test(h.source)),
  'vercel.json define headers para sw.js e manifest.webmanifest');

fim();
