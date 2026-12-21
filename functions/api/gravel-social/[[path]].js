import { handleApi } from '../../../server/gravel-social/api.js';
import { context } from '../../../server/gravel-social/service.js';

export const onRequest = ({ request, env, waitUntil }) => handleApi(request, context(env, { waitUntil }));
