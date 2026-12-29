import h from '../../server/handlers/crm.js';

export const onRequest = ({ request, env }) => h(request, env);
