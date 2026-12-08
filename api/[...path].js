import { createVercelRuntime } from "../src/vercel-runtime.js";

const runtime = createVercelRuntime();

export default {
  fetch(request) {
    return runtime.fetch(request);
  },
};
