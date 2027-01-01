import h from '../../server/handlers/answer.js';

export const onRequest = ({ request, env }) => h(request, env);
