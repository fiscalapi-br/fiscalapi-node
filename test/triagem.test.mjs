// Testes da triagem IBS/CBS do produtor rural: corpo da requisição e regras de
// nova tentativa (fetch simulado, sem rede). Rode com `npm test`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FiscalAPI, RateLimitError, ServerError } from '../dist/esm/index.js';

// CPF fictício com dígito verificador válido.
const CPF = '529.982.247-25';
const BASE = 'https://api.exemplo';
const ROTA = '/api/triagem-ibs-cbs-produtor';

function simulado(respostas = [], maxRetries = 3) {
  const chamadas = [];
  const fetch = async (url, init) => {
    chamadas.push({ url, method: init.method, headers: init.headers, body: init.body });
    const r = respostas.shift() ?? { status: 200, body: {} };
    return new Response(JSON.stringify(r.body ?? {}), {
      status: r.status,
      headers: { 'content-type': 'application/json', 'retry-after': '0', ...(r.headers ?? {}) },
    });
  };
  const api = new FiscalAPI('fapi_teste', { fetch, baseUrl: BASE, maxRetries });
  return { api, chamadas };
}

const erro = (status, title) => ({ status, body: { type: 'about:blank', title, status, detail: 'x' } });

test('POST com o CPF só no corpo JSON', async () => {
  const { api, chamadas } = simulado([{ status: 200, body: { nivel: 4, nivel_codigo: 'sem_indicios_suficientes' } }]);
  const r = await api.triagemIbsCbsProdutor({ cpf: CPF, nome: ' Produtor Exemplo ', finalidade: 'compra_de_produtor' });
  assert.equal(r.nivel, 4);
  const c = chamadas[0];
  assert.equal(c.method, 'POST');
  assert.equal(c.url, BASE + ROTA);
  assert.equal(c.headers['Content-Type'], 'application/json');
  assert.equal(c.headers['X-API-Key'], 'fapi_teste');
  assert.deepEqual(JSON.parse(c.body), { cpf: '52998224725', nome: 'Produtor Exemplo', finalidade: 'compra_de_produtor' });
});

test('declaração vai como está, com os nomes de campo da API', async () => {
  const { api, chamadas } = simulado();
  const declaracao = {
    modelo_versao: 'v1',
    data: '2026-12-10',
    ano: 2027,
    optou: false,
    receita_2024_acima_do_limite: false,
    acumulado_ano: '120000.00',
    integracao: false,
    cnpjs_declarados: [],
    tem_cnpj_pf: false,
  };
  await api.triagemIbsCbsProdutor({ cpf: CPF, finalidade: 'cadastro', declaracao });
  assert.deepEqual(JSON.parse(chamadas[0].body), { cpf: '52998224725', finalidade: 'cadastro', declaracao });
});

test('recusa antes de enviar sem CPF ou com finalidade inválida', () => {
  const { api, chamadas } = simulado();
  assert.throws(() => api.triagemIbsCbsProdutor({ cpf: '', finalidade: 'cadastro' }), /CPF/);
  assert.throws(() => api.triagemIbsCbsProdutor({ cpf: CPF, finalidade: 'outra' }), /finalidade/);
  assert.equal(chamadas.length, 0);
});

test('429 de teto diário e de triagens simultâneas não é repetido', async () => {
  for (const codigo of ['LIMITE_DIARIO_TRIAGEM', 'TRIAGENS_SIMULTANEAS']) {
    const { api, chamadas } = simulado([erro(429, codigo), { status: 200, body: {} }]);
    await assert.rejects(api.triagemIbsCbsProdutor({ cpf: CPF, finalidade: 'cadastro' }), RateLimitError);
    assert.equal(chamadas.length, 1, codigo);
  }
});

test('429 do limite por minuto é repetido', async () => {
  const { api, chamadas } = simulado([erro(429, 'RATE_LIMIT_EXCEEDED'), { status: 200, body: { nivel: 3 } }]);
  const r = await api.triagemIbsCbsProdutor({ cpf: CPF, finalidade: 'venda_de_insumo' });
  assert.equal(r.nivel, 3);
  assert.equal(chamadas.length, 2);
});

test('5xx não é repetido', async () => {
  const { api, chamadas } = simulado([erro(503, 'TODAS_FONTES_FALHARAM'), { status: 200, body: {} }]);
  await assert.rejects(api.triagemIbsCbsProdutor({ cpf: CPF, finalidade: 'cadastro' }), ServerError);
  assert.equal(chamadas.length, 1);
});
