import h from '../../server/handlers/form.js';

export const onRequest = (context) => h(context.request, context.env, { waitUntil: (p) => context.waitUntil(p) });
