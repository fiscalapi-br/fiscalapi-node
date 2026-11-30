// Testes de CAR e ONR: montagem das requisições e regras de nova tentativa
// (fetch simulado, sem rede). Rode com `npm test`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FiscalAPI, RateLimitError, ServerError } from '../dist/esm/index.js';

// Valores fictícios fixos.
const CAR = 'SC-4200705-AB12AB12AB12AB12AB12AB12AB12AB12';
const BASE = 'https://api.exemplo';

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

const caminho = (c) => c.url.replace(BASE, '');
const erro = (status, title, extra = {}) => ({ status, body: { detail: { title, message: 'x' } }, ...extra });

test('GET: caminhos e parâmetros das 7 rotas de consulta', async () => {
  const { api, chamadas } = simulado();
  await api.consultarCarImovel({ codigo: CAR, forceFresh: true });
  await api.consultarCarEntorno({ codigo: CAR, raioM: 500, limite: 200, pagina: 2, geometriaSaida: 'nenhuma' });
  await api.consultarCarEntorno({ lat: -27.7116, lng: -49.3634 });
  await api.consultarCarDemonstrativo({ codigo: CAR });
  await api.consultarCarMatriculas({ codigo: CAR });
  await api.consultarOnrImovel({ tipo: 'cns-matricula', cns: '000000', matricula: '12345' });
  await api.consultarOnrImovel({ tipo: 'nome-imovel', valor: 'Sítio Exemplo' });
  await api.consultarOnrEntorno({ bbox: '-49.4,-27.8,-49.3,-27.7', camadas: 'registro', geometriaPrecisa: true });
  await api.consultarOnrCircunscricao({ lat: -27.7116, lng: -49.3634 });
  assert.deepEqual(
    chamadas.map((c) => [c.method, caminho(c)]),
    [
      ['GET', `/api/consultar-car-imovel?codigo=${CAR}&force_fresh=true`],
      ['GET', `/api/consultar-car-entorno?codigo=${CAR}&raio_m=500&limite=200&pagina=2&geometria_saida=nenhuma`],
      ['GET', '/api/consultar-car-entorno?lat=-27.7116&lng=-49.3634'],
      ['GET', `/api/consultar-car-demonstrativo?codigo=${CAR}`],
      ['GET', `/api/consultar-car-matriculas?codigo=${CAR}`],
      ['GET', '/api/consultar-onr-imovel?tipo=cns-matricula&cns=000000&matricula=12345'],
      ['GET', '/api/consultar-onr-imovel?tipo=nome-imovel&valor=S%C3%ADtio+Exemplo'],
      ['GET', '/api/consultar-onr-entorno?bbox=-49.4%2C-27.8%2C-49.3%2C-27.7&camadas=registro&geometria_precisa=true'],
      ['GET', '/api/consultar-onr-circunscricao?lat=-27.7116&lng=-49.3634'],
    ],
  );
  assert.equal(chamadas[0].headers['X-API-Key'], 'fapi_teste');
});

test('POST do entorno leva a geometria no corpo JSON', async () => {
  const { api, chamadas } = simulado([{ status: 200, body: { encontrado: true, imoveis: [] } }]);
  const geometria = { type: 'Polygon', coordinates: [[[-49.36, -27.71], [-49.35, -27.71], [-49.35, -27.7], [-49.36, -27.71]]] };
  const r = await api.consultarCarEntornoPorGeometria({ geometria, bufferM: 100, limite: 50, geometriaSaida: 'nenhuma' });
  assert.equal(r.encontrado, true);
  const c = chamadas[0];
  assert.equal(c.method, 'POST');
  assert.equal(caminho(c), '/api/consultar-car-entorno');
  assert.equal(c.headers['Content-Type'], 'application/json');
  assert.deepEqual(JSON.parse(c.body), { geometria, buffer_m: 100, limite: 50, geometria_saida: 'nenhuma' });
});

test('recibo: corpo cru com Content-Type application/pdf', async () => {
  const { api, chamadas } = simulado([{ status: 200, body: { codigo_car: CAR } }]);
  const pdf = new TextEncoder().encode('%PDF-1.4\nconteudo ficticio');
  const r = await api.lerReciboCar(pdf);
  assert.equal(r.codigo_car, CAR);
  const c = chamadas[0];
  assert.equal(c.method, 'POST');
  assert.equal(caminho(c), '/api/ler-recibo-car');
  assert.equal(c.headers['Content-Type'], 'application/pdf');
  assert.ok(c.body instanceof Uint8Array);
  assert.deepEqual([...c.body], [...pdf]);
});

test('recibo: recusa antes de enviar arquivo grande, não-PDF ou vazio', async () => {
  const { api, chamadas } = simulado();
  assert.throws(() => api.lerReciboCar(new Uint8Array(5 * 1024 * 1024 + 1).fill(0x25)), /5 MB/);
  assert.throws(() => api.lerReciboCar(new TextEncoder().encode('<html>')), /não é um PDF/);
  assert.throws(() => api.lerReciboCar(new Uint8Array(0)), /Informe/);
  // exatamente 5 MB com assinatura é aceito
  const limite = new Uint8Array(5 * 1024 * 1024);
  limite.set(new TextEncoder().encode('%PDF-'));
  await api.lerReciboCar(limite);
  assert.equal(chamadas.length, 1);
});

test('validação local antes de gastar a chamada', () => {
  const { api, chamadas } = simulado();
  assert.throws(() => api.consultarCarImovel({ codigo: ' ' }), /código do CAR/);
  assert.throws(() => api.consultarCarEntorno({}), /Informe codigo/);
  assert.throws(() => api.consultarCarEntorno({ codigo: CAR, bbox: '1,2,3,4' }), /um modo de busca só/);
  assert.throws(() => api.consultarCarEntorno({ lat: -27.7 }), /lat e lng/);
  assert.throws(() => api.consultarOnrImovel({ tipo: 'cns-matricula', cns: '000000' }), /cns e matricula/);
  assert.throws(() => api.consultarOnrImovel({ tipo: 'ccir' }), /valor/);
  assert.equal(chamadas.length, 0);
});

test('demonstrativo: 0 novas tentativas em 5xx', async () => {
  for (const status of [500, 502, 503, 504]) {
    const { api, chamadas } = simulado([erro(status, 'FONTE_OCUPADA'), { status: 200, body: {} }]);
    await assert.rejects(api.consultarCarDemonstrativo({ codigo: CAR }), ServerError);
    assert.equal(chamadas.length, 1, `status ${status}`);
  }
});

test('outras rotas geo: 1 nova tentativa em 503, honrando Retry-After', async () => {
  const { api, chamadas } = simulado([
    erro(503, 'FONTE_OCUPADA', { headers: { 'retry-after': '0' } }),
    { status: 200, body: { encontrado: true } },
  ]);
  const t0 = Date.now();
  const r = await api.consultarCarImovel({ codigo: CAR });
  assert.equal(r.encontrado, true);
  assert.equal(chamadas.length, 2);
  assert.ok(Date.now() - t0 < 1000, 'Retry-After: 0 não espera backoff');

  // segundo 503 seguido: para depois de 1 nova tentativa
  const b = simulado([erro(503, 'FONTE_OCUPADA'), erro(503, 'FONTE_OCUPADA'), { status: 200, body: {} }]);
  await assert.rejects(b.api.consultarOnrEntorno({ lat: -27.7, lng: -49.3 }), ServerError);
  assert.equal(b.chamadas.length, 2);

  // POSTs (entorno por geometria e recibo) seguem a mesma regra
  const c = simulado([erro(503, 'RECIBO_OCUPADO'), erro(503, 'RECIBO_OCUPADO')]);
  await assert.rejects(c.api.lerReciboCar(new TextEncoder().encode('%PDF-1.4')), ServerError);
  assert.equal(c.chamadas.length, 2);
});

test('outras rotas geo: 500, 502 e 504 não são repetidos', async () => {
  for (const status of [500, 502, 504]) {
    const { api, chamadas } = simulado([erro(status, 'ERRO'), { status: 200, body: {} }]);
    await assert.rejects(api.consultarCarMatriculas({ codigo: CAR }), ServerError);
    assert.equal(chamadas.length, 1, `status ${status}`);
  }
});

test('geo: falha de rede não é repetida', async () => {
  let n = 0;
  const fetch = async () => {
    n++;
    throw new TypeError('rede fora');
  };
  const api = new FiscalAPI('fapi_teste', { fetch, baseUrl: BASE });
  await assert.rejects(api.consultarCarImovel({ codigo: CAR }), /Falha ao conectar/);
  assert.equal(n, 1);
});

test('429 de teto diário e de consultas simultâneas nunca é repetido', async () => {
  for (const [rota, codigo] of [
    ['demonstrativo', 'LIMITE_DIARIO_DEMONSTRATIVO'],
    ['imovel', 'LIMITE_DIARIO_QUALQUER'],
    ['imovel', 'CONSULTAS_SIMULTANEAS'],
  ]) {
    const { api, chamadas } = simulado([erro(429, codigo), { status: 200, body: {} }]);
    const chamada = rota === 'demonstrativo' ? api.consultarCarDemonstrativo({ codigo: CAR }) : api.consultarCarImovel({ codigo: CAR });
    await assert.rejects(chamada, (e) => e instanceof RateLimitError && e.code === codigo);
    assert.equal(chamadas.length, 1, codigo);
  }
});

test('429 RATE_LIMIT_EXCEEDED mantém o comportamento de sempre (repete)', async () => {
  const { api, chamadas } = simulado([
    { status: 429, body: { error: 'RATE_LIMIT_EXCEEDED' } },
    { status: 200, body: { encontrado: true } },
  ]);
  await api.consultarCarImovel({ codigo: CAR });
  assert.equal(chamadas.length, 2);
  const d = simulado([{ status: 429, body: { error: 'RATE_LIMIT_EXCEEDED' } }, { status: 200, body: {} }]);
  await d.api.consultarCarDemonstrativo({ codigo: CAR });
  assert.equal(d.chamadas.length, 2);
});

test('métodos que não são de geo seguem como antes: GET repete 5xx, 429 repete', async () => {
  const a = simulado([{ status: 503, body: {} }, { status: 502, body: {} }, { status: 200, body: {} }]);
  await a.api.consultarCnpj({ cnpj: '11222333000181' });
  assert.equal(a.chamadas.length, 3);
  const b = simulado([{ status: 429, body: { error: 'RATE_LIMIT_EXCEEDED' } }, { status: 200, body: {} }]);
  await b.api.consultarCnpj({ cnpj: '11222333000181' });
  assert.equal(b.chamadas.length, 2);
  // sem tentativas extras com maxRetries 0
  const c = simulado([{ status: 503, body: {} }], 0);
  await assert.rejects(c.api.consultarCnpj({ cnpj: '11222333000181' }), ServerError);
  assert.equal(c.chamadas.length, 1);
});

test('erro expõe o código de detail.title', async () => {
  const { api } = simulado([erro(402, 'SALDO_INSUFICIENTE')]);
  await assert.rejects(api.consultarCarImovel({ codigo: CAR }), (e) => e.code === 'SALDO_INSUFICIENTE');
});

test('erro com detail {title, message}: a mensagem vem de detail.message', async () => {
  const { api } = simulado([{ status: 402, body: { detail: { title: 'SALDO_INSUFICIENTE', message: 'Saldo insuficiente.' } } }]);
  await assert.rejects(api.consultarCarImovel({ codigo: CAR }), (e) => e.message === 'Saldo insuficiente.');
  // detail em texto continua como antes
  const b = simulado([{ status: 400, body: { detail: 'Parâmetro inválido' } }]);
  await assert.rejects(b.api.consultarCarImovel({ codigo: CAR }), (e) => e.message === 'Parâmetro inválido');
});

test('503 com Retry-After: 2 espera de fato ~2 s antes da nova tentativa', async () => {
  const { api, chamadas } = simulado([erro(503, 'FONTE_OCUPADA', { headers: { 'retry-after': '2' } }), { status: 200, body: {} }]);
  const t0 = Date.now();
  await api.consultarCarImovel({ codigo: CAR });
  const dt = Date.now() - t0;
  assert.equal(chamadas.length, 2);
  assert.ok(dt >= 1900 && dt < 3500, `esperou ${dt} ms`);
});
