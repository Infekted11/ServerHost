const test = require('node:test');
const assert = require('node:assert/strict');
const { adaptClient, soap } = require('./upnp-client.cjs');
const service = { service: 'urn:schemas-upnp-org:service:WANIPConnection:2', controlURL: 'http://router/control' };
function response(action, content, status = 200) {
  return { ok: status === 200, status, text: async () => `<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/"><s:Body><u:${action}Response xmlns:u="${service.service}">${content}</u:${action}Response></s:Body></s:Envelope>` };
}
function fault(code) {
  return { ok: false, status: 500, text: async () => `<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/"><s:Body><s:Fault><faultstring>UPnPError</faultstring><detail><UPnPError><errorCode>${code}</errorCode><errorDescription>Router error</errorDescription></UPnPError></detail></s:Fault></s:Body></s:Envelope>` };
}
function client() {
  let discoveries = 0;
  const gateway = { services: [], _getService: async () => service };
  return { get discoveries() { return discoveries; }, findGateway: async () => { discoveries++; return { gateway, address: '192.168.1.2' }; },
    async portUnmapping(options) {
      const { gateway } = await this.findGateway();
      const external = typeof options.public === 'object' ? options.public : { port: options.public };
      return gateway.run('DeletePortMapping', [['NewRemoteHost', external.host], ['NewExternalPort', external.port], ['NewProtocol', 'TCP']]);
    },
  };
}

test('SOAP preserves zero and escapes values, returning a namespaced response', async () => {
  const result = await soap(service, 'Example', [['Index', 0], ['Description', 'A&B<>']], async (_url, options) => {
    assert.match(options.body, /<Index>0<\/Index>/);
    assert.match(options.body, /A&amp;B&lt;&gt;/);
    return response('Example', '<Value>ok</Value>');
  });
  assert.equal(result['u:ExampleResponse'].Value, 'ok');
});

test('mapping table begins at zero, preserves ownership, and pins the gateway', async () => {
  const original = client(); let calls = 0;
  const adapted = adaptClient(original, async (_url, options) => {
    if (calls++ === 0) {
      assert.match(options.body, /<NewPortMappingIndex>0<\/NewPortMappingIndex>/);
      return response('GetGenericPortMappingEntry', '<NewRemoteHost></NewRemoteHost><NewExternalPort>25565</NewExternalPort><NewInternalClient>192.168.1.2</NewInternalClient><NewInternalPort>25565</NewInternalPort><NewProtocol>TCP</NewProtocol><NewPortMappingDescription>Server Host - Paper</NewPortMappingDescription>');
    }
    return fault(713);
  });
  const mappings = await adapted.getMappings();
  assert.equal(mappings[0].local, true);
  assert.equal(mappings[0].public.port, 25565);
  await adapted.findGateway(); assert.equal(original.discoveries, 1);
});

test('mapping table failures do not masquerade as an empty table', async () => {
  await assert.rejects(adaptClient(client(), async () => fault(606)).getMappings(), { code: 606 });
});

test('deletion retries the router wildcard convention on Invalid Args', async () => {
  let calls = 0;
  const adapted = adaptClient(client(), async (_url, options) => {
    if (calls++ === 0) return fault(402);
    assert.match(options.body, /<NewRemoteHost>\*<\/NewRemoteHost>/);
    return response('DeletePortMapping', '');
  });
  await adapted.portUnmapping({ public: 25565, protocol: 'TCP' });
  assert.equal(calls, 2);
});

test('deletion tolerates an already absent rule and preserves other errors', async () => {
  await adaptClient(client(), async () => fault(714)).portUnmapping({ public: 25565 });
  await assert.rejects(adaptClient(client(), async () => fault(606)).portUnmapping({ public: 25565 }), { code: 606 });
});
