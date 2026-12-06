# Barreiras em andamento: alerta de TF, encerramento pela gerência e sinal

O que faz uma barreira aparecer (ou continuar) em andamento no painel. Veja também: [painel](../apps/painel.md).

## Regras
- Alerta de TF: o app avisa (`tfAndamento`) ao abrir o formulário, a cada 2 min e ao mudar procedimento ou placa. Fim: gerar, descartar ou sair. Sem aviso há mais de 10 min, o TF deixa de contar.
- Sem internet não há alerta; nada fica em fila.
- Encerrar turno (`painelEncerrarTurno`; só administrador; nunca no Modo TV): HH:MM de Manaus, sugerido pelo último veículo (ou agora). Antes do início = dia seguinte; mais de 2 h à frente = recusado.
- Encerramento da gerência não reabre: envio com `encerrado = 0` não muda turno nem fim. Veículos seguem.
- Sinal: cada aparelho envia em toda sincronização. Erro do servidor no envio: uma vez, `ping` com situacao = 'erro'.
- Último sinal da barreira: o maior entre turno, último veículo e sinal do aparelho.
- Alertas: sem sinal há mais de 30 min; turno aberto há mais de 12 h.
- Ponto da BVA (`BVAs.lat/lng`): turno de BVA fixa no ponto, mesmo sem GPS; alerta a mais de 2 km. Planilha: GPS do celular.
- Encerramento do fiscal só sai com internet e app aberto; sem sinal, fica no aparelho.
- Mesmo login: sem turno, entra no aberto do login (24 h; Iniciar turno lê `turnosAbertos.meus`). Painel junta os sobrepostos na barreira.
- Edição mais velha: a da planilha ganha `srv_ts` novo. A cada 6 h o app repede 3 dias.
- Turno compartilhado (outro login): o dono gera um código (`turnoConvidar`, 15 min, uma pessoa); o colega digita e entra (`turnoParear`), lança no turno e só sai (`turnoSair`). BVA fixa: entra com um toque no turno em andamento (`turnosAbertos`, `turnoEntrar`; fica em Pareamentos). Resposta perdida: o app adota o turno do sync. Sem lançamento, sair ou ser tirado (`turnoRemoverColega`) tira o nome (`removidoPor`). Só o dono grava e encerra o turno; o colega conta como fiscal do turno (`colegas`).
- Letra do turno: o fiscal digita o nº do TF; o 1º turno com o nº (mesma BVA, mesmo ano) é A, o 2º B, o 3º C. O app propõe; o servidor corrige na 1ª gravação (`letrasDosTurnos_`) e depois não muda.
- Corrigir o nº do turno (`turnoNumero`): dono ou colega, só onde `NUMERO_TURNO_EDITAVEL_` libera (Jundiá desde 24/10/2026); letra refeita; fica em `HistoricoDeAlteracoes`.
- Turno do papel (`turnoPapelRegistrar`, "Gerenciar termos realizados"): turno encerrado com os totais do Termo; um veículo sem placa por veículo, pessoas em `pessoasEducacao`, PDF em `pdfs`.
- TV em quiosque: Chrome com `--autoplay-policy=no-user-gesture-required` (som sem clique).

## Dados
- `Andamento`: `placa`, `procedimento`, `local`, `turnoId`, `lat`/`lon`, `estado`, `inicioTs`, `atualizadoTs`.
- `Turnos`: `encerradoPor`, `encerradoEm` (no fim), `colegas` (JSON de nomes; só o servidor grava).
- `Pareamentos`: `turnoId`, `dono`, `codigo`, `expiraEm`, `colega`, `entrouEm`, `saiuEm`.
- `Aparelhos`: `ultimoSinal`, `situacao` (`ok`/`erro`), `turnoAtual`, `turnosEncerradosPendentes`, `ultimoErro`; sem sinal (versão antiga) = `legado-…`.

## Código
- `web/js/tf.js`, `web/js/envio.js` (`Envio.sinal`); `web/painel/js/painel.js` (alertas, Encerrar turno).
- `Code.gs`: `tfAndamento`, `painelEncerrarTurno`, `painelDados`, `sync`, `ping`; `turnos-compartilhados.gs`.

## LGPD
- `Andamento` não guarda CPF nem nome do fiscalizado.
