# Changelog

As versões seguem [SemVer](https://semver.org/lang/pt-BR/). Cada tag `vX.Y.Z` publica o pacote no npm.

## 0.9.0 (2026-12-21)

- Triagem IBS/CBS do produtor rural: `triagemIbsCbsProdutor({ cpf, finalidade, nome?, declaracao? })` (`POST /api/triagem-ibs-cbs-produtor`, CPF no corpo).
- Tipos `TriagemProdutorParams`, `DeclaracaoProdutor` e `TriagemProdutorResponse`.
- Sem nova tentativa em `5xx` e falha de rede; o `429` `LIMITE_DIARIO_TRIAGEM` e `TRIAGENS_SIMULTANEAS` não é repetido.

## 0.8.0 (2026-11-30)

- CAR e ONR (Registro de Imóveis):
  - CAR: `consultarCarImovel`, `consultarCarEntorno`, `consultarCarEntornoPorGeometria`, `consultarCarDemonstrativo`, `consultarCarMatriculas`, `lerReciboCar` (PDF cru, `application/pdf`, até 5 MB, conferido antes do envio);
  - ONR: `consultarOnrImovel`, `consultarOnrEntorno`, `consultarOnrCircunscricao`.
- Tipos das respostas (`CarImovelResponse`, `OnrImoveisResponse`, `ReciboCarResponse` etc.).
- Nova tentativa nessas rotas: no máximo 1, só em `503` (com `Retry-After`); o demonstrativo não repete `5xx`; `429` `LIMITE_DIARIO_*` e `CONSULTAS_SIMULTANEAS` nunca são repetidos; falha de rede não é repetida. Os demais métodos não mudam.
- `FiscalAPIError.code` passa a vir também de `detail.title`.

## 0.7.0 (2026-11-22)

- Emissão de NFS-e Nacional (`/api/nfse`):
  - empresas: `criarEmpresaNfse`, `listarEmpresasNfse`, `obterEmpresaNfse`, `atualizarEmpresaNfse`;
  - certificado A1 em multipart: `enviarCertificadoNfse`, `excluirCertificadoNfse`;
  - notas: `emitirNfse` (com `referencia` ou `idempotencyKey`), `obterNfse`, `listarNfse` e `iterarNfse` (cursor), `cancelarNfse`, `substituirNfse`, `baixarXmlNfse`, `baixarPdfNfse`;
  - webhook: `configurarWebhookNfse`, `obterWebhookNfse`, `removerWebhookNfse`, `reenviarWebhookNfse`.
- Tipos da emissão (`NotaNfseIn`, `NotaNfse`, `EmpresaNfse`, `AvisoWebhookNfse` etc.).
- `verificarAssinaturaWebhook` vale também para os avisos da emissão (mesmo esquema do Monitor de NF-e).
- `emitirNfse` e `substituirNfse` com chave de idempotência são repetidos em falha de rede e `5xx`; o `429` `NFSE_HOMOLOG_LIMITE` não é repetido.

## 0.6.0 (2026-11-21)

- Monitor de NF-e por chave (cadastro, listagem, detalhe e webhook) e `verificarAssinaturaWebhook`.
