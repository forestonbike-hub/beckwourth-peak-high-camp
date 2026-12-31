import { handleAdmin } from '../../server/gravel-social/admin.js';
import { context } from '../../server/gravel-social/service.js';

export const onRequest = ({ request, env, waitUntil }) => handleAdmin(request, context(env, { waitUntil }));
