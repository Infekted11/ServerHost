const { parseStringPromise, processors } = require('xml2js');

function escapeXML(value) {
  return String(value ?? '').replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[character]);
}

async function soap(service, action, args, request = fetch) {
  const body = '<?xml version="1.0"?>' +
    '<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/" s:encodingStyle="http://schemas.xmlsoap.org/soap/encoding/"><s:Body>' +
    `<u:${action} xmlns:u="${escapeXML(service.service)}">` +
    args.map(([key, value]) => `<${key}>${escapeXML(value)}</${key}>`).join('') +
    `</u:${action}></s:Body></s:Envelope>`;
  const response = await request(service.controlURL, {
    method: 'POST', headers: { 'Content-Type': 'text/xml; charset=utf-8', SOAPAction: JSON.stringify(`${service.service}#${action}`) },
    body, signal: AbortSignal.timeout(8000),
  });
  const parsed = await parseStringPromise(await response.text(), { explicitArray: false, tagNameProcessors: [processors.stripPrefix] });
  const result = parsed.Envelope?.Body;
  if (result?.Fault) {
    const fault = result.Fault.detail?.UPnPError;
    const error = new Error(`Router UPnP ${fault?.errorCode || response.status}: ${fault?.errorDescription || result.Fault.faultstring || 'Request failed'}`);
    error.code = Number(fault?.errorCode); throw error;
  }
  if (!response.ok || !result) throw new Error(`Router returned HTTP ${response.status}.`);
  // Match the response shape expected by nat-api's mapping and address methods.
  return Object.fromEntries(Object.entries(result).map(([key, value]) => [`u:${key}`, value]));
}

async function createClient() {
  const { default: Client } = await import('@silentbot1/nat-api/lib/upnp/index.js');
  return adaptClient(new Client());
}

function adaptClient(client, request = fetch) {
  const discover = client.findGateway.bind(client);
  let discovery;
  client.findGateway = () => discovery ||= discover().then(async found => {
    const service = await found.gateway._getService(found.gateway.services);
    found.gateway.run = (action, args) => soap(service, action, args, request);
    return found;
  });
  // Do not interpret arbitrary router errors as an empty table.
  client.getMappings = async () => {
    const { gateway, address } = await client.findGateway();
    const mappings = [];
    for (let index = 0; index < 4096; index++) {
      let result;
      try { result = await gateway.run('GetGenericPortMappingEntry', [['NewPortMappingIndex', index]]); }
      catch (error) { if ([713, 714].includes(error.code)) return mappings; throw error; }
      const data = result['u:GetGenericPortMappingEntryResponse'];
      if (!data) throw new Error('Router returned an invalid mapping entry.');
      mappings.push({ public: { host: data.NewRemoteHost, port: Number(data.NewExternalPort) }, private: { host: data.NewInternalClient, port: Number(data.NewInternalPort) },
        protocol: String(data.NewProtocol), description: data.NewPortMappingDescription, local: data.NewInternalClient === address, ttl: Number(data.NewLeaseDuration) });
    }
    throw new Error('Router mapping table exceeded the supported limit.');
  };
  const unmap = client.portUnmapping.bind(client);
  client.portUnmapping = async options => {
    try { return await unmap(options); }
    catch (error) {
      if (error.code === 714) return; // Already absent.
      if (error.code !== 402) throw error;
      // Some IGD v2 routers require '*' when deleting a wildcard rule.
      const external = typeof options.public === 'object' ? options.public : { port: options.public };
      try { return await unmap({ ...options, public: { ...external, host: '*' } }); }
      catch (retryError) { if (retryError.code !== 714) throw retryError; }
    }
  };
  return client;
}

module.exports = { createClient, adaptClient, soap };
