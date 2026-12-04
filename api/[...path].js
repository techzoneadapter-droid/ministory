import { handle } from '../src/vercel-worker.js';
const dispatch = request => handle(request);
export { dispatch as GET, dispatch as POST, dispatch as DELETE, dispatch as OPTIONS };
