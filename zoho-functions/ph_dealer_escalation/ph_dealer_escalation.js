const { dispatch } = require('tvs-ph-escalation');

function parse(value) {
  if (typeof value !== 'string') return value;
  return JSON.parse(value);
}

module.exports = async function (_, basicIO) {
  let result;
  try {
    const { ZRC } = require('zrc');
    const envelope = parse(basicIO.getParameter('request')) || {};
    const organization = parse(basicIO.getParameter('organization')) || {};
    const caller = parse(basicIO.getParameter('user'));
    const variables = parse(basicIO.getParameter('variables'));
    const config = Array.isArray(variables) && variables.find(variable => variable.api_name === 'PH_Dealer_Escalation_Settings');
    result = await dispatch(ZRC, { orgId: organization.id, caller, method: envelope.method, authType: envelope.auth_type },
      config ? parse(config.value) : null, parse(envelope.body));
  } catch (error) {
    result = { code: 'check-log', message: 'Zoho could not complete the operation. Check the request log before trying to send again.' };
  }
  basicIO.write(JSON.stringify(result));
};
