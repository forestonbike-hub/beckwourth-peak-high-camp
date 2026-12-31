import { handleInfo } from '../../server/gravel-social/info-page.js';
import { context } from '../../server/gravel-social/service.js';

export const onRequest = ({ request, env, waitUntil }) => handleInfo(request, context(env, { waitUntil }));
